/** @jsxImportSource @solidjs/web */
import { createEffect, createMemo, createSignal, mapArray, onCleanup, untrack } from "solid-js";
import { registerRailFrame, reportRail, type RailSource } from "@itonox/core/scrollRail";
import type { AppStore } from "@itonox/core/register";
import { newNote, parseTags, untitledTitles, type Note } from "@itonox/notes";
import { readProperty, withTags } from "@itonox/tags/properties/model";
import {
  sandboxConnectType,
  type HostToSandbox,
  type NodeAction,
  type SandboxToHost,
} from "./protocol";
import {
  clearRuntimeError,
  recordDiagnosticLog,
  reportRuntimeError,
} from "./runtime";
import type { PropertyDefinition } from "@itonox/tags/properties/types";
import type { PropertySource } from "../properties";
import { applyNoteChange } from "./sdk";
import {
  flushInteractiveState,
  queueInteractiveState,
  readInteractiveLocalState,
  saveInteractiveLocalState,
} from "./state";

export const sandboxSrc = new URL("sandbox.html", window.location.href).href;

/**
 * Strips heavy binary/canvas payloads (`files`, freedraw strokes, chat
 * history, interactive source) before sending notes over `MessagePort`.
 * Large libraries can hold hundreds of MB of base64 images/PDFs in canvas
 * notes, which exceeds Chromium's `postMessage` IPC limit.
 */
const strippedNotes = new WeakMap<Note, Note>();

function stripNoteForSandbox(note: Note): Note {
  const cached = strippedNotes.get(note);
  if (cached) return cached;
  const textElements =
    note.kind === "canvas"
      ? note.elements
          .filter(
            (element) =>
              !element.isDeleted &&
              (element.type === "text" ||
                element.subtype === "math" ||
                typeof element.customData?.text === "string"),
          )
          .slice(0, 200)
          .map((element) => ({
            id: element.id,
            type: element.type,
            subtype: element.subtype,
            isDeleted: false,
            ...("text" in element && typeof element.text === "string"
              ? { text: element.text }
              : {}),
            ...("originalText" in element &&
            typeof element.originalText === "string"
              ? { originalText: element.originalText }
              : {}),
            ...(element.customData
              ? {
                  customData: {
                    ...(typeof element.customData.text === "string"
                      ? { text: element.customData.text }
                      : {}),
                    ...(typeof element.customData.latex === "string"
                      ? { latex: element.customData.latex }
                      : {}),
                  },
                }
              : {}),
          }))
      : [];

  const stripped: Note = {
    id: note.id,
    title: note.title,
    kind: note.kind,
    updated: note.updated,
    ...(note.creationDate && { creationDate: note.creationDate }),
    markdown: note.kind === "markdown" ? note.markdown : "",
    elements: textElements as unknown as Note["elements"],
    files: {},
    ...(note.properties && { properties: note.properties }),
    ...(note.ai && { ai: note.ai }),
    ...(note.interactive && {
      interactive: {
        source: "",
        meta: note.interactive.meta,
        ...(note.interactive.assets && { assets: note.interactive.assets }),
        ...(note.interactive.state && { state: note.interactive.state }),
      },
    }),
  };
  strippedNotes.set(note, stripped);
  return stripped;
}

type DerivedCopy = {
  /** The derived definitions this copy was built with. */
  defs: readonly PropertyDefinition[];
  /** Values of readers that depend on more than the note, as JSON. */
  live: string;
  note: Note;
};
/** The last copy with derived values per note, reused while those values hold. */
const derivedNotes = new WeakMap<Note, DerivedCopy>();

const sameDefs = (a: readonly PropertyDefinition[], b: readonly PropertyDefinition[]) =>
  a.length === b.length && a.every((def, i) => def === b[i]);

// Readers live in the host. Send only their values on the stripped copies,
// never the reader functions, OneNote links or the original file payloads.
function toSandboxNote(note: Note, derived: readonly PropertyDefinition[]): Note {
  if (!derived.length) return stripNoteForSandbox(note);
  // "computed" readers depend only on the note, so a note keeps its copy until
  // it changes. Other readers can depend on app state and are read every time.
  const live = derived.filter(def => def.source !== "computed");
  const liveValues = live.map(def => readProperty(note, def));
  const liveJson = JSON.stringify(liveValues);
  const cached = derivedNotes.get(note);
  if (cached && cached.live === liveJson && sameDefs(cached.defs, derived))
    return cached.note;
  const stripped = stripNoteForSandbox(note);
  const properties = { ...stripped.properties };
  for (const def of derived) {
    const index = live.indexOf(def);
    const value = index < 0 ? readProperty(note, def) : liveValues[index];
    if (value !== undefined) properties[def.id] = value;
  }
  const copy = { ...stripped, properties };
  derivedNotes.set(note, { defs: derived, live: liveJson, note: copy });
  return copy;
}

type ActionScope = {
  /** Diagnostics and local state go here: the note, or `<note>#<block>`. */
  scope: string;
  blockId?: string;
  properties?: PropertySource;
  /** Sends the current property values again (undoes a rejected write). */
  resendProperties?: () => void;
};

function executeAction(
  app: AppStore,
  noteId: string,
  action: NodeAction,
  { scope, blockId, properties, resendProperties }: ActionScope,
) {
  const self = app.latestNotes().find((item) => item.id === noteId);
  const canWrite =
    !!self?.interactive?.meta.permissions?.includes("notes:write");

  switch (action.type) {
    case "update": {
      if (!canWrite) {
        reportRuntimeError(
          scope,
          new Error(
            blockId === undefined
              ? 'This interactive note needs the "notes:write" permission.'
              : "Blocks can't change other notes.",
          ),
        );
        return;
      }
      const target = app.latestNotes().find((item) => item.id === action.id);
      if (!target) return;
      const next = applyNoteChange(target, action.change ?? {});
      if (next !== target) app.update(action.id, () => next);
      return;
    }
    case "create": {
      if (!canWrite) {
        reportRuntimeError(
          scope,
          new Error(
            blockId === undefined
              ? 'This interactive note needs the "notes:write" permission.'
              : "Blocks can't change other notes.",
          ),
        );
        return;
      }
      const kind = action.kind === "canvas" ? "canvas" : "markdown";
      if (action.markdown !== undefined && kind !== "markdown") return;
      const base = newNote(
        kind,
        String(action.title ?? "")
          .trim()
          .slice(0, 80) || untitledTitles[kind],
      );
      const created: Note = withTags(
        {
          ...base,
          id:
            typeof action.id === "string" &&
            action.id.length > 0 &&
            action.id.length <= 120 &&
            !app.latestNotes().some((item) => item.id === action.id)
              ? action.id
              : base.id,
          ...(action.markdown !== undefined && {
            markdown: String(action.markdown),
          }),
        },
        parseTags((action.tags ?? []).join(",")),
      );
      app.commit([created, ...app.latestNotes()]);
      return;
    }
    case "open": {
      if (app.latestNotes().some((item) => item.id === action.id)) {
        app.open(action.id, undefined, true);
      }
      return;
    }
    case "state": {
      try {
        queueInteractiveState(
          app,
          noteId,
          action.key,
          JSON.parse(action.json),
          blockId,
        );
      } catch (error) {
        reportRuntimeError(scope, error);
      }
      return;
    }
    case "local": {
      saveInteractiveLocalState(scope, action.key, action.json);
      return;
    }
    case "property": {
      try {
        if (!properties) throw new Error("This code can't change properties.");
        properties.set(action.id, JSON.parse(action.json));
      } catch (error) {
        reportRuntimeError(scope, error);
        resendProperties?.();
      }
      return;
    }
  }
}

/**
 * Hosts a compiled interactive note inside an opaque-origin sandboxed iframe
 * (`sandbox="allow-scripts"`) communicating over a dedicated MessageChannel.
 */
export function SandboxFrame(props: {
  app: AppStore;
  noteId: string;
  code: string;
  css: string;
  title?: string;
  /** Let the Claude handle act as this note's scrollbar (packages/itonox-core/src/scrollRail.ts). */
  rail?: boolean;
  /** Renders a `solid` block of note `noteId`. */
  blockId?: string;
  /** Diagnostics and local state id (defaults to `noteId`). */
  scope?: string;
  /** Size the frame to its content instead of filling its parent. */
  fit?: boolean | "inline";
  /** Compiled library components the code uses, by name. */
  components?: Record<string, string>;
  /** Values of the `properties` global, and `setProperty`. */
  properties?: PropertySource;
  onSize?: (height: number, width: number) => void;
  /** Cmd/Ctrl-click inside a `solid` block. */
  onEdit?: () => void;
}) {
  let iframe: HTMLIFrameElement | undefined;
  let port: MessagePort | null = null;
  let ready = false;
  let acknowledged = 0;
  const scope = () => props.scope ?? props.noteId;

  const syncedState = () => {
    const note = untrack(props.app.notesById).get(props.noteId);
    const state =
      props.blockId === undefined
        ? note?.interactive?.state
        : note?.blocks?.[props.blockId];
    return { ...state };
  };

  const post = (message: HostToSandbox) => {
    if (!ready || !port) return false;
    port.postMessage(message);
    return true;
  };

  // Each note syncs on its own: one row per note id, whose sandbox copy
  // recomputes only when that note (or a live derived value) changes.
  // Changes collect into one patch per tick, carrying just those notes.
  const derived = createMemo<PropertyDefinition[]>((prev) => {
    const next = props.app.propertyDefinitions().filter((def) => def.source);
    return prev && sameDefs(prev, next) ? prev : next;
  });
  const meta = () => ({
    definitions: props.app.propertyDefinitions(),
    tags: props.app
      .categories()
      .map(({ tag, color, icon }) => ({ tag, color, icon })),
    appearance: props.app.appearance(),
  });
  /** The copy of each note the sandbox has. */
  const sent = new Map<string, Note>();
  const changed = new Map<string, Note>();
  let orderChanged = false;
  let metaChanged = false;
  let scheduled = false;

  function flush() {
    scheduled = false;
    if (!ready) return;
    const notes = [...changed.values()];
    if (!notes.length && !orderChanged && !metaChanged) return;
    const posted = post({
      type: "patch",
      ...(notes.length && { notes }),
      ...(orderChanged && { ids: untrack(props.app.notes).map((note) => note.id) }),
      ...(metaChanged && untrack(meta)),
    });
    if (!posted) return;
    for (const note of notes) sent.set(note.id, note);
    changed.clear();
    orderChanged = metaChanged = false;
  }
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(flush);
  }

  const rows = mapArray(
    () => props.app.notes(),
    (note, index) => {
      const id = untrack(note).id;
      const copy = createMemo(() => toSandboxNote(note(), derived()));
      createEffect(copy, (next) => {
        if (sent.get(id) === next) changed.delete(id);
        else changed.set(id, next);
        schedule();
      });
      let placed = false;
      createEffect(index, () => {
        if (!placed) return void (placed = true);
        orderChanged = true;
        schedule();
      });
      onCleanup(() => {
        sent.delete(id);
        changed.delete(id);
        orderChanged = true;
        schedule();
      });
      return copy;
    },
    { keyed: (note) => note.id },
  );
  // A new note's row is created mid-list; the order effect above only fires on moves.
  let rowCount = 0;
  createEffect(
    () => rows().length,
    (count) => {
      if (count > rowCount) orderChanged = true;
      rowCount = count;
      schedule();
    },
  );
  createEffect(meta, () => {
    metaChanged = true;
    schedule();
  });

  const snapshot = () => ({
    ...meta(),
    notes: rows().map((copy) => copy()),
  });

  // Keep a layout viewport even before async content appears so Chromium
  // continues delivering resize observations to the sandbox.
  const [fitHeight, setFitHeight] = createSignal(1);

  // Last scroll report from the sandbox; scrolling is relayed over the port.
  let railMetrics = { top: 0, height: 0, client: 0 };
  let railBox = { top: 0, height: 0 };
  const railSource: RailSource = {
    rect: () => {
      const box = iframe!.getBoundingClientRect();
      return new DOMRect(
        box.left,
        box.top + railBox.top,
        box.width,
        railBox.height || box.height,
      );
    },
    metrics: () => railMetrics,
    scrollTo: (to) => post({ type: "scroll", to }),
    scrollBy: (by) => post({ type: "scroll", by }),
  };

  const sendRender = () => {
    const current = untrack(snapshot);
    const posted = post({
      type: "render",
      rail: props.rail,
      noteId: props.noteId,
      code: props.code,
      css: props.css,
      ...(props.blockId !== undefined && { blockId: props.blockId }),
      ...(props.fit && { fit: props.fit }),
      ...(props.components && { components: props.components }),
      ...(props.properties && {
        properties: untrack(() => props.properties!.values()),
      }),
      snapshot: {
        ...current,
        localState: readInteractiveLocalState(scope()),
        syncedState: syncedState(),
      },
    });
    if (!posted) return;
    sent.clear();
    for (const note of current.notes) sent.set(note.id, note);
    changed.clear();
    orderChanged = metaChanged = false;
  };

  const connect = () => {
    const win = iframe?.contentWindow;
    if (!win) return;
    if (port) port.close();
    ready = false;
    acknowledged = 0;
    const channel = new MessageChannel();
    port = channel.port1;
    port.onmessage = (event: MessageEvent<SandboxToHost>) => {
      const msg = event.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "ready") {
        ready = true;
        sendRender();
      } else if (msg.type === "mounted") {
        clearRuntimeError(scope());
      } else if (msg.type === "error") {
        reportRuntimeError(scope(), msg.message);
      } else if (msg.type === "log") {
        recordDiagnosticLog(scope(), msg.level, msg.text);
      } else if (msg.type === "edit") {
        props.onEdit?.();
      } else if (msg.type === "size") {
        if (props.fit) setFitHeight(Math.max(1, msg.height));
        props.onSize?.(msg.height, msg.width);
      } else if (msg.type === "action") {
        if (msg.action.type === "property") acknowledged = msg.action.revision;
        executeAction(props.app, props.noteId, msg.action, {
          scope: scope(),
          ...(props.blockId !== undefined && { blockId: props.blockId }),
          ...(props.properties && { properties: props.properties }),
          resendProperties: () => {
            const values = untrack(() => props.properties?.values());
            if (!values) return;
            post({ type: "properties", acknowledged, values });
          },
        });
      } else if (msg.type === "rail" && props.rail && iframe) {
        railMetrics = { top: msg.top, height: msg.height, client: msg.client };
        railBox = { top: msg.boxTop, height: msg.boxHeight };
        // Kept-alive notes in the background are display: none.
        if (iframe.getClientRects().length)
          reportRail(railSource, msg.scrolled);
      }
    };
    port.start();
    win.postMessage({ type: sandboxConnectType }, "*", [channel.port2]);
  };

  createEffect(
    () => ({
      noteId: props.noteId,
      code: props.code,
      css: props.css,
      components: props.components,
    }),
    () => {
      if (ready) sendRender();
    },
  );

  createEffect(
    () => props.properties,
    (source) =>
      source?.subscribe((values, partial) =>
        post({ type: "properties", acknowledged, values, partial }),
      ),
  );

  onCleanup(() => {
    flushInteractiveState(props.app, props.noteId);
    ready = false;
    port?.close();
    port = null;
  });

  return (
    <iframe
      ref={(element: HTMLIFrameElement) => {
        iframe = element;
        if (props.rail) registerRailFrame(element, railSource);
      }}
      src={sandboxSrc}
      sandbox="allow-scripts"
      title={props.title || "Interactive note"}
      class={
        props.fit
          ? "block w-full border-0 bg-transparent"
          : "interactive-sandbox-frame"
      }
      style={props.fit ? { height: `${fitHeight()}px` } : undefined}
      onLoad={connect}
    />
  );
}
