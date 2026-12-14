import { Eraser, Filter, PenLine, Tags, type IconNode } from "lucide";
import { parseTags, type Note } from "@itonox/notes";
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
} from "@itonox/tags/properties/edit";
import { optionFilter } from "@itonox/tags/properties/optionUsage";
import { propertyText, readProperty } from "@itonox/tags/properties/model";
import type { PropertyDefinition, PropertyValue, Scalar } from "@itonox/tags/properties/types";
import { tagIcons } from "@itonox/tags/sidebarModel";
import type { AppStore, LayoutCommand } from "./types";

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
 * values are picker options, so the list stays short. Built from the catalog
 * and the current note only: opening the palette never scans every note.
 */
export function buildPropertyCommands(app: AppStore, note: Note | undefined): LayoutCommand[] {
  const defs = app.propertyDefinitions();
  // Automatic and derived properties are read-only: never edited or cleared.
  const writable = note ? defs.filter(isEditable) : [];
  const commands: LayoutCommand[] = [];

  // The long-standing tags command keeps its label and works before load.
  const tagsDef = writable.find(isTagsDefinition);
  if (note && tagsDef)
    commands.push({
      group: "Current note",
      label: "Edit note tags",
      icon: Tags,
      run: () => editPropertyForm(app, note, tagsDef),
    });

  // The rest may add options or filter the library, so waits until it loads.
  if (!app.ready()) return commands;

  if (note) {
    const values = new Map(writable.map((def) => [def, readProperty(note, def)]));
    const shown = (def: PropertyDefinition) => {
      const value = values.get(def);
      return isEmptyValue(value) ? "" : propertyText(def, value!);
    };
    const editable = writable.filter((def) => def !== tagsDef);
    if (editable.length)
      commands.push({
        group: "Current note",
        label: "Edit note property",
        icon: PenLine,
        run: () => {},
        options: editable.map((def) => ({
          group: "Current note" as const,
          label: shown(def) ? `${def.name}: ${shown(def)}` : def.name,
          icon: icon(def, PenLine),
          run: () => editProperty(app, note, def),
        })),
      });

    const filled = writable.filter((def) => shown(def));
    if (filled.length)
      commands.push({
        group: "Current note",
        label: "Clear note property",
        icon: Eraser,
        run: () => {},
        options: filled.map((def) => ({
          group: "Current note" as const,
          label: `${def.name}: ${shown(def)}`,
          icon: icon(def, Eraser),
          run: () => app.setProperty(note.id, def.id, undefined),
        })),
      });
  }

  const filters = defs.flatMap((def) =>
    filterChoices(def).map(([label, query]) => ({
      group: "Workspace" as const,
      label: `${def.name}: ${label}`,
      icon: icon(def, Filter),
      run: () => {
        app.open(null);
        app.setFilter(query);
      },
    })),
  );
  if (filters.length)
    commands.push({
      group: "Workspace",
      label: "Show notes with property",
      icon: Filter,
      run: () => {},
      options: filters,
    });

  return commands;
}
