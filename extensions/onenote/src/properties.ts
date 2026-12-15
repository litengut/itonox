import { isConflictCopy, isKind, noteDateKey, type Note } from "@itonox/core/notes";
import { prop, type PropertyContribution, type PropertyValue } from "@itonox/core/properties";
import type { OneNoteLink } from "./link";
import { unsyncedChangeCount } from "./sync";

import { oneNotePath } from "./links";

type ManagedProperty = {
  def: Extract<PropertyContribution, { read: unknown }>["property"];
  read: (link: OneNoteLink, note: Note) => PropertyValue | undefined;
};

const text = (value: string | undefined) => value?.trim() || undefined;

export const oneNoteProperties: ManagedProperty[] = [
  {
    def: { id: "onenote:path", key: "onenote-path", name: "OneNote path", type: { id: "text" }, icon: "Folder" },
    read: (link) => oneNotePath(link).join("/"),
  },
  {
    def: { id: "onenote:source", key: "onenote-source", name: "OneNote source", type: { id: "text" } },
    read: () => "OneNote",
  },
  {
    def: { id: "onenote:notebook", key: "onenote-notebook", name: "OneNote notebook", type: { id: "text" }, icon: "Book" },
    read: (link) => text(link.notebookName),
  },
  {
    def: {
      id: "onenote:section-group",
      key: "onenote-section-group",
      name: "OneNote section group",
      type: { id: "text" },
      icon: "Folder",
    },
    // Nested groups read outermost first, like the tree shows them.
    read: (link) => text((link.groupPath ?? []).map((name) => name.trim()).filter(Boolean).join(" / ")),
  },
  {
    def: { id: "onenote:section", key: "onenote-section", name: "OneNote section", type: { id: "text" }, icon: "Folder" },
    read: (link) => text(link.sectionName),
  },
  {
    def: {
      id: "onenote:sync-status",
      key: "onenote-sync-status",
      name: "OneNote sync status",
      type: { id: "text" },
    },
    // Same rule as the sync footer: unsynced means sync has something to upload.
    read: (link, note) =>
      isConflictCopy(note)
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
      type: { id: "date" },
      icon: "Calendar",
    },
    read: (link) => (link.lastSyncedAt === undefined ? undefined : noteDateKey(link.lastSyncedAt)),
  },
];

/** Synced pages only: interactive notes never sync. */
const syncedLink = (note: Note) =>
  !isKind(note, "interactive") ? prop(note, "onenote:link") : undefined;

/** The OneNote properties as derived contributions (they read the page's link). */
export const oneNoteContributions: readonly PropertyContribution[] = oneNoteProperties.map(
  ({ def, read }) => ({
    property: { ...def, hideWhenEmpty: true },
    read: (note) => {
      const link = syncedLink(note);
      return link ? read(link, note) : undefined;
    },
  }),
);
