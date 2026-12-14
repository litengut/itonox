import { Eraser, Filter, PenLine, Tags, type IconNode } from "lucide";
import type { Note } from "@itonox/notes";
import { parseTags } from "@itonox/notes";
import {
  asList,
  isEmptyValue,
  isEditable,
  isSelectType,
  isTagsDefinition,
  parseScalar,
  scalarTypeOf,
} from "@itonox/tags/properties/edit";
import { optionFilter } from "@itonox/tags/properties/optionUsage";
import { propertyText, readProperty } from "@itonox/tags/properties/model";
import type {
  PropertyDefinition,
  PropertyValue,
  Scalar,
} from "@itonox/tags/properties/types";
import { tagIcons } from "@itonox/tags/sidebarModel";
import type { AppStore, LayoutCommand } from "./types";

const icon = (def: PropertyDefinition, fallback: IconNode): IconNode =>
  (def.icon && tagIcons[def.icon]) || fallback;

function inputText(def: PropertyDefinition, value: PropertyValue | undefined) {
  if (value === undefined) return "";
  const parts = asList(value).map(item => propertyText(def, item));
  // A comma inside an existing choice or list item must survive a round trip.
  return Array.isArray(value) && !isTagsDefinition(def) && parts.some(part => /,|^\[/.test(part))
    ? JSON.stringify(parts)
    : parts.join(", ");
}

function parseInput(app: AppStore, def: PropertyDefinition, text: string): PropertyValue | undefined {
  if (!text.trim()) return undefined;
  if (isTagsDefinition(def)) return parseTags(text);
  const many = def.type === "array" || def.type === "multi-select";
  let parts = many ? text.split(",") : [text];
  if (many && text.trimStart().startsWith("[")) {
    const list = JSON.parse(text);
    if (!Array.isArray(list) || !list.every(item => typeof item === "string"))
      throw new Error("Enter a list of strings.");
    parts = list;
  }
  const values: Scalar[] = [];
  for (const part of parts.map(item => item.trim()).filter(Boolean)) {
    if (isSelectType(def.type)) {
      // The store reuses existing choices by name.
      const option = app.addPropertyOption(def.id, part);
      if (!option) throw new Error(`Could not add “${part}” to ${def.name}.`);
      if (!values.includes(option.id)) values.push(option.id);
    } else {
      const parsed = parseScalar(scalarTypeOf(def), part);
      if (!parsed.ok) throw new Error(parsed.error);
      if (parsed.value !== undefined) values.push(parsed.value);
    }
  }
  return many && values.length ? values : values[0];
}

function detail(def: PropertyDefinition) {
  if (isTagsDefinition(def))
    return "Separate tags with commas. Removing a tag here only removes it from this note.";
  const clear = "Leave empty to clear.";
  switch (def.type) {
    case "select":
      return `One choice; a new name adds it to ${def.name}. ${clear}`;
    case "multi-select":
      return `Separate choices with commas; new names are added to ${def.name}. ${clear}`;
    case "array":
      return `Separate ${scalarTypeOf(def)} items with commas. ${clear}`;
    case "number":
      return `A number. ${clear}`;
    case "date":
      return `A date as YYYY-MM-DD. ${clear}`;
    case "url":
      return `An http or https link. ${clear}`;
    case "checkbox":
      return "true or false.";
    default:
      return clear;
  }
}

/** Opens the typed edit form for one property of a note. */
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

function showFilter(app: AppStore, query: string) {
  app.open(null);
  app.setFilter(query);
}


/**
 * Property commands: edit or clear a property on the current note, and show
 * the notes with a given value. Each is one palette entry whose properties
 * or values are picker options, so the command list stays short.
 */
export function buildPropertyCommands(app: AppStore, note: Note | undefined): LayoutCommand[] {
  const defs = app.propertyDefinitions();
  const commands: LayoutCommand[] = [];

  if (note) {
    const writable = defs.filter(isEditable);
    const tagsDef = writable.find(isTagsDefinition);
    // The long-standing tags command keeps its label and form.
    if (tagsDef)
      commands.push({
        group: "Current note",
        label: "Edit note tags",
        icon: Tags,
        run: () => editPropertyForm(app, note, tagsDef),
      });
  }
  // The rest reads and writes the whole library, so waits until it loads.
  if (!app.ready()) return commands;

  if (note) {
    const writable = defs.filter(isEditable);

    const editable = writable.filter((def) => !isTagsDefinition(def));
    if (editable.length)
      commands.push({
        group: "Current note",
        label: "Edit note property",
        icon: PenLine,
        run: () => {},
        options: editable.map((def) => {
          const value = readProperty(note, def);
          const shown = isEmptyValue(value) ? "" : propertyText(def, value!);
          return {
            group: "Current note" as const,
            label: shown ? `${def.name}: ${shown}` : def.name,
            icon: icon(def, PenLine),
            run: () => {
              // Checkboxes have only two states, so a pick toggles them.
              if (def.type === "checkbox") app.setProperty(note.id, def.id, value !== true);
              else editPropertyForm(app, note, def);
            },
          };
        }),
      });

    const filled = writable.filter((def) => !isEmptyValue(readProperty(note, def)));
    if (filled.length)
      commands.push({
        group: "Current note",
        label: "Clear note property",
        icon: Eraser,
        run: () => {},
        options: filled.map((def) => ({
          group: "Current note" as const,
          label: `${def.name}: ${propertyText(def, readProperty(note, def)!)}`,
          icon: icon(def, Eraser),
          run: () => app.setProperty(note.id, def.id, undefined),
        })),
      });
  }

  // Build from the catalog. Opening the palette must not scan every note
  // or compute every AI fingerprint and OneNote diff.
  const choices: LayoutCommand[] = [];
  for (const def of defs) {
    const add = (label: string, filter: string) => choices.push({
      group: "Workspace", label: def.name + ": " + label, icon: icon(def, Filter),
      run: () => showFilter(app, filter),
    });
    if (def.type === "checkbox") {
      add("Checked", def.key + ":true");
      add("Unchecked", def.key + ":false");
      continue;
    }
    add("Any value", "has:" + def.key);
    for (const option of def.options ?? [])
      add(option.name, optionFilter(def, option));
  }
  if (choices.length)
    commands.push({
      group: "Workspace",
      label: "Show notes with property",
      icon: Filter,
      run: () => {},
      options: choices,
    });

  return commands;
}
