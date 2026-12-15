import { Eraser, Filter, PenLine, Tags, type IconNode } from "lucide";
import { parseTags, type Note } from "@itonox/notes";
import type { CommandSpec } from "@itonox/core/commands";
import {
  asList,
  findOptionByName,
  isEditable,
  isEmptyValue,
  isSelectType,
  isTagsDefinition,
  parseScalar,
  propertyFilterTerm,
  scalarTypeOf,
} from "@itonox/properties/edit";
import { optionFilter } from "@itonox/properties/optionUsage";
import { propertyText, readProperty } from "@itonox/properties/model";
import type { PropertyDefinition, PropertyValue, Scalar } from "@itonox/properties/types";
import { tagIcons } from "@itonox/properties/sidebarModel";
import type { AppStore } from "./types";

const icon = (def: PropertyDefinition, fallback: IconNode): IconNode =>
  (def.icon && tagIcons[def.icon]) || fallback;

const isList = (def: PropertyDefinition) => def.type === "array" || def.type === "multi-select";

/** The text the edit form starts with; JSON when an item has a comma. */
function inputText(def: PropertyDefinition, value: PropertyValue | undefined) {
  const parts = asList(value).map((item) => propertyText(def, item));
  return isList(def) && !isTagsDefinition(def) && parts.some((part) => /,|^\[/.test(part))
    ? JSON.stringify(parts)
    : parts.join(", ");
}

/** The items typed into the form: comma separated, or a JSON list of strings. */
function inputParts(def: PropertyDefinition, text: string): string[] {
  if (!isList(def)) return [text];
  if (!text.trimStart().startsWith("[")) return text.split(",");
  let list: unknown;
  try {
    list = JSON.parse(text);
  } catch {
    throw new Error("Enter items separated by commas, or a valid JSON list.");
  }
  if (!Array.isArray(list) || !list.every((item) => typeof item === "string"))
    throw new Error("Enter a list of strings.");
  return list;
}

function parseInput(app: AppStore, def: PropertyDefinition, text: string): PropertyValue | undefined {
  if (isTagsDefinition(def)) return text.trim() ? parseTags(text) : undefined;
  const parts = inputParts(def, text).map((item) => item.trim()).filter(Boolean);
  const values: Scalar[] = [];
  if (isSelectType(def.type)) {
    for (const name of parts) {
      // Existing choices are reused by name; new names are added to the property.
      const option = findOptionByName(def, name) ?? app.addPropertyOption(def.id, name);
      if (!option) throw new Error(`Could not add “${name}” to ${def.name}.`);
      if (!values.includes(option.id)) values.push(option.id);
    }
  } else {
    for (const part of parts) {
      const parsed = parseScalar(scalarTypeOf(def), part);
      if (!parsed.ok) throw new Error(parsed.error);
      if (parsed.value !== undefined) values.push(parsed.value);
    }
  }
  return isList(def) ? (values.length ? values : undefined) : values[0];
}

function detail(def: PropertyDefinition) {
  const clear = "Leave empty to clear.";
  switch (def.type) {
    case "select":
      return `One choice; a new name adds it to ${def.name}. ${clear}`;
    case "multi-select":
      return isTagsDefinition(def)
        ? "Separate tags with commas. Removing a tag here only removes it from this note."
        : `Separate choices with commas; new names are added to ${def.name}. ${clear}`;
    case "array":
      return `Separate ${scalarTypeOf(def)} items with commas. ${clear}`;
    case "number":
      return `A number. ${clear}`;
    case "date":
      return `A date as YYYY-MM-DD. ${clear}`;
    case "url":
      return `An http or https link. ${clear}`;
    default:
      return clear;
  }
}

/** Opens the typed edit form for one writable property of a note. */
function editPropertyForm(app: AppStore, note: Note, def: PropertyDefinition) {
  const tags = isTagsDefinition(def);
  app.ask({
    title: tags ? "Edit tags" : `Edit ${def.name}`,
    label: def.name,
    detail: detail(def),
    confirmLabel: tags ? "Save tags" : "Save",
    value: inputText(def, readProperty(note, def)),
    confirm: (text) => {
      if (!app.setProperty(note.id, def.id, parseInput(app, def, text)))
        throw new Error(`Could not save ${def.name}.`);
    },
  });
}

/** Edits a property; checkboxes have two states, so a pick toggles them. */
function editProperty(app: AppStore, note: Note, def: PropertyDefinition) {
  if (def.type === "checkbox") app.setProperty(note.id, def.id, readProperty(note, def) !== true);
  else editPropertyForm(app, note, def);
}

/** The All notes filters for a property: any value, each choice, or checked state. */
function filterChoices(def: PropertyDefinition): [label: string, query: string][] {
  if (def.type === "checkbox")
    return [
      ["Checked", propertyFilterTerm(def.key, "true")],
      ["Unchecked", propertyFilterTerm(def.key, "false")],
    ];
  return [
    ["Any value", `has:${def.key}`],
    ...(def.options ?? []).map((option): [string, string] => [option.name, optionFilter(def, option)]),
  ];
}

/**
 * Property commands: edit or clear a property on the current note, and show
 * the notes with a given value. Each is one palette entry whose properties or
 * values are choices, so the list stays short. Built from the catalog and the
 * current note only: opening the palette never scans every note.
 */
export function propertyCommands(app: AppStore): CommandSpec[] {
  const note = () => app.activeNote();
  // Automatic and derived properties are read-only: never edited or cleared.
  const writable = () => (note() ? app.propertyDefinitions().filter(isEditable) : []);
  const shown = (current: Note, def: PropertyDefinition) => {
    const value = readProperty(current, def);
    return isEmptyValue(value) ? "" : propertyText(def, value!);
  };
  const withDef = (args: unknown, use: (note: Note, def: PropertyDefinition) => void) => {
    const current = note();
    const def = app.propertyDefinitions().find((item) => item.id === (args as { id: string }).id);
    if (current && def) use(current, def);
  };

  return [
    // The long-standing tags command keeps its label and works before load.
    {
      id: "properties.editTags",
      category: "Current note",
      title: "Edit note tags",
      icon: Tags,
      when: "activeNoteKind",
      run: () => {
        const current = note();
        const def = writable().find(isTagsDefinition);
        if (current && def) editPropertyForm(app, current, def);
      },
    },
    // The rest may add options or filter the library, so wait until it loads.
    {
      id: "properties.edit",
      category: "Current note",
      title: "Edit note property",
      icon: PenLine,
      when: "activeNoteKind && libraryReady",
      choices: () => {
        const current = note();
        if (!current) return [];
        return writable()
          .filter((def) => !isTagsDefinition(def))
          .map((def) => ({
            title: shown(current, def) ? `${def.name}: ${shown(current, def)}` : def.name,
            args: { id: def.id },
            icon: icon(def, PenLine),
          }));
      },
      run: (args) => withDef(args, (current, def) => editProperty(app, current, def)),
    },
    {
      id: "properties.clear",
      category: "Current note",
      title: "Clear note property",
      icon: Eraser,
      when: "activeNoteKind && libraryReady",
      choices: () => {
        const current = note();
        if (!current) return [];
        return writable()
          .filter((def) => shown(current, def))
          .map((def) => ({
            title: `${def.name}: ${shown(current, def)}`,
            args: { id: def.id },
            icon: icon(def, Eraser),
          }));
      },
      run: (args) =>
        withDef(args, (current, def) => app.setProperty(current.id, def.id, undefined)),
    },
    {
      id: "properties.showNotes",
      category: "Workspace",
      title: "Show notes with property",
      icon: Filter,
      when: "libraryReady",
      choices: () =>
        app.propertyDefinitions().flatMap((def) =>
          filterChoices(def).map(([label, query]) => ({
            title: `${def.name}: ${label}`,
            args: { query },
            icon: icon(def, Filter),
          })),
        ),
      run: (args) => {
        app.open(null);
        app.setFilter((args as { query: string }).query);
      },
    },
  ];
}
