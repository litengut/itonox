/** @jsxImportSource react */
import {
  Excalidraw,
  useMathSubtype,
} from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type {
  BinaryFiles,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";
import { Sparkles } from "lucide-react";
import { useState } from "react";
import "@excalidraw/excalidraw/css/styles.scss";

export type CanvasIslandNote = {
  elements: readonly ExcalidrawElement[];
  files: BinaryFiles;
};

/** Excalidraw for one note. Remount (new root) to switch notes. */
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
  useMathSubtype(api);
  return (
    <Excalidraw
      theme={appearance}
      renderTopRightUI={() => (
        <button
          type="button"
          className="canvas-claude-toggle"
          aria-label="Claude"
          aria-pressed={claudeOpen}
          title={claudeLabel}
          onClick={onToggleClaude}
        >
          <Sparkles size={16} aria-hidden="true" />
        </button>
      )}
      initialData={initialData}
      excalidrawAPI={(instance) => {
        setApi(instance);
        onApi(instance);
      }}
      onChange={(elements, _, files) => onChange(elements, files)}
      UIOptions={{
        getFormFactor: () => "desktop",
        desktopUIMode: "full",
        canvasActions: {
          loadScene: false,
          saveToActiveFile: false,
          export: false,
          toggleTheme: false,
        },
      }}
    />
  );
}
