import { parseTags, type Note } from "@itonox/notes";
import type { AppStore } from "@itonox/core/register";
import { isTagsDefinition } from "./edit";
import {
  convertValue,
  isChoice,
  propertyKey,
  validDefinition,
  validValue,
  withProperty,
} from "./model";
import type { PropertyDefinition, PropertyOption, PropertyType, ScalarType } from "./types";

type Actions = Pick<
  AppStore,
  "createProperty" | "saveProperty" | "deleteProperty" | "addPropertyOption" | "setProperty"
>;

export function propertyActions(host: {
  locked: () => boolean;
  notes: () => Note[];
  definitions: () => PropertyDefinition[];
  save: (definitions: PropertyDefinition[]) => void;
  commit: (notes: Note[]) => void;
  update: AppStore["update"];
  error: (message: string) => void;
}): Actions {
  function reject(message: string) {
    host.error(message);
    return false;
  }

  function createProperty(
    name: string,
    type: PropertyType,
    itemType?: ScalarType,
    preset?: PropertyDefinition,
  ) {
    if (host.locked()) return null;
    const existing = preset && host.definitions().find((item) => item.id === preset.id);
    if (existing) return existing;
    const def: PropertyDefinition = preset ?? {
      id: crypto.randomUUID(),
      key: propertyKey(name),
      name: name.trim(),
      type,
      hideWhenEmpty: true,
      showOnCard: true,
      ...(type === "array" && { itemType: itemType ?? "text" }),
      ...((type === "select" || type === "multi-select") && { options: [] }),
    };
    const defs = host.definitions();
    if (!validDefinition(def, defs)) {
      reject("Choose a unique property name without query operators.");
      return null;
    }
    host.save([...defs, def]);
    return def;
  }

  function saveProperty(input: PropertyDefinition) {
    if (host.locked()) return false;
    const defs = host.definitions();
    const before = defs.find((item) => item.id === input.id);
    if (!before) return false;
    const def = {
      ...input,
      key: before.key,
      name: input.name.trim(),
      builtIn: before.builtIn,
    };
    // Derived properties are runtime-only; a stored property never becomes one.
    delete def.source;
    if (before.builtIn) def.name = before.name;
    if (!isChoice(def)) delete def.options;
    if (def.type !== "array") delete def.itemType;
    if (def.options) def.options = def.options.map((o) => ({ ...o, name: o.name.trim() }));
    if (!validDefinition(def, defs))
      return reject("Check the property type and use unique names.");
    const next = defs.map((item) => (item === before ? def : item));
    const notes = host.notes();
    const changed = new Map<string, Note>();
    for (const note of notes) {
      const value = note.properties?.[def.id];
      if (value === undefined || def.builtIn) continue;
      const converted = convertValue(before, def, value);
      if (converted === null)
        return reject(
          `“${note.title}” has a value that would be lost. Edit that value first.`,
        );
      if (converted !== value)
        changed.set(note.id, withProperty(note, def.id, converted));
    }
    host.save(next);
    if (changed.size) host.commit(notes.map((note) => changed.get(note.id) ?? note));
    return true;
  }

  function addPropertyOption(id: string, name: string) {
    const def = host.definitions().find((item) => item.id === id);
    if (!def || !isChoice(def) || (def.builtIn && !isTagsDefinition(def))) return null;
    // Tags go through the same parsing as every other tag entry (`#Work` → `work`).
    const label = isTagsDefinition(def) ? parseTags(name)[0] : name.trim();
    if (!label) return null;
    const options = def.options ?? [];
    const existing = options.find((o) => o.name.toLowerCase() === label.toLowerCase());
    if (existing) return existing;
    // Tag values are names, so a tag option's ID is its name.
    const option: PropertyOption = {
      id: isTagsDefinition(def) ? label : crypto.randomUUID(),
      name: label,
    };
    return saveProperty({ ...def, options: [...options, option] }) ? option : null;
  }

  function deleteProperty(id: string) {
    const defs = host.definitions();
    const def = defs.find((item) => item.id === id);
    if (!def || def.builtIn || host.locked()) return;
    const next = defs.filter((item) => item !== def);
    const notes = host.notes();
    const items = notes.map((note) =>
      note.properties?.[id] === undefined
        ? note
        : withProperty(note, id, undefined),
    );
    host.save(next);
    if (items.some((item, i) => item !== notes[i])) host.commit(items);
  }

  const setProperty: Actions["setProperty"] = (noteId, id, value) => {
    if (host.locked()) return false;
    const def = host.definitions().find((item) => item.id === id);
    if (!def || !validValue(def, value)) return reject("Invalid property value.");
    if (!host.notes().some((note) => note.id === noteId)) return false;
    host.update(noteId, (note) => {
      if (JSON.stringify(note.properties?.[id]) === JSON.stringify(value)) return note;
      return { ...withProperty(note, id, value), updated: Date.now() };
    });
    return true;
  };
  return { createProperty, saveProperty, deleteProperty, addPropertyOption, setProperty };
}
