/** @jsxImportSource @solidjs/web */
import { CaptureUpdateAction } from "@excalidraw/element";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";
import { createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createEffect, createMemo, onSettled } from "solid-js";
import { useApp } from "../app/context";
import type { Note } from "../notes";
import { shortcutLabel } from "../ui/Kbd";
import { CanvasIsland } from "./CanvasIsland.react";
import "./canvas.css";

type SavedViewport = {
  scrollX: number;
  scrollY: number;
  zoom: AppState["zoom"];
};

/**
 * The persistent canvas host: mounts a single React Excalidraw island and
 * reuses it across canvas notes and space switches, swapping scenes in place
 * instead of tearing down and remounting Excalidraw.
 */
export function Canvas(props: { active: boolean }) {
  const app = useApp();
  let host!: HTMLDivElement;
  let root: Root | undefined;
  let api: ExcalidrawImperativeAPI | null = null;
  let loadedId: string | undefined;
  let loadedElements: Note["elements"] | undefined;
  let loadedFiles: Note["files"] | undefined;
  let switching = false;
  const viewports = new Map<string, SavedViewport>();

  // Tracks the active canvas note id only, so edits to the note don't reload it.
  const canvasNoteId = createMemo(() => {
    const note = app.activeNote();
    return note?.kind === "canvas" ? note.id : undefined;
  });

  function saveViewport(id: string | undefined) {
    if (!api || !id) return;
    const state = api.getAppState();
    viewports.set(id, {
      scrollX: state.scrollX,
      scrollY: state.scrollY,
      zoom: state.zoom,
    });
  }

  function loadNoteIntoApi(instance: ExcalidrawImperativeAPI, id: string) {
    const note = app.latestNotes().find((item) => item.id === id);
    if (!note || note.kind !== "canvas") return;
    if (loadedId && loadedId !== id) saveViewport(loadedId);

    switching = true;
    try {
      const currentFiles = instance.getFiles();
      const nextFiles = note.files ?? {};
      for (const key of Object.keys(currentFiles)) {
        if (!(key in nextFiles)) delete currentFiles[key];
      }
      instance.resetScene({ resetLoadingState: true });
      const fileList = Object.values(nextFiles);
      if (fileList.length) instance.addFiles(fileList);

      const elements = structuredClone(note.elements) as ExcalidrawElement[];
      const savedViewport = viewports.get(id);
      instance.updateScene({
        elements,
        appState: savedViewport ?? undefined,
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      instance.history.clear();

      loadedId = id;
      loadedElements = note.elements;
      loadedFiles = note.files;
      app.setCanvasApi(instance);

      requestAnimationFrame(() => {
        if (loadedId !== id || !props.active) return;
        instance.refresh();
        if (!savedViewport && elements.some((element) => !element.isDeleted)) {
          instance.scrollToContent(undefined, { fitToViewport: false });
        }
        app.focusPendingElement(instance);
      });
    } finally {
      switching = false;
    }
  }

  function renderIsland(initialNote: Note) {
    return h(CanvasIsland, {
      note: initialNote,
      appearance: app.appearance(),
      claudeOpen: app.showClaude(),
      claudeLabel: `Claude (${shortcutLabel("Shift+J")})`,
      onToggleClaude: () => app.setShowClaude(!app.showClaude()),
      onApi: (instance) => {
        api = instance;
        const currentId = canvasNoteId();
        if (currentId && currentId !== loadedId) {
          loadNoteIntoApi(instance, currentId);
          return;
        }
        if (props.active && loadedId) {
          app.setCanvasApi(instance);
          requestAnimationFrame(() => {
            if (loadedId === currentId && props.active) {
              instance.refresh();
              app.focusPendingElement(instance);
            }
          });
        }
      },
      onChange: (elements: readonly ExcalidrawElement[], files: BinaryFiles) => {
        if (switching || !loadedId) return;
        app.onCanvasChange(loadedId, elements, files);
      },
    });
  }

  // Mount once and keep theme / Claude toggle props in sync.
  createEffect(
    () => ({
      active: props.active,
      id: canvasNoteId(),
      appearance: app.appearance(),
      claude: app.showClaude(),
    }),
    ({ active, id }) => {
      if (!active || !id) {
        if (loadedId) {
          saveViewport(loadedId);
          app.flushCanvasChanges();
          const current = app.latestNotes().find((item) => item.id === loadedId);
          loadedElements = current?.elements;
          loadedFiles = current?.files;
        }
        return;
      }

      const note = app.latestNotes().find((item) => item.id === id);
      if (!note || note.kind !== "canvas") return;

      if (!root) {
        loadedId = id;
        loadedElements = note.elements;
        loadedFiles = note.files;
        root = createRoot(host);
        root.render(renderIsland(note));
        return;
      }

      // Update React props (appearance / claudeOpen) on the existing root.
      root.render(renderIsland(note));

      if (!api) return;

      const needsReload =
        loadedId !== id ||
        loadedElements !== note.elements ||
        loadedFiles !== note.files;

      if (needsReload) {
        loadNoteIntoApi(api, id);
      } else {
        // Same canvas returning from being hidden: instant resume.
        app.setCanvasApi(api);
        const instance = api;
        requestAnimationFrame(() => {
          if (loadedId === id && props.active) {
            instance.refresh();
            app.focusPendingElement(instance);
          }
        });
      }
    },
  );

  onSettled(() => () => {
    app.flushCanvasChanges();
    root?.unmount();
    root = undefined;
    api = null;
    loadedId = undefined;
    loadedElements = undefined;
    loadedFiles = undefined;
    app.setCanvasApi(null);
  });

  return <div class="canvas-host" ref={host} />;
}
