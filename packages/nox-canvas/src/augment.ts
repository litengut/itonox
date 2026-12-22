import type { Accessor } from "solid-js";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import type {
  BinaryFiles,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";
import type { Appearance } from "@nox/core/register";
import type { ActiveScene } from "@nox/core/scene";
import type { CanvasData } from "./data";

/** Elements to create, as `convertToExcalidrawElements` takes them. */
export type CanvasElementSkeletons = NonNullable<
  Parameters<typeof convertToExcalidrawElements>[0]
>;

/** What the canvas package offers other extensions. */
export type CanvasService = {
  /** The open canvas's Excalidraw API, when a canvas is shown. */
  api: Accessor<ExcalidrawImperativeAPI | null>;
  /**
   * The open canvas's API, always current: `null` while none is shown. Unlike
   * `api`, it already holds a canvas that was shown a moment ago, before Solid
   * applies signal writes.
   */
  latestApi: () => ExcalidrawImperativeAPI | null;
  /** Called by the canvas view with its Excalidraw API when it mounts, and with `null` when it goes away. */
  setApi: (api: ExcalidrawImperativeAPI | null) => void;
  /** Called by the canvas view on every change: saves the scene into the note (debounced). */
  onChange: (
    noteId: string,
    elements: readonly ExcalidrawElement[],
    files: BinaryFiles,
  ) => void;
  /** Immediately commit any debounced canvas edits. */
  flush: () => void;
  /** Selects the element `spaces.open` asked to focus, once the canvas has it (from search). */
  focusPending: (api: ExcalidrawImperativeAPI) => void;
  /**
   * Opens the canvas note `noteId` if needed and resolves with its live API.
   * Rejects when the note is missing or no canvas, or the canvas did not open in time.
   */
  waitFor: (noteId: string) => Promise<ExcalidrawImperativeAPI>;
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
  }) => Promise<number>;
  /** Shows a note changed outside the editor in its open canvas; `linksOnly` copies just customData. */
  reload: (noteId: string, linksOnly?: boolean) => void;
  /** Exports the shown note as a file: a Markdown note as `.md`, a canvas as `.excalidraw`, or as SVG with `svg`. */
  exportNote: (svg?: boolean) => Promise<void>;
  /** Opens the file picker for Markdown and Excalidraw imports, and the extensions' file importers. */
  openImport: () => void;
  /** Imports a file as a new note (or with an extension's importer); `at` is the scene point a dropped file lands on. */
  importFile: (file?: File, at?: { x: number; y: number }) => Promise<void>;
};

declare module "@nox/core/notes/types" {
  interface NoteKinds {
    canvas: CanvasData;
  }
}

declare module "@nox/core/commands/types" {
  interface ContextKeys {
    /** Keyboard focus is inside an Excalidraw canvas. */
    canvasFocused: boolean;
  }
}

declare module "@nox/core/extensions/services" {
  interface Services {
    canvas: CanvasService;
  }
  interface AppProvidedServices {
    canvas: true;
  }
}
