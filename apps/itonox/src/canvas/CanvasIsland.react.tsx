/** @jsxImportSource react */
import {
  Excalidraw,
  useMathSubtype,
} from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type {
  BinaryFiles,
  ExcalidrawImperativeAPI,
  UIOptions,
} from "@excalidraw/excalidraw/types";
import { Sparkles } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import "@excalidraw/excalidraw/css/styles.scss";

export type CanvasIslandNote = {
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
 * Persistent Excalidraw island. Mounted once and reused across canvas notes so
 * switching spaces or notes never pays the cost of tearing down and recreating
 * the React tree and Excalidraw engine.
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
  const [initialData] = useState(() => ({
    elements: structuredClone(note.elements) as ExcalidrawElement[],
    files: { ...note.files },
    scrollToContent: true,
  }));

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

  const handleChange = useCallback(
    (elements: readonly ExcalidrawElement[], _: unknown, files: BinaryFiles) => {
      onChangeRef.current(elements, files);
    },
    [],
  );

  const renderTopRightUI = useCallback(
    () => (
      <button
        type="button"
        className="canvas-claude-toggle"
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
