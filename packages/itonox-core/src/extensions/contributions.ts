import type { Accessor, Component } from "solid-js";
import type { IconNode } from "@itonox/ui/Icon";
// Transitional: the app's note type until the core note model replaces it (phase 2).
import type { AppNote as Note } from "./app";
import { points } from "./points";

/**
 * Takes over deleting a note, e.g. to offer deleting it at its source too.
 * Returns true when it handled the note; otherwise the app asks as usual.
 */
export type NoteDeleter = (note: Note) => boolean;

/** A button a source adds to the conflict banner. */
export type ConflictAction = {
  label: string;
  primary?: boolean;
  run: () => void | Promise<void>;
};

/** Extra banner actions for conflict copies made by `source`; `other` is the counterpart note. */
export type ConflictActionsEntry = {
  source: string;
  actions: (note: Note, other: Note | undefined) => ConflictAction[];
};

/**
 * Imports files of a type the app doesn't read itself. `at` is the drop point
 * in scene coordinates. Errors are shown to the user.
 */
export type FileImporter = {
  id: string;
  /** File name extensions, with the dot (".pdf"), for the file picker. */
  extensions: readonly string[];
  /** MIME types it reads, besides the extensions. */
  mimeTypes?: readonly string[];
  import: (file: File, at?: { x: number; y: number }) => Promise<void>;
};

/** Somewhere a note can be exported to. */
export type ExportTarget = { id: string; label: string; run: () => void };

/** An app-level dialog; `open` blocks the app's keyboard shortcuts while true. */
export type DialogEntry = { component: Component; open?: Accessor<boolean> };

export type SyncStatus = {
  label: string;
  /** Tooltip for the footer. */
  title: string;
  icon: IconNode;
  busy: boolean;
  /** A dot instead of the icon: unsynced changes, or a failed sync. */
  dot?: "warning" | "danger";
};

/** A sync backend shown in the sidebar's sync footer. */
export type SyncProvider = {
  id: string;
  label: string;
  /**
   * How strongly this provider speaks for the open note (or the library when
   * no note is open). The footer reports the highest; 0 means not at all.
   */
  relevance: (note: Note | undefined) => number;
  status: Accessor<SyncStatus>;
  sync: () => Promise<void> | void;
  /** Rows in the sync popover; `active` is true for the provider the footer reports. */
  Actions?: Component<{ active: boolean; close: () => void }>;
  /** Popover body (history, log) when this provider is the one reported. */
  Details?: Component<{ close: () => void }>;
};

export type SettingsSectionSpec = {
  id: string;
  label: string;
  /** Short line under the label in the Library's settings list. */
  hint: string;
  /** Longer line under the title at the top of the settings page. */
  description: string;
  icon: IconNode;
  /** Sort position in the settings sidebar; lower first. */
  order: number;
  /** The section body. `setBusy(true)` keeps Escape from closing Settings. */
  component: Component<{ setBusy: (busy: boolean) => void }>;
};

/** The part of a section the settings list shows. */
export type SettingsSectionInfo = Omit<SettingsSectionSpec, "component">;

/**
 * The provider the sync footer reports for the open note (or the library):
 * the most relevant one, the first registered on a tie.
 */
export function pickSyncProvider(
  providers: readonly SyncProvider[],
  note: Note | undefined,
): SyncProvider | undefined {
  let best: SyncProvider | undefined;
  let bestScore = -Infinity;
  for (const provider of providers) {
    const score = provider.relevance(note);
    if (score > bestScore) {
      best = provider;
      bestScore = score;
    }
  }
  return best;
}

/** The registered importer for `file`, by MIME type or name extension. */
export function fileImporterFor(
  file: File,
  importers: readonly FileImporter[] = points.importers.items(),
) {
  const name = file.name.toLowerCase();
  return importers.find(
    (importer) =>
      (!!file.type && importer.mimeTypes?.includes(file.type)) ||
      importer.extensions.some((extension) => name.endsWith(extension.toLowerCase())),
  );
}

/** True while an extension's dialog is open (blocks the app's shortcuts). */
export function extensionDialogOpen() {
  return points.dialogs.items().some((entry) => entry.open?.() ?? false);
}
