import type { ExcalidrawElement } from "@excalidraw/element/types";
import type {
  BinaryFiles,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";
import { createMemo, createSignal } from "solid-js";
import type { Accessor } from "solid-js";
import { readPreference, writePreference } from "@nox/core/preferences";
import { fileImporterFor, points } from "@nox/core/extensions";
import {
  isKind,
  noteTitle,
  type Note,
  type NoteOf,
} from "@nox/core/notes";
import { withProp, type PropertyValues } from "@nox/core/properties";
import type { Appearance } from "@nox/core/register";
import type { ActiveScene } from "@nox/core/scene";
import { noteTab, type TabKey } from "@nox/core/spaces";
import type { CanvasElementSkeletons, CanvasService } from "./augment";
import type { CanvasData } from "./data";
import { pausePreviews } from "./previewCache";

// The Excalidraw runtime stays out of the startup bundle: this module only
// imports its types. What runs synchronously with the live API is passed in
// (`host.convertElements`), the rest is loaded when an export or import needs it.
// `CaptureUpdateAction` from `@excalidraw/element`, as plain values.
const captureNever = "NEVER" as const;
const captureImmediately = "IMMEDIATELY" as const;

/** What the canvas session needs from the app: a small, explicit surface instead of the store. */
export type CanvasSessionHost = {
  /** The current notes, always up to date (not the signal). */
  latestNotes: () => Note[];
  /** The open note's ID, always up to date. */
  activeNoteId: () => string | null;
  /** The app's appearance; the canvas follows it unless flipped. */
  appearance: Accessor<Appearance>;
  ready: Accessor<boolean>;
  update: (id: string, change: (note: Note) => Note) => void;
  commit: (next: Note[]) => void;
  /** Keeps the note's tab open when it was a preview. */
  keepTab: (key: TabKey) => void;
  open: (id: string | null, element?: string, keep?: boolean) => void;
  settingsOpen: () => boolean;
  setMessage: (message: string) => void;
  /** A new note of `kind` (the store's `buildNote`). */
  buildNote: {
    (kind: "canvas", init?: { properties?: PropertyValues } & Partial<CanvasData>): NoteOf<"canvas">;
    (kind: "markdown", init: { properties?: PropertyValues; text: string }): Note;
  };
  /** Excalidraw's `convertToExcalidrawElements`. */
  convertElements: (elements: CanvasElementSkeletons) => ExcalidrawElement[];
};

export type CanvasSession = {
  /** The open canvas's API as a signal. */
  canvasApi: Accessor<ExcalidrawImperativeAPI | null>;
  /** The open canvas's API, always current (`null` while none is shown). */
  liveApi: () => ExcalidrawImperativeAPI | null;
  canvasAppearance: Accessor<Appearance>;
  toggleCanvasTheme: () => void;
  setCanvasApi: (api: ExcalidrawImperativeAPI | null) => void;
  onCanvasChange: (
    noteId: string,
    elements: readonly ExcalidrawElement[],
    files: BinaryFiles,
  ) => void;
  /** Writes the pending canvas edit into its note now. */
  flushCanvasChanges: () => void;
  /** Selects the element `open` asked to focus, once the canvas has it. */
  focus: (instance: ExcalidrawImperativeAPI) => void;
  /** Remembers the element the next shown canvas should focus. */
  expectFocus: (element: string | null) => void;
  /** Focuses the remembered element in the open canvas, if any. */
  focusLive: () => void;
  getActiveScene: () => ActiveScene;
  reloadCanvas: (id: string, linksOnly?: boolean) => void;
  waitForCanvas: (id: string) => Promise<ExcalidrawImperativeAPI>;
  insertCanvasElements: CanvasService["insertElements"];
  exportNote: (svg?: boolean) => Promise<void>;
  openImport: () => void;
  importFile: (file?: File, at?: { x: number; y: number }) => Promise<void>;
  /** True while a file is being imported. */
  importing: () => boolean;
  service: CanvasService;
};

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The files in `files` that `elements` use. */
export function noteFilesFor(
  elements: readonly ExcalidrawElement[],
  files: BinaryFiles,
): BinaryFiles {
  const used = new Set<string>();
  for (const element of elements) {
    if ("fileId" in element && element.fileId) used.add(element.fileId);
  }
  if (!used.size) return {};
  const out: BinaryFiles = {};
  for (const id of used) {
    if (files[id]) out[id] = files[id];
  }
  return out;
}

/**
 * The open canvas: its live Excalidraw API, the edits waiting to be written
 * into the note, and what works on them. Create it inside the store's owner.
 */
export function createCanvasSession(host: CanvasSessionHost): CanvasSession {
  // Plain mirrors: signal writes apply after a flush; handlers read these.
  let apiNow: ExcalidrawImperativeAPI | null = null;
  let focusElement: string | null = null;
  let importing = false;
  let pendingCanvas: {
    noteId: string;
    elements: readonly ExcalidrawElement[];
    files: BinaryFiles;
  } | null = null;
  let canvasSaveTimer: ReturnType<typeof setTimeout> | undefined;

  const [canvasApi, setCanvasApiSignal] =
    createSignal<ExcalidrawImperativeAPI | null>(null);

  // The canvas can be flipped to the opposite theme of the app (⌥⇧D).
  const [canvasThemeFlipped, setCanvasThemeFlipped] = createSignal(
    readPreference("canvasThemeFlipped") === true,
  );
  const canvasAppearance = createMemo<Appearance>(() => {
    const value = host.appearance();
    if (!canvasThemeFlipped()) return value;
    return value === "dark" ? "light" : "dark";
  });
  const toggleCanvasTheme = () => {
    const next = !canvasThemeFlipped();
    setCanvasThemeFlipped(next);
    writePreference("canvasThemeFlipped", next);
  };

  function focus(instance: ExcalidrawImperativeAPI) {
    const target = instance
      .getSceneElements()
      .find((element) => element.id === focusElement);
    if (!target) return;
    focusElement = null;
    instance.scrollToContent([target], { fitToViewport: true, animate: true });
    instance.updateScene({
      appState: { selectedElementIds: { [target.id]: true } },
    });
  }

  function flushCanvasChanges() {
    clearTimeout(canvasSaveTimer);
    canvasSaveTimer = undefined;
    const pending = pendingCanvas;
    if (!pending) return;
    pendingCanvas = null;
    const { noteId, elements, files } = pending;
    const scopedFiles = noteFilesFor(elements, files);
    host.update(noteId, (item) => {
      if (!isKind(item, "canvas")) return item;
      const unchanged =
        item.elements.length === elements.length &&
        elements.every((element, index) => {
          const before = item.elements[index]!;
          return (
            before.id === element.id &&
            before.version === element.version &&
            before.versionNonce === element.versionNonce
          );
        });
      const filesUnchanged =
        Object.keys(item.files).length === Object.keys(scopedFiles).length &&
        Object.values(scopedFiles).every(
          (file) => item.files[file.id]?.dataURL === file.dataURL,
        );
      if (unchanged && filesUnchanged) return item;
      return {
        ...item,
        elements: unchanged ? item.elements : structuredClone(elements),
        files: filesUnchanged ? item.files : scopedFiles,
      };
    });
  }

  function getActiveScene(): ActiveScene {
    flushCanvasChanges();
    const found = host.latestNotes().find((item) => item.id === host.activeNoteId());
    const note = found && isKind(found, "canvas") ? found : undefined;
    const elements = apiNow?.getSceneElements() ?? note?.elements ?? [];
    const files = apiNow
      ? noteFilesFor(elements, apiNow.getFiles())
      : note?.files ?? {};
    return {
      elements,
      files,
      background: apiNow?.getAppState().viewBackgroundColor ?? "#ffffff",
    };
  }

  /**
   * Brings a canvas note changed outside the editor (a sync) into the
   * open canvas. Otherwise the canvas's next save writes its older copy over
   * the note: drawings lose the links a sync put in their customData, and the
   * next pull can no longer match them. With `linksOnly`,
   * only each element's customData is copied, keeping edits made meanwhile.
   */
  function reloadCanvas(id: string, linksOnly = false) {
    const found = host.latestNotes().find((item) => item.id === id);
    const api = apiNow;
    if (!api || host.activeNoteId() !== id || !found || !isKind(found, "canvas")) return;
    const note = found;
    let elements: ExcalidrawElement[];
    if (linksOnly) {
      const saved = new Map(
        note.elements.map((element) => [element.id, element]),
      );
      elements = api.getSceneElementsIncludingDeleted().map((element) => {
        const customData = saved.get(element.id)?.customData;
        return customData &&
          JSON.stringify(customData) !== JSON.stringify(element.customData)
          ? ({ ...element, customData } as ExcalidrawElement)
          : element;
      });
    } else {
      api.addFiles(Object.values(note.files));
      elements = structuredClone(note.elements) as ExcalidrawElement[];
    }
    api.updateScene({ elements, captureUpdate: captureNever });
    // A save already waiting holds the scene from before; give it this one.
    if (pendingCanvas?.noteId === id) {
      pendingCanvas = {
        ...pendingCanvas,
        elements: api.getSceneElementsIncludingDeleted(),
      };
    }
  }

  function setCanvasApi(api: ExcalidrawImperativeAPI | null) {
    apiNow = api;
    setCanvasApiSignal(api);
  }

  function onCanvasChange(
    noteId: string,
    elements: readonly ExcalidrawElement[],
    files: BinaryFiles,
  ) {
    if (host.activeNoteId() !== noteId) return;
    pausePreviews(1500);
    if (pendingCanvas && pendingCanvas.noteId !== noteId) {
      flushCanvasChanges();
    }
    pendingCanvas = { noteId, elements, files };
    clearTimeout(canvasSaveTimer);
    canvasSaveTimer = setTimeout(flushCanvasChanges, 400);
    const instance = apiNow;
    if (instance && focusElement)
      requestAnimationFrame(() => {
        if (apiNow === instance) focus(instance);
      });
  }

  /** Opens a canvas if needed and waits for its live Excalidraw API. */
  async function waitForCanvas(id: string) {
    const target = host.latestNotes().find((item) => item.id === id);
    if (!target) throw new Error("No note has that ID.");
    if (!isKind(target, "canvas")) throw new Error("That note is not a canvas.");
    if (host.activeNoteId() !== id || host.settingsOpen()) host.open(id, undefined, true);
    const deadline = Date.now() + 10000;
    while (!(apiNow && host.activeNoteId() === id)) {
      if (Date.now() > deadline)
        throw new Error("The canvas did not open in time.");
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return apiNow;
  }

  // ----------------------------------------------------------- import/export
  async function exportNote(svg = false) {
    flushCanvasChanges();
    const note = host.latestNotes().find((item) => item.id === host.activeNoteId());
    if (!note) return;
    const name = noteTitle(note).replace(/[\\/:*?"<>|]/g, "-");
    try {
      if (isKind(note, "markdown"))
        download(name + ".md", note.text, "text/markdown");
      else if (!isKind(note, "canvas")) return;
      else if (svg) {
        const { exportToSvg } = await import("@excalidraw/excalidraw");
        const image = await exportToSvg({
          elements: note.elements,
          files: note.files,
          appState: { exportBackground: true, viewBackgroundColor: "#ffffff" },
        });
        download(name + ".svg", image.outerHTML, "image/svg+xml");
      } else {
        const { serializeAsJSON } = await import("@excalidraw/excalidraw");
        download(
          name + ".excalidraw",
          serializeAsJSON(note.elements, {}, note.files, "local"),
          "application/json",
        );
      }
    } catch (error) {
      host.setMessage(String(error));
    }
  }

  /** See `CanvasService.insertElements`. */
  function insertCanvasElements(options: {
    title: string;
    elements: CanvasElementSkeletons;
    files?: BinaryFiles;
    at?: { x: number; y: number };
  }) {
    flushCanvasChanges();
    const current = host.latestNotes().find((value) => value.id === host.activeNoteId());
    const existing = current && isKind(current, "canvas") ? current : undefined;
    const item = existing ?? host.buildNote("canvas", { properties: { title: options.title } });
    const files = { ...item.files, ...options.files };
    const gap = 32;
    // Without a drop point, additions go to the right of everything already
    // on the canvas.
    const left =
      options.at?.x ??
      item.elements.reduce(
        (right, element) =>
          element.isDeleted
            ? right
            : Math.max(right, element.x + element.width + gap),
        0,
      );
    const top = options.at?.y ?? 0;
    const elements = host.convertElements(
      options.elements.map((element) => ({
        ...element,
        x: (element.x ?? 0) + left,
        y: (element.y ?? 0) + top,
      })),
    );
    if (!elements.length) return 0;
    const next = withProp(
      {
        ...item,
        elements: [...item.elements, ...elements],
        files,
      },
      "modified",
      Date.now(),
    );
    host.commit(
      existing
        ? host.latestNotes().map((value) => (value.id === next.id ? next : value))
        : [next, ...host.latestNotes()],
    );
    if (host.activeNoteId() === next.id && apiNow) {
      host.keepTab(noteTab(next.id));
      apiNow.addFiles(Object.values(files));
      apiNow.updateScene({
        elements: next.elements,
        captureUpdate: captureImmediately,
      });
      if (!options.at)
        apiNow.scrollToContent(elements, { fitToViewport: true });
    } else host.open(next.id, elements[0]?.id, true);
    return elements.length;
  }

  async function importFile(file?: File, at?: { x: number; y: number }) {
    if (!file || !host.ready() || importing) return;
    flushCanvasChanges();
    importing = true;
    const title = file.name.replace(/\.[^.]+$/, "");
    try {
      const importer = fileImporterFor(file);
      if (importer) {
        await importer.import(file, at);
      } else {
        const properties = { title };
        let item: Note;
        if (/\.md$/i.test(file.name))
          item = host.buildNote("markdown", { properties, text: await file.text() });
        else {
          const scene = JSON.parse(await file.text());
          if (!Array.isArray(scene.elements))
            throw new Error("Choose an Excalidraw scene file.");
          const { restoreElements } = await import("@excalidraw/excalidraw");
          item = host.buildNote("canvas", {
            properties,
            elements: restoreElements(scene.elements, null),
            files: scene.files ?? {},
          });
        }
        host.commit([item, ...host.latestNotes()]);
        host.open(item.id, undefined, true);
      }
    } catch (error) {
      host.setMessage((error as Error).message);
    } finally {
      importing = false;
    }
  }

  function openImport() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = [
      ...points.importers.items().flatMap((importer) => importer.extensions),
      ".md",
      ".excalidraw",
      ".json",
    ].join(",");
    input.hidden = true;
    input.onchange = () => {
      const file = input.files?.[0];
      input.onchange = null;
      void importFile(file);
    };
    input.click();
  }

  const service: CanvasService = {
    api: canvasApi,
    appearance: canvasAppearance,
    toggleTheme: toggleCanvasTheme,
    activeScene: getActiveScene,
    view: () => {
      const state = canvasApi()?.getAppState();
      const theme =
        state?.theme ?? (canvasAppearance() === "dark" ? "dark" : "light");
      return {
        theme: theme === "dark" ? "dark" : "light",
        selectedIds: state?.selectedElementIds ?? {},
      };
    },
    insertElements: insertCanvasElements,
    reload: reloadCanvas,
    exportNote,
    openImport,
    importFile,
    latestApi: () => apiNow,
    setApi: setCanvasApi,
    onChange: onCanvasChange,
    flush: flushCanvasChanges,
    focusPending: focus,
    waitFor: waitForCanvas,
  };

  return {
    canvasApi,
    liveApi: () => apiNow,
    canvasAppearance,
    toggleCanvasTheme,
    setCanvasApi,
    onCanvasChange,
    flushCanvasChanges,
    focus,
    expectFocus: (element) => {
      focusElement = element;
    },
    focusLive: () => {
      if (apiNow) focus(apiNow);
    },
    getActiveScene,
    reloadCanvas,
    waitForCanvas,
    insertCanvasElements,
    exportNote,
    openImport,
    importFile,
    importing: () => importing,
    service,
  };
}
