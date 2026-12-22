import { Eraser, Filter, PenLine, Tags, type IconNode } from "lucide";
import { parseTags } from "@nox/query/tags";
import type { Note } from "@nox/core/notes";
import { stringArg, type CommandSpec } from "@nox/core/commands";
import { optionsOf } from "@nox/core/properties";
import type { Property, PropertyValue, Scalar } from "@nox/core/properties";
import { optionFilter, propertyFilterTerm } from "@nox/properties/optionUsage";
import { findOptionByName } from "@nox/property-types/choice";
import { findTagIcon, tagIcons } from "@nox/property-types/look";
import { asList, isEmptyValue, parseInput, type ScalarKind } from "@nox/property-types/scalars";
import type { CoreServices } from "@nox/core/extensions";

/** What the property commands use of the services. */
type Services = Pick<CoreServices, "properties" | "propertyActions" | "ui" | "spaces" | "overview">;

const icon = (property: Property, fallback: IconNode): IconNode => {
  const name = findTagIcon(property.icon);
  return name ? tagIcons[name] : fallback;
};

const isList = (property: Property) =>
  property.type.id === "list" || property.type.id === "set" || property.type.id === "multi-select";
const isChoice = (property: Property) =>
  property.type.id === "select" || property.type.id === "multi-select";
const isTags = (property: Property) => property.id === "tags";
const isEditable = (property: Property) => property.access === "editable";

const isScalarKind = (id: string): id is ScalarKind =>
  id === "text" || id === "number" || id === "date" || id === "checkbox" || id === "url";

/** The scalar kind of a property's items, when the form can parse them directly. */
function scalarKind(property: Property): ScalarKind | undefined {
  const { type } = property;
  const id = (type.id === "list" || type.id === "set") && "item" in type && typeof type.item === "string" ? type.item : type.id;
  return isScalarKind(id) ? id : undefined;
}

const itemTexts = (services: Services, property: Property, value: PropertyValue | undefined) =>
  value === undefined
    ? []
    : isList(property)
      ? asList(value).map(String)
      : [services.properties.toText(property.type, value)];

/** The text the edit form starts with; JSON when an item has a comma. */
function inputText(services: Services, property: Property, value: PropertyValue | undefined) {
  const parts = isChoice(property)
    ? asList(value).map((item) => optionsOf(property.type).find((o) => o.id === item)?.name ?? String(item))
    : itemTexts(services, property, value);
  return isList(property) && !isTags(property) && parts.some((part) => /,|^\[/.test(part))
    ? JSON.stringify(parts)
    : parts.join(", ");
}

/** The items typed into the form: comma separated, or a JSON list of strings. */
function inputParts(property: Property, text: string): string[] {
  if (!isList(property)) return [text];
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

function parseText(services: Services, property: Property, text: string): PropertyValue | undefined {
  if (isTags(property)) return text.trim() ? parseTags(text) : undefined;
  const parts = inputParts(property, text).map((item) => item.trim()).filter(Boolean);
  const values: Scalar[] = [];
  if (isChoice(property)) {
    const options = { options: optionsOf(property.type) };
    for (const name of parts) {
      // Existing choices are reused by name; new names are added to the property.
      const option = findOptionByName(options, name) ?? services.propertyActions.addPropertyOption(property.id, name);
      if (!option) throw new Error(`Could not add “${name}” to ${property.name}.`);
      if (!values.includes(option.id)) values.push(option.id);
    }
  } else {
    const kind = scalarKind(property);
    for (const part of parts) {
      if (kind) {
        const parsed = parseInput(kind, part);
        if (!parsed.ok) throw new Error(parsed.error);
        if (parsed.value !== undefined) values.push(parsed.value);
      } else values.push(part);
    }
  }
  return isList(property) ? (values.length ? values : undefined) : values[0];
}

function detail(property: Property) {
  const clear = "Leave empty to clear.";
  switch (property.type.id) {
    case "select":
      return `One choice; a new name adds it to ${property.name}. ${clear}`;
    case "multi-select":
      return isTags(property)
        ? "Separate tags with commas. Removing a tag here only removes it from this note."
        : `Separate choices with commas; new names are added to ${property.name}. ${clear}`;
    case "list":
      return `Separate items with commas. ${clear}`;
    case "set":
      return `Separate items with commas; each is kept once. ${clear}`;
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
function editPropertyForm(services: Services, note: Note, property: Property) {
  const tags = isTags(property);
  services.ui.ask({
    title: tags ? "Edit tags" : `Edit ${property.name}`,
    label: property.name,
    detail: detail(property),
    confirmLabel: tags ? "Save tags" : "Save",
    value: inputText(services, property, services.properties.read(note, property.id)),
    confirm: (text) => {
      if (!services.propertyActions.setProperty(note.id, property.id, parseText(services, property, text)))
        throw new Error(`Could not save ${property.name}.`);
    },
  });
}

/** Edits a property; checkboxes have two states, so a pick toggles them. */
function editProperty(services: Services, note: Note, property: Property) {
  if (property.type.id === "checkbox")
    services.propertyActions.setProperty(
      note.id,
      property.id,
      services.properties.read(note, property.id) !== true,
    );
  else editPropertyForm(services, note, property);
}

/** The All notes filters for a property: any value, each choice, or checked state. */
function filterChoices(property: Property): [label: string, query: string][] {
  if (property.type.id === "checkbox")
    return [
      ["Checked", propertyFilterTerm(property.key, "true")],
      ["Unchecked", propertyFilterTerm(property.key, "false")],
    ];
  return [
    ["Any value", `has:${property.key}`],
    ...optionsOf(property.type).map((option): [string, string] => [
      option.name,
      optionFilter(property, option),
    ]),
  ];
}

/**
 * Property commands: edit or clear a property on the current note, and show
 * the notes with a given value. Each is one palette entry whose properties or
 * values are choices, so the list stays short. Built from the catalog and the
 * current note only: opening the palette never scans every note.
 */
export function propertyCommands(services: Services): CommandSpec[] {
  const note = () => services.spaces.activeNote();
  // Automatic and derived properties are read-only: never edited or cleared.
  const writable = () => (note() ? services.properties.visible().map((entry) => entry.property).filter(isEditable) : []);
  const shown = (current: Note, def: Property) => {
    const value = services.properties.read(current, def.id);
    return value === undefined || isEmptyValue(value) ? "" : inputText(services, def, value);
  };
  const withDef = (args: unknown, use: (note: Note, def: Property) => void) => {
    const current = note();
    const def = services.properties.get(stringArg(args, "id"))?.property;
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
        const def = writable().find(isTags);
        if (current && def) editPropertyForm(services, current, def);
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
          .filter((def) => !isTags(def))
          .map((def) => ({
            title: shown(current, def) ? `${def.name}: ${shown(current, def)}` : def.name,
            args: { id: def.id },
            icon: icon(def, PenLine),
          }));
      },
      run: (args) => withDef(args, (current, def) => editProperty(services, current, def)),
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
        withDef(args, (current, def) =>
          services.propertyActions.setProperty(current.id, def.id, undefined),
        ),
    },
    {
      id: "properties.showNotes",
      category: "Workspace",
      title: "Show notes with property",
      icon: Filter,
      when: "libraryReady",
      choices: () =>
        services.properties.visible().flatMap(({ property: def }) =>
          filterChoices(def).map(([label, query]) => ({
            title: `${def.name}: ${label}`,
            args: { query },
            icon: icon(def, Filter),
          })),
        ),
      run: (args) => {
        services.spaces.open(null);
        services.overview.setFilter(stringArg(args, "query"));
      },
    },
  ];
}
