/**
 * Transitional: the narrow app API extensions use until services replace it
 * (phase 6). Reached through `ext.app`.
 */
import type { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import type { AppStore } from "../register";
import type { Note } from "../notes/types";
import type { ActiveScene } from "../scene";


/** Transitional alias: the app's note is core's `Note`. */
export type AppNote = Note;

/**
 * What an extension may do to the app. Deliberately small: extensions read
 * notes and change them through these calls, never through store internals.
 */
/** The app's one-field dialog. */
export type ExtensionForm = {
  title: string;
  /** Field label; an empty label shows a confirmation without a field. */
  label: string;
  value: string;
  detail?: string;
  confirmLabel?: string;
  destructive?: boolean;
  /** Throw an Error to show its message and keep the dialog open. */
  confirm: (value: string) => void;
  cancel?: () => void;
};

/** Elements to create, as `convertToExcalidrawElements` takes them. */
export type CanvasElementSkeletons = NonNullable<
  Parameters<typeof convertToExcalidrawElements>[0]
>;

export type ExtensionApp = {
  /** The notes (reactive). */
  notes: () => readonly AppNote[];
  /** The notes as of now, including writes not yet flushed (not reactive). */
  latestNotes: () => AppNote[];
  activeNote: () => AppNote | undefined;
  /** The open canvas's live scene. */
  activeScene: () => ActiveScene;
  /** The open canvas's theme and selected element ids (reactive where the canvas is). */
  canvasView: () => { theme: "light" | "dark"; selectedIds: Readonly<Record<string, boolean>> };
  /**
   * Adds elements to the open canvas, or to a new canvas titled `title` when
   * no canvas is open, and shows them. `elements` are laid out from (0, 0):
   * they are moved to `at`, or to the right of the canvas's content. Returns
   * the number of elements added.
   */
  insertCanvasElements: (options: {
    title: string;
    elements: CanvasElementSkeletons;
    files?: BinaryFiles;
    at?: { x: number; y: number };
  }) => number;
  /** Replace a note with `change(note)`; no-op for unknown ids. */
  updateNote: (id: string, change: (note: AppNote) => AppNote) => void;
  /** Remove a note from this device without asking, closing its tab. */
  removeNote: (id: string) => void;
  /** Replace the whole note list (bulk changes such as a sync) and save it. */
  commitNotes: (notes: AppNote[]) => void;
  /** Show a note changed outside the editor in its open canvas; `linksOnly` copies just customData. */
  reloadCanvas: (noteId: string, linksOnly?: boolean) => void;
  /** Open a note in the editor; `keep` keeps its tab instead of previewing it. */
  openNote: (id: string, elementId?: string, keep?: boolean) => void;
  /** Ask the user for a line of text (or, with an empty label, to confirm). */
  ask: (form: ExtensionForm) => void;
  showMessage: (text: string) => void;
  settingsOpen: () => boolean;
  openSettings: (section?: string) => void;
  closeSettings: () => void;
  /** True once the library has loaded. */
  ready: () => boolean;
  /** True while an operation holds the library lock (editing is paused). */
  libraryBusy: () => boolean;
  /**
   * Runs `task` with editing paused and every pending save written first.
   * Resolves to undefined without running it while another operation runs.
   */
  withLibraryLock: <T>(task: () => Promise<T>) => Promise<T | undefined>;
  /** Reads notes, spaces and tags from disk again, after the files changed underneath. */
  reloadLibrary: () => Promise<void>;
  /** Waits for pending note saves; false when the last one failed. */
  savesSettled: () => Promise<boolean>;
  /**
   * The whole app store, for built-in packages that contribute commands which
   * drive tabs, spaces or the canvas. Removed in phase 6 with services.
   */
  store: AppStore;
};

