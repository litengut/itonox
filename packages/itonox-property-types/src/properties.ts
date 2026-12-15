import type { PropertyContribution } from "@itonox/core/properties";
import { dayKey } from "./scalars";

/**
 * The built-in properties (CONCEPT §4.3). Until the note model moves into
 * properties, the derived ones read today's note fields.
 */

const kinds = [
  { id: "canvas", name: "Canvas" },
  { id: "markdown", name: "Markdown" },
  { id: "interactive", name: "Interactive" },
];

const dayStart = (key: string) => {
  const [year = 0, month = 1, day = 1] = key.split("-").map(Number);
  return new Date(year, month - 1, day).getTime();
};

export const builtinProperties: readonly PropertyContribution[] = [
  {
    // The title is the note's own field for now; queries can name it, the panel does not list it.
    property: { id: "title", key: "title", name: "Title", type: { id: "text" }, access: "hidden" },
    read: (note) => note.title,
  },
  {
    property: {
      id: "tags",
      key: "tags",
      name: "Tags",
      type: { id: "multi-select", options: [], open: true },
      access: "editable",
      icon: "Tag",
      showOnCard: true,
      // A note always shows its tags row, so tags can be added in place.
      hideWhenEmpty: false,
    },
    stored: true,
  },
  {
    property: {
      id: "path",
      key: "path",
      name: "Path",
      type: { id: "text" },
      access: "editable",
      icon: "Folder",
      hideWhenEmpty: true,
    },
    stored: true,
  },
  {
    // A note used as a starting point for "New note from template".
    property: {
      id: "template",
      key: "template",
      name: "Template",
      type: { id: "checkbox" },
      access: "editable",
      icon: "Book",
      hideWhenEmpty: true,
    },
    stored: true,
  },
  {
    // Notes marked read-only open without editing (OneNote view-mode pages).
    property: {
      id: "read-only",
      key: "read-only",
      name: "Read-only",
      type: { id: "checkbox" },
      access: "editable",
      icon: "Flag",
      hideWhenEmpty: true,
    },
    stored: true,
  },
  {
    // The key stays "type": saved queries say `type:canvas`.
    property: {
      id: "kind",
      key: "type",
      name: "Type",
      type: { id: "select", options: kinds },
      access: "readonly",
      hideWhenEmpty: true,
    },
    read: (note) => note.kind,
  },
  {
    property: {
      id: "created",
      key: "created",
      name: "Created",
      type: { id: "datetime" },
      access: "readonly",
      icon: "Calendar",
      hideWhenEmpty: true,
    },
    read: (note) =>
      note.creationDate ? dayStart(note.creationDate) : dayStart(dayKey(note.updated)),
  },
  {
    property: {
      id: "modified",
      key: "modified",
      name: "Modified",
      type: { id: "datetime" },
      access: "readonly",
      icon: "Calendar",
      // Cards show tags and Modified by default; the rest can be turned on.
      showOnCard: true,
      hideWhenEmpty: true,
    },
    read: (note) => note.updated,
  },
  {
    property: {
      id: "conflict",
      key: "conflict",
      name: "Conflict",
      type: { id: "json" },
      access: "hidden",
    },
    read: (note) => (note.conflict ? { ...note.conflict } : undefined),
  },
];
