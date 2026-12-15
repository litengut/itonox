import { createMemo, flush, type Accessor, type Component } from "solid-js";
import { z } from "zod";
import type { AppNote } from "../extensions/app";
import { contributorOf, points } from "../extensions/points";
import { isRecord } from "../guards";
import { buildCatalogEntries, resolveEntry } from "./catalog";
import { customTypeToSpec, isTypeOf as isTypeOfChain } from "./define";
import {
  compareValues,
  convertValue,
  parseValue,
  prop,
  valueToText,
  withProp,
} from "./values";
import type {
  AnyPropertyTypeSpec,
  CustomPropertyType,
  Property,
  PropertyCatalog,
  PropertyEntry,
  PropertyOption,
  PropertyRenderProps,
  PropertyType,
  PropertyValue,
  SavedProperty,
  ValueOf,
} from "./types";

type Spec = AnyPropertyTypeSpec & { base?: string };

/** What the catalog needs from the app: where properties are saved, and the notes. */
export type PropertyCatalogHost = {
  saved: Accessor<readonly SavedProperty[]>;
  customTypes: Accessor<readonly CustomPropertyType[]>;
  save: (saved: SavedProperty[]) => void;
  /** True while the library loads or an operation holds it; edits are refused. */
  locked: () => boolean;
  /** The notes as of now (untracked). */
  notes: () => readonly AppNote[];
  commit: (notes: AppNote[]) => void;
  /** Shown in "has a value that would be lost" messages. */
  noteLabel: (note: AppNote) => string;
  /** The id of a new option; defaults to a random id. */
  optionId?: (property: Property, label: string) => string;
  /** Snapshot mode (sandbox): include every saved property regardless of owner, without live contributions. */
  snapshot?: boolean;
};

const slug = (text: string) => text.trim().toLowerCase().replace(/\s+/g, "-");

const optionSchema = z
  .object({ id: z.string(), name: z.string() })
  .loose();

/** A type value whose id is not (or no longer) registered stays as it is. */
function isPropertyType(value: { id: string }): value is PropertyType {
  return true;
}

const plainText: Component<PropertyRenderProps> = (props) =>
  props.value === undefined
    ? null
    : valueToText(() => undefined, props.property.type, props.value);

/** The options a type carries (select-like types), else none. */
export function optionsOf(type: PropertyType): readonly PropertyOption[] {
  const parsed = z.array(optionSchema).safeParse(Reflect.get(type, "options"));
  return parsed.success ? parsed.data : [];
}

/** Whether a property's type holds options. */
export const hasOptions = (type: PropertyType) =>
  Array.isArray(Reflect.get(type, "options"));

/** The reactive property catalog over `points.properties`, `points.propertyTypes` and what the user saved. */
export function createPropertyCatalog(host: PropertyCatalogHost): PropertyCatalog {
  const specs = createMemo(() => {
    const map = new Map<string, Spec>();
    for (const spec of points.propertyTypes.items()) map.set(spec.id, spec);
    // Resolve custom types in multiple passes so a custom type based on another
    // custom type works regardless of order in properties.json.
    let pending = [...host.customTypes()];
    while (pending.length) {
      const nextPending: CustomPropertyType[] = [];
      for (const custom of pending) {
        const spec = customTypeToSpec(custom, (id) => map.get(id));
        if (spec) map.set(custom.id, spec);
        else nextPending.push(custom);
      }
      if (nextPending.length === pending.length) break;
      pending = nextPending;
    }
    return map;
  });
  const specOf = (id: string) => specs().get(id);
  const lookup = (id: string) => specOf(id);

  const defaultRender = (type: PropertyType) => specOf(type.id)?.render ?? plainText;

  const contributions = createMemo(() =>
    points.properties.items().map((contribution) => ({
      owner: contributorOf(contribution) ?? "core",
      contribution,
    })),
  );

  const sameEntry = (a: PropertyEntry, b: PropertyEntry) =>
    a.read === b.read &&
    a.property.render === b.property.render &&
    JSON.stringify({ ...a.property, render: 0 }) ===
      JSON.stringify({ ...b.property, render: 0 });

  const entries = createMemo<readonly PropertyEntry[]>((previous) => {
    const next = buildCatalogEntries(
      host.saved(),
      host.snapshot ? [] : contributions(),
      defaultRender,
      { includeAllSaved: host.snapshot },
    );
    if (!previous) return next;
    const before = new Map(previous.map((entry) => [entry.property.id, entry]));
    // Keep the previous object for unchanged entries, so only real changes notify.
    const stable = next.map((entry) => {
      const old = before.get(entry.property.id);
      return old && sameEntry(old, entry) ? old : entry;
    });
    return stable.length === previous.length &&
      stable.every((entry, i) => entry === previous[i])
      ? previous
      : stable;
  });
  const visible = createMemo(() =>
    entries().filter((entry) => entry.property.access !== "hidden"),
  );
  const byId = createMemo(
    () => new Map(entries().map((entry) => [entry.property.id, entry])),
  );

  const get = (id: string) => byId().get(id);

  function read<Id extends string>(note: AppNote, id: Id): ValueOf<Id> | undefined {
    const entry = get(id);
    if (!entry?.read) return prop(note, id);
    try {
      const value = entry.read(note);
      if (value === undefined) return undefined;
      const parsed = parseValue(lookup, entry.property.type, value);
      return parsed === undefined ? undefined : valueOf<Id>(parsed);
    } catch (error) {
      console.error(`Couldn't read derived property “${id}”.`, error);
      return undefined;
    }
  }

  /** Values read through the catalog are typed by `PropertyTypes`, which owners keep honest. */
  function valueOf<Id extends string>(value: PropertyValue): ValueOf<Id> {
    const typed: unknown = value;
    return typed as ValueOf<Id>;
  }

  /** Saves and applies at once: the next read, in the same handler, sees the change. */
  function persist(next: SavedProperty[]) {
    host.save(next);
    flush();
  }

  function assertEditable() {
    if (host.locked()) throw new Error("Wait for the library to finish loading.");
  }

  /** The problem with a user-defined property, or undefined when it is fine. */
  function problem(property: Property): string | undefined {
    const key = slug(property.name);
    const legacy = property.id === "data:" + property.key;
    if (
      !key ||
      !property.id ||
      !property.key ||
      (!/^[^:&|!()"#,]+$/.test(key) && !(legacy && key === slug(property.key)))
    )
      return "Choose a unique property name without query operators.";
    const taken = [key, property.key].some(
      (candidate) =>
        ((!legacy || candidate !== property.key) &&
          /^(?:has|date)$|\.length$/i.test(candidate)) ||
        entries().some(
          (entry) =>
            entry.property.id !== property.id &&
            (entry.property.key === candidate ||
              slug(entry.property.name) === candidate),
        ),
    );
    if (taken) return "Choose a unique property name without query operators.";
    const options = optionsOf(property.type);
    if (
      !options.every((item) => item.id && item.name.trim()) ||
      new Set(options.map((item) => item.id)).size !== options.length ||
      new Set(options.map((item) => item.name.trim().toLowerCase())).size !==
        options.length
    )
      return "Check the property type and use unique names.";
    return undefined;
  }

  const savedOf = (property: Property): SavedProperty => {
    const { render: _render, ...rest } = property;
    return rest;
  };

  /** Saved properties other than `id`, so a changed copy can be appended. */
  const savedWithout = (id: string) =>
    host.saved().filter((item) => item.id !== id);

  function define(input: Parameters<PropertyCatalog["define"]>[0]): Property {
    assertEditable();
    // A fixed id is defined once: asking again returns the property.
    const existing = input.id ? get(input.id)?.property : undefined;
    if (existing) return existing;
    const spec = specOf(input.type.id);
    if (spec && !spec.userCreatable && !input.type.id.startsWith("custom:"))
      throw new Error(`${spec.label} properties cannot be created here.`);
    const property: Property = {
      id: input.id ?? crypto.randomUUID(),
      key: input.key ?? slug(input.name),
      name: input.name.trim(),
      type: input.type,
      access: "editable",
      owner: "user",
      render: defaultRender,
      ...(input.icon && { icon: input.icon }),
      showOnCard: input.showOnCard ?? true,
      hideWhenEmpty: input.hideWhenEmpty ?? true,
    };
    const error = problem(property);
    if (error) throw new Error(error);
    persist([...host.saved(), savedOf(property)]);
    return property;
  }

  function redefine(next: Property) {
    assertEditable();
    const entry = get(next.id);
    const before = entry?.property;
    if (!before || entry?.read || before.access === "hidden")
      throw new Error("This property cannot be changed.");
    if (before.owner !== "user") {
      // A stored property of code: only its options (when editable), icon and card settings change.
      const property: Property = {
        ...before,
        type:
          before.access === "editable" && next.type.id === before.type.id
            ? next.type
            : before.type,
        icon: next.icon,
        showOnCard: next.showOnCard,
        hideWhenEmpty: next.hideWhenEmpty,
      };
      const error = problem(property);
      if (error) throw new Error(error);
      persist([...savedWithout(before.id), savedOf(property)]);
      return;
    }
    const property: Property = {
      ...next,
      key: before.key,
      name: next.name.trim(),
      owner: "user",
      access: "editable",
    };
    const error = problem(property);
    if (error) throw new Error(error);
    const sameTypeConfig =
      before.type.id === property.type.id &&
      JSON.stringify({ ...before.type, options: undefined }) ===
        JSON.stringify({ ...property.type, options: undefined });
    const notes = host.notes();
    const changed = new Map<string, AppNote>();
    for (const note of notes) {
      const value = prop(note, property.id);
      if (value === undefined) continue;
      const converted = sameTypeConfig
        ? parseValue(lookup, property.type, value)
        : convertValue(lookup, value, before.type, property.type);
      if (converted === undefined)
        throw new Error(
          `“${host.noteLabel(note)}” has a value that would be lost. Edit that value first.`,
        );
      if (JSON.stringify(converted) !== JSON.stringify(value))
        changed.set(note.id, withProp(note, property.id, converted));
    }
    host.save(
      host.saved().map((item) => (item.id === before.id ? savedOf(property) : item)),
    );
    if (changed.size)
      host.commit(notes.map((note) => changed.get(note.id) ?? note));
    flush();
  }

  function remove(id: string) {
    assertEditable();
    const property = get(id)?.property;
    if (!property || property.owner !== "user")
      throw new Error("Only your own properties can be deleted.");
    const notes = host.notes();
    const items = notes.map((note) =>
      prop(note, id) === undefined ? note : withProp(note, id, undefined),
    );
    host.save(savedWithout(id));
    if (items.some((item, i) => item !== notes[i])) host.commit(items);
    flush();
  }

  function addOption(id: string, name: string): PropertyOption {
    assertEditable();
    const property = get(id)?.property;
    if (!property || !hasOptions(property.type))
      throw new Error("This property has no options.");
    const label = name.trim();
    if (!label) throw new Error("Enter a name.");
    const options = optionsOf(property.type);
    const existing = options.find((o) => o.name.toLowerCase() === label.toLowerCase());
    if (existing) return existing;
    const option: PropertyOption = {
      id: host.optionId?.(property, label) ?? crypto.randomUUID(),
      name: label,
    };
    const type = parseType({ ...property.type, options: [...options, option] });
    if (!type) throw new Error("This property has no options.");
    redefine({ ...property, type });
    return option;
  }

  /** Validate an untrusted type against its registered settings. */
  function parseType(raw: unknown): PropertyType | undefined {
    if (!isRecord(raw) || typeof raw.id !== "string") return undefined;
    const { id } = raw;
    const spec = specOf(id);
    if (!spec) {
      const kept = { ...raw, id };
      return isPropertyType(kept) ? kept : undefined;
    }
    const config = spec.config.safeParse(raw);
    if (!config.success) return undefined;
    const type = { ...config.data, id };
    return isPropertyType(type) ? type : undefined;
  }

  return {
    all: entries,
    visible,
    get,
    resolve: (idKeyOrName) => resolveEntry(entries(), idKeyOrName),
    read,
    spec: specOf,
    types: () => [...specs().values()],
    parse: (type, raw) => parseValue(lookup, type, raw),
    toText: (type, value) => valueToText(lookup, type, value),
    compare: (type, a, b) => compareValues(lookup, type, a, b),
    isTypeOf: (type, typeId) => isTypeOfChain(type, typeId, lookup),
    parseType,
    define,
    redefine,
    remove,
    addOption,
  };
}
