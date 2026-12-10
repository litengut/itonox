/** @jsxImportSource react */
import {
  Excalidraw,
  setTransparentDarkBackground,
  useMathSubtype,
} from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
  UIOptions,
} from "@excalidraw/excalidraw/types";
import { useCallback, useRef, useState } from "react";
import "@excalidraw/excalidraw/css/styles.scss";
import "./canvas-night.css";
import { canvasViewport, rememberCanvasViewport } from "../app/session";

// Show the space-tinted background from canvas-night.css behind the dark canvas.
setTransparentDarkBackground(true);

export type CanvasIslandNote = {
  id: string;
  elements: readonly ExcalidrawElement[];
  files: BinaryFiles;
};

const CANVAS_UI_OPTIONS: UIOptions = {
  getFormFactor: () => "desktop",
  desktopUIMode: "full",
  canvasActions: {
    loadScene: false,
    saveToActiveFile: false,
    export: false,
    toggleTheme: false,
  },
};

/**
 * One mounted Excalidraw instance, kept alive in the canvas pool so switching
 * spaces or tabs is a pure visibility flip with zero React re-renders, zero
 * toolbar teardown, and zero canvas redraws. Inactive slots are `inert` and
 * blurred, and Excalidraw's own copy/cut/paste listeners guard on
 * `document.activeElement` being inside the container.
 */
export function CanvasIsland({
  note,
  appearance,
  onApi,
  onChange,
}: {
  note: CanvasIslandNote;
  appearance: "light" | "dark";
  onApi: (api: ExcalidrawImperativeAPI) => void;
  onChange: (
    elements: readonly ExcalidrawElement[],
    files: BinaryFiles,
  ) => void;
}) {
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const [initialData] = useState(() => {
    // After a page reload, reopen at the viewport the canvas was left at.
    const viewport = canvasViewport(note.id);
    return {
      elements: structuredClone(note.elements) as ExcalidrawElement[],
      files: { ...note.files },
      scrollToContent: !viewport,
      ...(viewport && {
        appState: {
          scrollX: viewport.scrollX,
          scrollY: viewport.scrollY,
          zoom: { value: viewport.zoom as AppState["zoom"]["value"] },
        },
      }),
    };
  });

  const onApiRef = useRef(onApi);
  onApiRef.current = onApi;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const handleApi = useCallback((instance: ExcalidrawImperativeAPI) => {
    setApi(instance);
    onApiRef.current(instance);
  }, []);

  const noteId = note.id;
  const handleChange = useCallback(
    (
      elements: readonly ExcalidrawElement[],
      appState: AppState,
      files: BinaryFiles,
    ) => {
      rememberCanvasViewport(noteId, {
        scrollX: appState.scrollX,
        scrollY: appState.scrollY,
        zoom: appState.zoom.value,
      });
      onChangeRef.current(elements, files);
    },
    [noteId],
  );

  useMathSubtype(api);

  return (
    <Excalidraw
      theme={appearance}
      initialData={initialData}
      excalidrawAPI={handleApi}
      onChange={handleChange}
      UIOptions={CANVAS_UI_OPTIONS}
    />
  );
}
