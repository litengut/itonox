import { noteDateKey } from "@itonox/notes";
import { registerDerivedProperty } from "@itonox/tags/properties/model";
import { lastActivityAt } from "@itonox/tags/properties/sorting";
import type { PropertyDefinition } from "@itonox/tags/properties/types";

/** Last time a note was opened on this device or modified, as a date. */
export const lastActivityProperty: PropertyDefinition = {
  id: "last-activity",
  key: "last-activity",
  name: "Last activity",
  type: "date",
  icon: "Calendar",
  builtIn: true,
  source: "computed",
  showOnCard: false,
  hideWhenEmpty: true,
};

/** Registers the `last-activity` property; returns a disposer. */
export function registerActivityProperty(): () => void {
  return registerDerivedProperty(lastActivityProperty, (note) =>
    noteDateKey(lastActivityAt(note)),
  );
}
