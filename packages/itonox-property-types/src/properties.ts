import type { PropertyContribution } from "@itonox/core/properties";

/** The built-in properties (CONCEPT §4.3). Every one is stored on the note. */

/** Options of the Type select: the kinds the app ships; unknown kinds show their id. */
const kinds = [
  { id: "canvas", name: "Canvas" },
  { id: "markdown", name: "Markdown" },
  { id: "interactive", name: "Interactive" },
];

export const builtinProperties: readonly PropertyContribution[] = [
  {
    // The panel shows the title in the note frame, not as a row.
    property: { id: "title", key: "title", name: "Title", type: { id: "text" }, access: "hidden" },
    stored: true,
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
    // Where the note sits in a sidebar folder after being dragged there.
    property: { id: "order", key: "order", name: "Order", type: { id: "number" }, access: "hidden" },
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
    stored: true,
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
    stored: true,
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
    stored: true,
  },
  {
    property: {
      id: "conflict",
      key: "conflict",
      name: "Conflict",
      type: { id: "json" },
      access: "hidden",
    },
    stored: true,
  },
];
