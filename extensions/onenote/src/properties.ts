import { noteDateKey, type Note } from "@itonox/notes";
import { registerDerivedProperty } from "@itonox/tags/properties/model";
import type { PropertyDefinition, PropertyValue } from "@itonox/tags/properties/types";
import { unsyncedChangeCount } from "./sync";

/**
 * Read-only properties for a synced page's place in OneNote, read from its
 * `oneNote` link on demand. Nothing is stored: the link sync writes is the
 * only source, and the location tags stay as they are.
 */
type ManagedProperty = {
  def: Omit<PropertyDefinition, "builtIn" | "source" | "showOnCard">;
  read: (link: NonNullable<Note["oneNote"]>, note: Note) => PropertyValue | undefined;
};

const text = (value: string | undefined) => value?.trim() || undefined;

export const oneNoteProperties: ManagedProperty[] = [
  {
    def: { id: "onenote:source", key: "onenote-source", name: "OneNote source", type: "text" },
    read: () => "OneNote",
  },
  {
    def: { id: "onenote:notebook", key: "onenote-notebook", name: "OneNote notebook", type: "text", icon: "Book" },
    read: (link) => text(link.notebookName),
  },
  {
    def: {
      id: "onenote:section-group",
      key: "onenote-section-group",
      name: "OneNote section group",
      type: "text",
      icon: "Folder",
    },
    // Nested groups read outermost first, like the tree shows them.
    read: (link) => text((link.groupPath ?? []).map((name) => name.trim()).filter(Boolean).join(" / ")),
  },
  {
    def: { id: "onenote:section", key: "onenote-section", name: "OneNote section", type: "text", icon: "Folder" },
    read: (link) => text(link.sectionName),
  },
  {
    def: {
      id: "onenote:sync-status",
      key: "onenote-sync-status",
      name: "OneNote sync status",
      type: "text",
    },
    // Same rule as the sync footer: unsynced means sync has something to upload.
    read: (link, note) =>
      link.conflictOf
        ? "Conflict copy"
        : unsyncedChangeCount(note) > 0
          ? "Unsynced changes"
          : link.lastSyncedAt === undefined
            ? undefined
            : "Synced",
  },
  {
    def: {
      id: "onenote:last-synced",
      key: "onenote-last-synced",
      name: "OneNote last synced",
      type: "date",
      icon: "Calendar",
    },
    read: (link) => (link.lastSyncedAt === undefined ? undefined : noteDateKey(link.lastSyncedAt)),
  },
];

/** Synced pages only: interactive notes never sync, like the OneNote tag group. */
const syncedLink = (note: Note) =>
  note.oneNote && note.kind !== "interactive" ? note.oneNote : undefined;

/** Registers every OneNote property; returns one disposer for all of them. */
export function registerOneNoteProperties(): () => void {
  const disposers = oneNoteProperties.map(({ def, read }) =>
    registerDerivedProperty(
      { ...def, builtIn: true, source: "managed", showOnCard: false, hideWhenEmpty: true },
      (note) => {
        const link = syncedLink(note);
        return link ? read(link, note) : undefined;
      },
    ),
  );
  return () => disposers.forEach((dispose) => dispose());
}
