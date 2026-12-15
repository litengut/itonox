import type { Accessor } from "solid-js";
import type { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import type {
  BinaryFiles,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";
import type { Appearance } from "@itonox/core/register";
import type { ActiveScene } from "@itonox/core/scene";
import type { CanvasData } from "./data";

/** Elements to create, as `convertToExcalidrawElements` takes them. */
export type CanvasElementSkeletons = NonNullable<
  Parameters<typeof convertToExcalidrawElements>[0]
>;

/** What the canvas package offers other extensions. */
export type CanvasService = {
  /** The open canvas's Excalidraw API, when a canvas is shown. */
  api: Accessor<ExcalidrawImperativeAPI | null>;
  /** The Excalidraw theme: the app's appearance, or its opposite when flipped. */
  appearance: Accessor<Appearance>;
  /** Flips the canvas between matching and opposing the app's appearance. */
  toggleTheme: () => void;
  /** The open canvas's live scene. */
  activeScene: () => ActiveScene;
  /** The open canvas's theme and selected element ids (reactive where the canvas is). */
  view: () => {
    theme: "light" | "dark";
    selectedIds: Readonly<Record<string, boolean>>;
  };
  /**
   * Adds elements to the open canvas, or to a new canvas titled `title` when
   * no canvas is open, and shows them. `elements` are laid out from (0, 0):
   * they are moved to `at`, or to the right of the canvas's content. Returns
   * the number of elements added.
   */
  insertElements: (options: {
    title: string;
    elements: CanvasElementSkeletons;
    files?: BinaryFiles;
    at?: { x: number; y: number };
  }) => number;
  /** Shows a note changed outside the editor in its open canvas; `linksOnly` copies just customData. */
  reload: (noteId: string, linksOnly?: boolean) => void;
  /** Exports the active canvas as SVG. */
  exportSvg: () => Promise<void>;
};

declare module "@itonox/core/notes/types" {
  interface NoteKinds {
    canvas: CanvasData;
  }
}

declare module "@itonox/core/commands/types" {
  interface ContextKeys {
    /** Keyboard focus is inside an Excalidraw canvas. */
    canvasFocused: boolean;
  }
}

declare module "@itonox/core/extensions/services" {
  interface Services {
    canvas: CanvasService;
  }
  interface ServiceOwners {
    canvas: "canvas";
  }
}
