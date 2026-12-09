/** @jsxImportSource react */
import {
  Excalidraw,
  useMathSubtype,
} from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
  UIOptions,
} from "@excalidraw/excalidraw/types";
import { Sparkles } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import "@excalidraw/excalidraw/css/styles.scss";
import { canvasViewport, rememberCanvasViewport } from "../app/session";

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
  claudeOpen,
  claudeLabel,
  onToggleClaude,
  onApi,
  onChange,
}: {
  note: CanvasIslandNote;
  appearance: "light" | "dark";
  claudeOpen: boolean;
  claudeLabel: string;
  onToggleClaude: () => void;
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

  const onToggleClaudeRef = useRef(onToggleClaude);
  onToggleClaudeRef.current = onToggleClaude;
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

  const renderTopRightUI = useCallback(
    () => (
      <button
        type="button"
        className="inline-flex size-[34px] cursor-pointer items-center justify-center rounded-md bg-(--island-bg-color,transparent) text-(--icon-fill-color,currentColor) shadow-(--shadow-island,none) transition-[background-color,transform] duration-120 hover:bg-(--button-hover-bg,var(--hover)) active:scale-95 aria-pressed:bg-(--color-surface-primary-container,var(--accent-soft)) aria-pressed:text-(--color-on-primary-container,var(--accent))"
        aria-label="Claude"
        aria-pressed={claudeOpen}
        title={claudeLabel}
        onClick={() => onToggleClaudeRef.current()}
      >
        <Sparkles size={16} aria-hidden="true" />
      </button>
    ),
    [claudeOpen, claudeLabel],
  );

  useMathSubtype(api);

  return (
    <Excalidraw
      theme={appearance}
      renderTopRightUI={renderTopRightUI}
      initialData={initialData}
      excalidrawAPI={handleApi}
      onChange={handleChange}
      UIOptions={CANVAS_UI_OPTIONS}
    />
  );
}
