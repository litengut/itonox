/** @jsxImportSource @solidjs/web */
import { publishDefinitions } from "@itonox/tags/properties/model";
import { Dynamic, render } from "@solidjs/web";
import {
  createEffect,
  createMemo,
  createSignal,
  Errored,
  onCleanup,
  onSettled,
  Show,
  untrack,
  type Component,
  type Signal,
} from "solid-js";
import { AppContext } from "@itonox/core/context";
import type { Appearance, AppStore } from "@itonox/core/register";
import type { Note } from "@itonox/notes";
import { listenForBlockEdit } from "./blockEdit";
import { shared, web } from "./globals";
import {
  sandboxConnectType,
  type HostToSandbox,
  type NodeAction,
  type SandboxToHost,
  type TagSummary,
} from "./protocol";
import { startSandboxRail } from "./sandboxRail";
import { createNodeSdk } from "./sdk";
import { createPropertySignals } from "./propertySignals";

type Factory = (
  globals: Record<string, unknown>,
  webHelpers: Record<string, unknown>,
  guard: () => void,
) => Component;

const loopBudgetMs = 3000;

function describeError(error: unknown) {
  if (error instanceof Error) {
    const frames = (error.stack ?? "")
      .split("\n")
      .slice(1)
      .filter((line) => line.includes("blob:"))
      .slice(0, 4)
      .map((line) => line.trim().replace(/blob:[^)\s]+/g, "index.js"));
    return [`${error.name}: ${error.message}`, ...frames].join("\n");
  }
  return String(error);
}

function formatLogArgs(args: unknown[]) {
  return args
    .map((value) => {
      if (typeof value === "string") return value;
      if (value instanceof Error) return describeError(value);
      try {
        return JSON.stringify(value);
      } catch {
        return String(value);
      }
    })
    .join(" ")
    .slice(0, 2000);
}

function createLoopGuard() {
  let count = 0;
  let start = 0;
  return () => {
    if ((++count & 1023) !== 0) return;
    const now = performance.now();
    if (!start) {
      start = now;
      queueMicrotask(() => {
        start = 0;
      });
      return;
    }
    if (now - start > loopBudgetMs) {
      start = 0;
      throw new Error(
        `A loop ran for more than ${
          loopBudgetMs / 1000
        } seconds without yielding, so Nox stopped it.`,
      );
    }
  };
}

let port: MessagePort | null = null;
let currentNoteId = "";
let rail: ReturnType<typeof startSandboxRail> | null = null;

function post(message: SandboxToHost) {
  port?.postMessage(message);
}

function reportError(noteId: string, error: unknown) {
  if (!noteId) return;
  post({ type: "error", noteId, message: describeError(error) });
}

let isBlock = false;
listenForBlockEdit(
  window,
  () => post({ type: "edit" }),
  () => isBlock,
);

window.addEventListener("error", (event) => {
  if (currentNoteId) reportError(currentNoteId, event.error ?? event.message);
});

window.addEventListener("unhandledrejection", (event) => {
  if (currentNoteId) reportError(currentNoteId, event.reason);
});

function createScopedTimers(noteId: string) {
  const guarded =
    <A extends unknown[]>(callback: (...args: A) => void) =>
    (...args: A) => {
      try {
        callback(...args);
      } catch (error) {
        reportError(noteId, error);
      }
    };
  const timeouts = new Set<ReturnType<typeof setTimeout>>();
  const intervals = new Set<ReturnType<typeof setInterval>>();
  const frames = new Set<number>();
  onCleanup(() => {
    for (const id of timeouts) clearTimeout(id);
    for (const id of intervals) clearInterval(id);
    for (const id of frames) cancelAnimationFrame(id);
  });
  return {
    setTimeout: (
      handler: (...args: unknown[]) => void,
      delay?: number,
      ...args: unknown[]
    ) => {
      const run = guarded(handler);
      const id = setTimeout(() => {
        timeouts.delete(id);
        run(...args);
      }, delay);
      timeouts.add(id);
      return id;
    },
    clearTimeout: (id: ReturnType<typeof setTimeout>) => {
      timeouts.delete(id);
      clearTimeout(id);
    },
    setInterval: (
      handler: (...args: unknown[]) => void,
      delay?: number,
      ...args: unknown[]
    ) => {
      const id = setInterval(guarded(handler), delay, ...args);
      intervals.add(id);
      return id;
    },
    clearInterval: (id: ReturnType<typeof setInterval>) => {
      intervals.delete(id);
      clearInterval(id);
    },
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      const run = guarded(callback);
      const id = requestAnimationFrame((time) => {
        frames.delete(id);
        run(time);
      });
      frames.add(id);
      return id;
    },
    cancelAnimationFrame: (id: number) => {
      frames.delete(id);
      cancelAnimationFrame(id);
    },
  };
}

function createConsole(noteId: string) {
  const record =
    (level: "log" | "info" | "warn" | "error") =>
    (...args: unknown[]) => {
      console[level](`[${noteId.slice(0, 8)}]`, ...args);
      post({ type: "log", noteId, level, text: formatLogArgs(args) });
    };
  return Object.freeze({
    ...console,
    log: record("log"),
    info: record("info"),
    warn: record("warn"),
    error: record("error"),
    debug: record("log"),
  });
}

const modules = new Map<string, Promise<Factory>>();
const maxCachedModules = 64;

function loadFactory(noteId: string, code: string) {
  const key = noteId + "\0" + code;
  let loaded = modules.get(key);
  if (!loaded) {
    if (modules.size >= maxCachedModules) {
      const oldest = modules.keys().next().value;
      if (oldest !== undefined) modules.delete(oldest);
    }
    const url = URL.createObjectURL(
      new Blob([code], { type: "text/javascript" }),
    );
    loaded = import(/* @vite-ignore */ url)
      .then((module: { default: Factory }) => module.default)
      .catch((error) => {
        modules.delete(key);
        throw error;
      })
      .finally(() => URL.revokeObjectURL(url));
    modules.set(key, loaded);
  }
  return loaded;
}

type MountedSpec = {
  key: number;
  noteId: string;
  css: string;
  component: Component;
};

/**
 * Library components as globals: each name is a wrapper that builds the
 * component from its factory on first use, inside the block or note that
 * renders it, so components can use each other (even recursively).
 */
function createComponentScope(
  factories: Map<string, Factory>,
  globals: Record<string, unknown>,
) {
  const built = new Map<string, Component<Record<string, unknown>>>();
  const scope: Record<string, Component<Record<string, unknown>>> = {};
  for (const name of factories.keys()) {
    scope[name] = (props) => {
      let component = built.get(name);
      if (!component) {
        const made = factories.get(name)!(
          { ...globals, ...scope },
          web,
          createLoopGuard(),
        );
        if (typeof made !== "function")
          throw new Error(
            `The ${name} component's default export must be a component function.`,
          );
        built.set(
          name,
          (component = made as Component<Record<string, unknown>>),
        );
      }
      return component(props);
    };
  }
  return scope;
}

/** In fit mode the frame takes its content's height, reported to the host. */
let sizeObserver: ResizeObserver | null = null;
function reportSize(root: HTMLElement) {
  const { width, height } = root.getBoundingClientRect();
  post({
    type: "size",
    width: Math.ceil(width),
    height: Math.ceil(height),
  });
}
function fitToContent(root: HTMLElement, inline: boolean) {
  root.style.width = inline ? "max-content" : "100%";
  if (sizeObserver) return;
  for (const element of [document.documentElement, document.body, root]) {
    element.style.height = "auto";
    element.style.overflow = "hidden";
  }
  sizeObserver = new ResizeObserver(() => reportSize(root));
  sizeObserver.observe(root);
}

function SandboxApp() {
  // One signal per note, plus the note order. A change to one note only
  // reruns what reads that note; lists rebuild only when they read them all.
  // Written from widget code too (optimistic updates), which may run in owned scopes.
  const [ids, setIds] = createSignal<string[]>([], { ownedWrite: true });
  const noteSignals = new Map<string, Signal<Note | undefined>>();
  const noteSignal = (id: string) => {
    let signal = noteSignals.get(id);
    if (!signal) {
      signal = createSignal<Note | undefined>(undefined, { ownedWrite: true });
      noteSignals.set(id, signal);
    }
    return signal;
  };
  const note = (id: string) => noteSignal(id)[0]();
  const setNote = (next: Note) => noteSignal(next.id)[1](() => next);
  const setOrder = (next: string[]) => {
    const kept = new Set(next);
    for (const id of untrack(ids)) if (!kept.has(id)) noteSignals.get(id)?.[1](undefined);
    setIds(next);
  };
  const notes = createMemo(() =>
    ids().flatMap((id) => {
      const current = note(id);
      return current ? [current] : [];
    }),
  );
  const [tags, setTags] = createSignal<TagSummary[]>([]);
  const [appearance, setAppearance] = createSignal<Appearance>("dark");
  const [mounted, setMounted] = createSignal<MountedSpec | null>(null);
  const properties = createPropertySignals((id, value, revision) =>
    dispatch({ type: "property", revision, id, json: JSON.stringify(value) }),
  );
  let localState: Record<string, unknown> = {};
  let syncedState: Record<string, unknown> | undefined;
  let renderSeq = 0;

  const notesById = createMemo(
    () => new Map(notes().map((note) => [note.id, note])),
  );

  createEffect(appearance, (mode) => {
    document.documentElement.classList.toggle("dark", mode === "dark");
    document.documentElement.dataset.appearance = mode;
    document.documentElement.style.colorScheme = mode;
  });

  const dispatch = (action: NodeAction) => {
    if (!currentNoteId) return;
    post({ type: "action", noteId: currentNoteId, action });
  };

  // Minimal AppContext for Kit.NotePreview / Kit.NotePreviewCard inside the sandbox.
  const previewApp = {
    notesById,
    appearance,
    open: (id: string) => dispatch({ type: "open", id }),
  } as unknown as AppStore;

  const handleMessage = (message: HostToSandbox) => {
    if (message.type === "scroll") {
      rail?.scroll(message.to, message.by);
      return;
    }
    if (message.type === "properties") {
      properties.receive(message.values, message.partial, message.acknowledged);
      return;
    }
    if (message.type === "patch") {
      if (message.definitions) publishDefinitions(message.definitions);
      if (message.tags) setTags(message.tags);
      if (message.appearance) setAppearance(message.appearance);
      message.notes?.forEach(setNote);
      if (message.ids) setOrder(message.ids);
      return;
    }
    if (message.type === "render") {
      const seq = ++renderSeq;
      currentNoteId = message.noteId;
      if (message.rail && !rail) rail = startSandboxRail(post);
      publishDefinitions(message.snapshot.definitions);
      message.snapshot.notes.forEach(setNote);
      setOrder(message.snapshot.notes.map((item) => item.id));
      setTags(message.snapshot.tags);
      setAppearance(message.snapshot.appearance);
      localState = message.snapshot.localState ?? {};
      syncedState = message.snapshot.syncedState;
      properties.reset(message.properties ?? {});
      const root = document.getElementById("root");
      isBlock = message.blockId !== undefined;
      if (message.fit && root) fitToContent(root, message.fit === "inline");

      const componentCode = Object.entries(message.components ?? {});
      void Promise.all([
        loadFactory(message.noteId, message.code),
        ...componentCode.map(([name, code]) =>
          loadFactory("component:" + name, code).then(
            (factory) => [name, factory] as const,
          ),
        ),
      ])
        .then(([factory, ...components]) => {
          if (seq !== renderSeq) return;
          const noteId = message.noteId;
          const component: Component = (props: Record<string, unknown>) => {
            const globals: Record<string, unknown> = {
              ...shared,
              ...createScopedTimers(noteId),
              itonox: createNodeSdk(
                {
                  notes,
                  notesById,
                  tags,
                  appearance,
                  dispatch,
                  note,
                  apply: setNote,
                  localState,
                  syncedState,
                  useProperty: properties.use,
                },
                noteId,
              ),
              console: createConsole(noteId),
              properties: properties.proxy,
              setProperty: properties.write,
            };
            const library = createComponentScope(
              new Map(components as (readonly [string, Factory])[]),
              globals,
            );
            const inner = (factory as Factory)(
              { ...globals, ...library },
              web,
              createLoopGuard(),
            );
            if (typeof inner !== "function") {
              throw new Error(
                "index.jsx's default export must be a component function.",
              );
            }
            onSettled(() => {
              if (seq !== renderSeq) return;
              // Chromium can defer ResizeObserver in a collapsed frame. Send
              // the first measurement directly, including after a reconnect.
              if (message.fit && root) reportSize(root);
              post({ type: "mounted", noteId });
            });
            return inner(props);
          };
          setMounted({
            key: seq,
            noteId,
            css: message.css,
            component,
          });
        })
        .catch((error) => {
          if (seq === renderSeq) reportError(message.noteId, error);
        });
    }
  };

  const onConnect = (event: MessageEvent) => {
    if (
      !event.data ||
      typeof event.data !== "object" ||
      (event.data as { type?: unknown }).type !== sandboxConnectType ||
      !event.ports[0]
    ) {
      return;
    }
    if (port) port.close();
    port = event.ports[0];
    port.onmessage = (portEvent: MessageEvent<HostToSandbox>) => {
      handleMessage(portEvent.data);
    };
    port.start();
    post({ type: "ready" });
  };

  window.addEventListener("message", onConnect);
  onCleanup(() => {
    sizeObserver?.disconnect();
    sizeObserver = null;
    window.removeEventListener("message", onConnect);
    port?.close();
    port = null;
  });

  return (
    <AppContext value={previewApp}>
      <Show when={mounted()}>
        {(current) => (
          <>
            <style>{current().css}</style>
            <Errored
              fallback={(error) => {
                queueMicrotask(() => reportError(current().noteId, error()));
                return null;
              }}
            >
              <Dynamic component={current().component} />
            </Errored>
          </>
        )}
      </Show>
    </AppContext>
  );
}

const root = document.getElementById("root");
if (root) render(() => <SandboxApp />, root);
