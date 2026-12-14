/** @jsxImportSource @solidjs/web */
import { createEffect, onCleanup, untrack } from "solid-js";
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
function toSandboxNotes(notes: Note[], definitions: PropertyDefinition[]): Note[] {
  const derived = definitions.filter(def => def.source);
  if (!derived.length) return notes.map(stripNoteForSandbox);
  // "computed" readers depend only on the note, so a note keeps its copy until
  // it changes. Other readers can depend on app state and are read every time.
  const live = derived.filter(def => def.source !== "computed");
  return notes.map(note => {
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
  });
}

function executeAction(app: AppStore, noteId: string, action: NodeAction) {
  const self = app.latestNotes().find((item) => item.id === noteId);
  const canWrite = !!self?.interactive?.meta.permissions?.includes("notes:write");

  switch (action.type) {
    case "update": {
      if (!canWrite) {
        reportRuntimeError(
          noteId,
          new Error('This interactive note needs the "notes:write" permission.'),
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
          noteId,
          new Error('This interactive note needs the "notes:write" permission.'),
        );
        return;
      }
      const kind = action.kind === "canvas" ? "canvas" : "markdown";
      if (action.markdown !== undefined && kind !== "markdown") return;
      const base = newNote(
        kind,
        String(action.title ?? "").trim().slice(0, 80) || untitledTitles[kind],
      );
      const created: Note = withTags({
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
      }, parseTags((action.tags ?? []).join(",")));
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
        queueInteractiveState(app, noteId, action.key, JSON.parse(action.json));
      } catch (error) {
        reportRuntimeError(noteId, error);
      }
      return;
    }
    case "local": {
      saveInteractiveLocalState(noteId, action.key, action.json);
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
  /** Let the Claude handle act as this note's scrollbar (app/scrollRail.ts). */
  rail?: boolean;
}) {
  let iframe: HTMLIFrameElement | undefined;
  let port: MessagePort | null = null;
  let ready = false;
  /** The notes the sandbox has, so later snapshots send only what changed. */
  let sent: Note[] = [];

  const snapshot = () => ({
    notes: toSandboxNotes(props.app.notes(), props.app.propertyDefinitions()),
    definitions: props.app.propertyDefinitions(),
    tags: props.app
      .categories()
      .map(({ tag, color, icon }) => ({ tag, color, icon })),
    appearance: props.app.appearance(),
  });

  const post = (message: HostToSandbox) => {
    if (!ready || !port) return false;
    port.postMessage(message);
    return true;
  };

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
      snapshot: {
        ...current,
        localState: readInteractiveLocalState(props.noteId),
      },
    });
    if (posted) sent = current.notes;
  };

  const connect = () => {
    const win = iframe?.contentWindow;
    if (!win) return;
    if (port) port.close();
    ready = false;
    const channel = new MessageChannel();
    port = channel.port1;
    port.onmessage = (event: MessageEvent<SandboxToHost>) => {
      const msg = event.data;
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "ready") {
        ready = true;
        sendRender();
      } else if (msg.type === "mounted") {
        clearRuntimeError(props.noteId);
      } else if (msg.type === "error") {
        reportRuntimeError(props.noteId, msg.message);
      } else if (msg.type === "log") {
        recordDiagnosticLog(props.noteId, msg.level, msg.text);
      } else if (msg.type === "action") {
        executeAction(props.app, props.noteId, msg.action);
      } else if (msg.type === "rail" && props.rail && iframe) {
        railMetrics = { top: msg.top, height: msg.height, client: msg.client };
        railBox = { top: msg.boxTop, height: msg.boxHeight };
        // Kept-alive notes in the background are display: none.
        if (iframe.getClientRects().length) reportRail(railSource, msg.scrolled);
      }
    };
    port.start();
    win.postMessage({ type: sandboxConnectType }, "*", [channel.port2]);
  };

  createEffect(
    () => ({ noteId: props.noteId, code: props.code, css: props.css }),
    () => {
      if (ready) sendRender();
    },
  );

  // Cloning the whole library for every edit is slow, so when the notes
  // and their order are unchanged, send only the notes that changed.
  createEffect(snapshot, (next) => {
    const sameOrder =
      next.notes.length === sent.length &&
      next.notes.every((note, i) => note.id === sent[i].id);
    const posted = sameOrder
      ? post({
          type: "patch",
          snapshot: { ...next, notes: next.notes.filter((note, i) => note !== sent[i]) },
        })
      : post({ type: "snapshot", snapshot: next });
    if (posted) sent = next.notes;
  });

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
      class="interactive-sandbox-frame"
      onLoad={connect}
    />
  );
}
