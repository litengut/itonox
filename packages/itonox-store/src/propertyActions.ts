import { prop, withProp, type PropertyCatalog } from "@itonox/core/properties";
import { parseTags } from "@itonox/query/tags";
import type { Note } from "@itonox/core/notes";
import { readableError } from "@itonox/ui/errors";
import type { AppStore } from "./types";

type Actions = Pick<
  AppStore,
  "createProperty" | "saveProperty" | "deleteProperty" | "addPropertyOption" | "setProperty"
>;

/**
 * The property edits the UI and the agent make, on top of the catalog. The
 * catalog throws readable Errors; here they become a message and a refusal.
 * `setProperty` is the user/agent write path: it refuses readonly and hidden
 * properties, which only their owners write (through `withProp` in `update`).
 */
export function propertyActions(host: {
  catalog: PropertyCatalog;
  locked: () => boolean;
  notes: () => readonly Note[];
  update: AppStore["update"];
  error: (message: string) => void;
}): Actions {
  const { catalog } = host;

  function attempt<T>(action: () => T): T | undefined {
    try {
      return action();
    } catch (error) {
      host.error(readableError(error));
      return undefined;
    }
  }

  const createProperty: Actions["createProperty"] = (name, type, preset) =>
    attempt(() => catalog.define({ name, type, ...preset })) ?? null;

  const saveProperty: Actions["saveProperty"] = (property) =>
    attempt(() => (catalog.redefine(property), true)) ?? false;

  const addPropertyOption: Actions["addPropertyOption"] = (id, name) => {
    const entry = catalog.get(id);
    // Tags go through the same parsing as every other tag entry (`#Work` → `work`).
    const label = entry?.property.id === "tags" ? parseTags(name)[0] : name.trim();
    if (!label) return null;
    return attempt(() => catalog.addOption(id, label)) ?? null;
  };

  const deleteProperty: Actions["deleteProperty"] = (id) => {
    attempt(() => catalog.remove(id));
  };

  const setProperty: Actions["setProperty"] = (noteId, id, value) => {
    if (host.locked()) return false;
    const entry = catalog.get(id);
    const parsed =
      value === undefined || !entry ? undefined : catalog.parse(entry.property.type, value);
    if (!entry || entry.property.access !== "editable" || entry.read || (value !== undefined && parsed === undefined)) {
      host.error("Invalid property value.");
      return false;
    }
    if (!host.notes().some((note) => note.id === noteId)) return false;
    host.update(noteId, (note) => {
      if (JSON.stringify(prop(note, id)) === JSON.stringify(parsed)) return note;
      return { ...withProp(note, id, parsed), updated: Date.now() };
    });
    return true;
  };

  return { createProperty, saveProperty, deleteProperty, addPropertyOption, setProperty };
}
