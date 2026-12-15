import { defineExtension, points } from "@itonox/core/extensions";
import type { PropertyContribution } from "@itonox/core/properties";
import { lastOpenedSignal } from "./timeTags";

/** When a note was last opened on this device. */
export const openedProperty: PropertyContribution = {
  property: {
    id: "opened",
    key: "opened",
    name: "Last opened",
    type: { id: "datetime" },
    icon: "Calendar",
    hideWhenEmpty: true,
  },
  read: (note) => lastOpenedSignal()[note.id],
};

/**
 * The query language and saved-query folders. Other packages contribute to
 * `queryPoints` (custom queries, default folders, tree decorators, words, operators); the
 * words for the built-in property types live in the matcher for now. It also
 * owns the last-opened map, so it contributes the `opened` property.
 */
export const queryExtension = defineExtension({
  id: "query",
  name: "Queries",
  locked: true,
  activate(ext) {
    ext.contribute(points.properties, openedProperty);
  },
});
