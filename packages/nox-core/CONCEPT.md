# @nox/core — refactor concept

Status: **partly implemented**. Written as a draft on 2026-12-15; §6.4 (services) is built and describes the code as it is now. The other sections are the original concept and have not all been checked against the code since; where they differ, the code wins.

## 1. Goal

`@nox/core` becomes the one package that defines **what the app is made of** and **every place a package or extension can plug in**:

| Core owns | Core does not own |
| --- | --- |
| The note model (`Note`, kinds, conflict copies, templates) | How a kind is edited or rendered (canvas, workspace, interactive) |
| The property model (properties, types, values, catalog) | Property UI (editor, badges, settings) → `@nox/properties` |
| Spaces (spaces, tabs, pinned, essentials, history) | Sidebar, tab strip, theme editor UI → `@nox/sidebar` |
|  | Queries: the query language, saved-query folders, grouping, trees → `@nox/query` (§4.4) |
| Commands, keybindings, context keys, menus | The palette and shortcuts panel UI |
| Extension points, the extension lifecycle, services, events | Any concrete feature (Git, OneNote, PDF, agent, AI index) |
| The persistence contract (what the library must store) | The Node/Electron implementation → `@nox/library` |

Principles:

1. **Core is abstract.** No Excalidraw, no Electron, no component code, no feature names. Its only runtime dependency is `solid-js` (signals) and `zod` (schemas). Types such as `Component` are imported as types.
2. **Everything that varies is a contribution.** Built-ins use the same extension points as extensions (`canvas`, `markdown`, the "Appearance" settings section, "New canvas"…). No `builtinSettingsSections`, no `SHORTCUT_DEFINITIONS`, no `isPageTab`.
3. **Pure data + transitions, one reactive holder.** Every domain is split into plain types, pure functions (testable without Solid), and one _service_ that holds the signal and persists it.
4. **Typed by augmentation, not by `any`.** Kinds, extension data, services, context keys and command arguments are open interfaces other packages extend with `declare module "@nox/core"`. This replaces the `Register { store }` trick: core no longer needs the store's type at all.

## 2. Layout after the refactor

```
packages/nox-core/src/
  index.ts
  reactive/        registry.ts (createRegistry, Disposer), events.ts
  notes/           types.ts, kinds.ts, note.ts (newNote, withProperty…), conflict.ts, templates.ts
  properties/      types.ts, catalog.ts, values.ts   (no built-in types or properties, no queries)
  spaces/          types.ts, transitions.ts, history.ts, pages.ts
  commands/        types.ts, registry.ts, context.ts, keybindings.ts, keys.ts (combo parsing), menus.ts
  extensions/      points.ts (the catalog of every extension point), extension.ts, services.ts, main.ts
  storage/         contract.ts (LibraryAdapter, PreferenceStore), session.ts
  platform.ts, log.ts
```

Moves _into_ core: the Note model from `@nox/notes`, the property model from `@nox/properties` (`model.ts`, `types.ts`), the `LayoutCommand` type and the generic part of `commands.ts` from the store.

Moves _out of_ core: `spaceThemes`/`randomSpaceTheme`/tint math → `@nox/sidebar`; `ActiveScene`, `CanvasElementSkeletons`, `insertCanvasElements` → `@nox/canvas` (as a service, §6.4); `settingsSections.ts` built-ins → contributed by the app; the hard-coded handler switch in `shortcuts.ts` → commands.

Moves to the new `@nox/query`: `query.ts`, `tagQuery.ts`, `sorting.ts`, `timeTags.ts`, `noteSearch.ts`, `fuzzySearch.ts` from `@nox/properties`, `treeDecorators.ts` from `@nox/sidebar`, and saved queries from spaces.

`@nox/notes` dissolves: chat types (`Conversation`, `ChatMessage`, `AgentStep`) → `@nox/agent`; AI index helpers → `@nox/agent`; interactive types → `@nox/interactive`; `elementText`/drawing helpers → `@nox/canvas`.

### Dependency direction

```
@nox/ui
    ↑
@nox/core            (types + pure logic + registries; no feature imports)
    ↑
property-types · query · canvas · workspace · interactive · properties(UI) · sidebar · agent · library
extensions/git · onenote · pdf
    ↑
@nox/store           (implements the core services; wires contributions)
    ↑
packages/nox             (shell: lists extensions + built-in contributions;
                         apps/electron hosts it)
```

Core never imports a sibling. Today it imports `@nox/library` (for `MainLibrary`) and Excalidraw types; both go away.

---

## 3. Notes

### 3.1 The note

A note has the shape `{ id, properties, ...data }`. Each kind supplies its own top-level content fields. Metadata such as title, kind, dates, conflict info and sync links lives in `properties`. Fields users shouldn't see or edit are **hidden properties** (§4.1).

```ts
export type NoteId = string;

/** Fields shared by every kind, including kinds whose extension is disabled. */
export type Note = {
  id: NoteId;
  properties: PropertyValues;
};

/** Kind → top-level content fields. Each package augments this interface. */
export interface NoteKinds {}
// @nox/canvas:      canvas:      { elements: readonly ExcalidrawElement[]; files: BinaryFiles }
// @nox/workspace:   markdown:    { text: string }
// @nox/interactive: interactive: { source: string; meta: InteractiveMeta; assets?: string[] }

export type NoteKind = keyof NoteKinds & string;
export type NoteOf<K extends NoteKind> = Note & NoteKinds[K];

/** Read the kind property to narrow the note to its content fields. */
export function isKind<K extends NoteKind>(
  note: Note,
  kind: K,
): note is NoteOf<K>;
```

Core reserves `id` and `properties` and rejects kind fields with either name. It spreads the remaining fields onto the note. For example, a canvas is `{ id, properties, elements, files }`.

```ts
if (isKind(note, "canvas")) {
  note.elements; // readonly ExcalidrawElement[]
  note.files; // BinaryFiles
}
if (isKind(note, "markdown")) note.text;
if (isKind(note, "interactive")) note.source;
prop(note, "title"); // string
prop(note, "onenote:link")?.pageId; // OneNoteLink, typed by the extension
```

### 3.2 Where today's `Note` fields go

| Today (`Note`) | Concept | Property access |
| --- | --- | --- |
| `id` | `id` | — |
| `title` | property `title` | visible, user-editable |
| `kind` | property `kind` | read-only, shown as "Type" (replaces the derived `type` property) |
| `creationDate` (day key) | property `created` (epoch ms) | read-only; the day key is derived |
| `updated` | property `modified` (epoch ms) | read-only; set by the note service on every change |
| `properties` | `properties` | — |
| `markdown` | `text` | Markdown content |
| `elements`, `files` | `elements`, `files` | Canvas content |
| `interactive` | `source`, `meta`, `assets?` | Interactive content |
| `oneNote: OneNoteLink` | property `onenote:link` | hidden, owner `onenote` |
| `conflict: { of, source, at, summary }` | property `conflict` | hidden, owner `core` (§3.4) |
| `interactive.meta.description` | property `description` | the same property the AI indexer writes |
| `interactive.meta.permissions` | property `interactive:permissions` | hidden, owner `interactive` |
| `blocks`, `interactive.state` (legacy) | dropped; read once by the load migration | — |
| `activityTab`, `claudeTab` stubs | gone; pages aren't notes (§5.3) | — |

Core knows only the shared fields. Packages can query metadata such as `kind:canvas` and `has:conflict` through the property catalog. Each kind interprets its own content.

### 3.3 Note kinds (extension point)

```ts
export type NoteKindSpec<K extends NoteKind = NoteKind> = {
  kind: K;
  label: string; // "Canvas"
  untitled: string; // "Untitled canvas"
  icon: IconNode;
  /** Top-level content fields of a new, empty note. */
  create: () => NoteKinds[K];
  /** Copy only the kind's fields. Default: structuredClone. */
  copy?: (data: NoteKinds[K]) => NoteKinds[K];
  /** Validate/repair data read from disk (untrusted). */
  parse: (raw: unknown) => NoteKinds[K];
  /** Plain text for search, previews, AI indexing and fingerprints. */
  text: (data: NoteKinds[K]) => string;
  /** One-line preview for cards; defaults to the first line of `text`. */
  preview?: (data: NoteKinds[K]) => string;
  /** Shows the note in a tab. */
  view: Component<{ note: NoteOf<K>; active: boolean }>;
  /** Optional: finer search hits (an element to focus…). */
  search?: (data: NoteKinds[K], query: string) => SearchHit[];
};
export type SearchHit = { ref: string; text: string };
```

`noteKinds`, `noteKindLabels`, `untitledTitles`, `preview()`, `noteSource()` and `elementSearchText` all read from the kind registry instead of switches. A note whose `kind` has no registered spec (an extension turned off) still loads, saves and syncs untouched; it just shows a "can't open" view.

### 3.4 Conflict copies (one model for Git and OneNote)

The hidden `conflict` property holds:

```ts
export type ConflictInfo = {
  of: NoteId; // the note this copy was split from
  source: string; // sync provider id: "git", "onenote"
  at: number;
  summary?: string;
};
```

Core owns making a copy (`splitConflict(note, source)`), the banner, and the generic actions _Keep this_, _Keep other_, _Keep both_. Sources add buttons via the `conflictActions` point (§6.1).

### 3.5 Templates

A template is any note with the `template` property. `noteFromTemplate(template)` separates the content with `const { id, properties, ...data } = template` and passes only `data` to the kind's `copy`. The new note gets a fresh id and only properties marked to copy (Q11). That excludes `title`, `created`, `modified`, `template`, `conflict`, the AI fields, `state/*` and every sync link, without a hard-coded key list.

---

## 4. Properties

### 4.1 Definitions

A property is exactly this:

```ts
export type PropertyId = string;

export type Property = {
  id: PropertyId;
  name: string;
  /** Stable query name; survives renames. */
  key: string;
  /** Which type, with that type's settings (options of a select…). */
  type: PropertyType;
  /**
   * The component that shows (and, when editable, edits) a value. Gets the
   * property's type, so a property can pick or wrap a renderer. Defaults to
   * the registered type's renderer: `(type) => propertyTypes.get(type.id).render`.
   */
  render: (type: PropertyType) => Component<PropertyRenderProps>;
  /**
   * - "editable": shown and edited by the user (tags, path, title, custom fields);
   * - "readonly": shown, written only by its owner (Type, Created, Modified, AI status);
   * - "hidden":   never shown (panel, cards, settings, suggestions), written only by
   *               its owner, still matched by queries that name its key.
   */
  access: "editable" | "readonly" | "hidden";
  /** Who defines it and (for readonly/hidden) writes it: "user", "core", or an extension id. */
  owner: string;
  /** Icon name, shown next to the name in the panel, settings and filters. */
  icon?: string;
};

export type PropertyRenderProps = {
  note: Note;
  property: Property;
  value: PropertyValue | undefined;
  /** Saves an option's look (choice types); set only when the user may edit the property. */
  onLookChange?: (optionId: string, look: Json | undefined) => void;
  /** Where it is shown; the renderer picks its density. */
  place: "card" | "panel" | "inline";
  /** Set only when the property is editable. */
  onChange?: (value: PropertyValue | undefined) => void;
};
```

What used to be extra fields on a definition moves into the **type**: `options` (select, multi-select), `itemType` (list, now `item`). `owner` and `icon` stay on `Property`. Card visibility and "copy to new notes" → open question Q11.

#### Property types (extension point)

A type is no longer a closed string union; it is registered like a note kind, so a package can add one ("person", "relation", "rating"):

```ts
export type Scalar = string | number | boolean;
export type Json = null | Scalar | Json[] | { [key: string]: Json };
export type PropertyValue = Scalar | Scalar[] | Json;
export type PropertyValues = Record<PropertyId, PropertyValue>;

/**
 * Type id → its settings. Empty in core: every type, the built-in ones
 * included, is added by the package that defines it (§4.1, "Where the types live").
 */
export interface PropertyTypeConfigs {}
export type PropertyTypeId = keyof PropertyTypeConfigs & string;

/**
 * A property's type: the type id plus that type's settings. Expands to
 *   | { id: "text" } | { id: "number" } | …
 *   | { id: "select"; options: PropertyOption[] }
 *   | { id: "list"; item: "text" | "number" | "date" | "url" }
 *   | { id: "json" }
 *   | …every type an extension added
 *   | { id: "custom:…" }   (types the user made in Settings, §4.1 "Custom types")
 */
export type PropertyType =
  | {
      [K in PropertyTypeId]: { id: K } & PropertyTypeConfigs[K];
    }[PropertyTypeId]
  | { id: CustomPropertyTypeId };

export type PropertyOption = {
  id: string;
  name: string;
  /**
   * How the option looks (a tag's color and icon today). Opaque to core:
   * the property's renderer reads it, and writes it through `onLookChange`.
   */
  look?: Json;
};

/** What a type knows how to do. Registered on `points.propertyTypes`. */
export type PropertyTypeSpec<
  K extends string = PropertyTypeId,
  C extends object = {},
> = {
  id: K;
  /** The type's settings as a zod schema: gives the TS type and validates properties.json. */
  config: ZodType<C>;
  label: string; // "Multi-select"
  icon: IconNode;
  /** Validate/coerce an untrusted value (disk, agent, sync); undefined = invalid. */
  parse: (raw: unknown, type: { id: K } & C) => PropertyValue | undefined;
  toText: (value: PropertyValue, type: { id: K } & C) => string;
  isEmpty?: (value: PropertyValue) => boolean;
  compare?: (a: PropertyValue, b: PropertyValue) => number; // sorting, and `>` / `<` for whoever compares
  /** Convert a value when a property changes to this type; undefined drops it. */
  convert?: (
    value: PropertyValue,
    from: PropertyType,
  ) => PropertyValue | undefined;
  /** Can a user create a property of this type in Settings? (json: no) */
  userCreatable: boolean;
  /** The default renderer (`Property.render` falls back to it). */
  render: Component<PropertyRenderProps>;
};
```

#### Where the types live: not in core

Core defines only the _mechanism_: `PropertyTypeSpec`, `definePropertyType`, the registry, and `PropertyType` derived from `PropertyTypeConfigs`. It contains **no type**, not even "text". The built-in types are ordinary contributions in their own package, **`@nox/property-types`**, one file per type, each holding its config schema, logic, renderer and its own augmentation:

```
packages/nox-property-types/src/
  text.ts  number.ts  date.ts  datetime.ts  checkbox.ts  url.ts
  select.ts  multiSelect.ts  list.ts  json.ts
  index.ts        // the list + the extension that registers it
```

```ts
// core: the only helper. Keeps `id` and `config` literal so the type can be read back.
export function definePropertyType<K extends string, C extends object>(
  spec: PropertyTypeSpec<K, C>,
) {
  return spec;
}

// @nox/property-types/src/select.ts
export const select = definePropertyType({
  id: "select",
  config: z.object({ options: z.array(option) }),
  label: "Select",
  icon: CircleChevronDown,
  userCreatable: true,
  parse: (raw, { options }) =>
    options.some((o) => o.id === raw) ? raw : undefined,
  toText: (value, { options }) =>
    options.find((o) => o.id === value)?.name ?? "",
  render: OptionPill,
});
declare module "@nox/core" {
  interface PropertyTypeConfigs {
    select: z.infer<typeof select.config>; // { options: PropertyOption[] }
  }
}

// @nox/property-types/src/index.ts
export const builtinPropertyTypes = [
  text,
  number,
  date,
  datetime,
  checkbox,
  url,
  select,
  multiSelect,
  list,
  json,
] as const;

export const propertyTypesExtension = defineExtension({
  id: "property-types",
  name: "Property types",
  locked: true, // always on; not listed as a toggle
  activate: (ext) =>
    builtinPropertyTypes.forEach((t) =>
      ext.contribute(points.propertyTypes, t),
    ),
});
```

The app lists `propertyTypesExtension` first among its extensions. A package that adds a type (the "rating" example below) does exactly the same thing; the built-ins have no special path.

Two views of "all the types":

| Need | Source | Covers |
| --- | --- | --- |
| Compile time: `PropertyType`, `PropertyTypeId` | `PropertyTypeConfigs`, filled by each type file's augmentation | every type whose package is in the build |
| Run time: Settings' type picker, validation, sorting | `propertyTypes()` = the `points.propertyTypes` registry | every type whose package is **active now** |

Since core has no type logic, sorting and value conversion in core call the registered spec (`parse`, `compare`, `toText`, `convert`). A property whose type isn't registered keeps its raw `type` and values untouched, sorts as text, and renders as plain text until the type comes back.

#### Adding a type (extension)

```ts
const rating = definePropertyType({
  id: "rating",
  config: z.object({ max: z.number().int().min(1).max(10) }),
  label: "Rating",
  icon: Star,
  userCreatable: true,
  parse: (raw, { max }) =>
    typeof raw === "number" && raw >= 0 && raw <= max ? raw : undefined,
  toText: (value) => "★".repeat(Number(value)),
  compare: (a, b) => Number(a) - Number(b),
  render: RatingStars,
});

declare module "@nox/core" {
  interface PropertyTypeConfigs {
    rating: z.infer<typeof rating.config>; // { max: number }
  }
}

ext.contribute(points.propertyTypes, rating);
// now valid everywhere: { id: "rating", max: 5 } is a PropertyType
```

#### Custom types

"date" is not special: it is one file in `@nox/property-types`, written the same way any new type is. That file is the template for a custom type:

```ts
// @nox/property-types/src/date.ts
export const date = definePropertyType({
  id: "date",
  config: z.object({
    /** How values show: "2026-12-15", "15 Dec", "in 3 days". */
    format: z.enum(["iso", "short", "relative"]).default("short"),
  }),
  label: "Date",
  icon: Calendar,
  userCreatable: true,
  parse: (raw) => (typeof raw === "string" && isDayKey(raw) ? raw : undefined), // "YYYY-MM-DD"
  toText: (value, { format }) => formatDay(String(value), format),
  compare: (a, b) => String(a).localeCompare(String(b)),
  convert: (value, from) =>
    from.id === "datetime" ? dayKey(Number(value)) : undefined,
  render: DateChip,
});
declare module "@nox/core" {
  interface PropertyTypeConfigs {
    date: z.infer<typeof date.config>;
  }
}
```

There are three ways to get a new type, from most to least code:

**1. A new type from scratch** (in code): as above, or the "rating" example.

**2. A type built on another** (in code). `extendPropertyType` inherits everything from a base type and overrides only what differs. Values stay the base's values, so queries, sorting and conversion keep working:

```ts
/** The settings type of a spec. */
export type ConfigOf<B> = B extends PropertyTypeSpec<any, infer C> ? C : never;

/** A type that reuses a base type's value, parsing, sorting and queries. */
export function extendPropertyType<
  B extends PropertyTypeSpec<any, any>,
  K extends string,
  C extends object = {},
>(
  base: B,
  spec: { id: K; label: string; config?: ZodType<C> } & Partial<
    Omit<PropertyTypeSpec<K, ConfigOf<B> & C>, "id" | "label" | "config">
  >,
): PropertyTypeSpec<K, ConfigOf<B> & C> & { base: B["id"] };

// e.g. a deadline: a date that turns red when it's close
export const deadline = extendPropertyType(date, {
  id: "deadline",
  label: "Deadline",
  icon: AlarmClock,
  config: z.object({ warnDays: z.number().int().min(0).default(3) }),
  render: DeadlineChip, // everything else comes from `date`
});
declare module "@nox/core" {
  interface PropertyTypeConfigs {
    deadline: ConfigOf<typeof deadline>;
  } // { format; warnDays }
}
```

The spec records `base: "date"`, so anything that only knows dates (the time buckets in queries, "group by month", the calendar view) also accepts deadlines: `isTypeOf(type, "date")` walks the base chain.

**3. A custom type made by the user** (no code). In Settings › Properties, the user saves an existing type with fixed settings under a new name, e.g. _Priority_ = select with the options Low / Medium / High, or _Due_ = date shown relative. Several properties can then share it, and changing the custom type (adding an option) changes all of them.

```ts
export type CustomPropertyTypeId = `custom:${string}`;

/** Stored in properties.json; registered as a type when the library loads. */
export type CustomPropertyType = {
  id: CustomPropertyTypeId;
  name: string; // "Priority"
  icon?: string;
  /** The type it is built on, with its settings fixed: { id: "select", options: [...] }. */
  base: PropertyType;
};
```

At load, core turns each one into a spec with `extendPropertyType(spec of base.id, { id, label: name, config: fixed to base's settings })`, so to the rest of the app it is just another registered type. If its base type isn't registered (the extension is off), it behaves like any unregistered type: values kept, shown as text.

"automatic" disappears: Created, Modified and Last opened are ordinary read-only `datetime` properties (§4.3).

**Looks belong to the renderer.** Core has no colors or icons for options: an option is an id and a name, plus an opaque `look`. The renderer decides what a look is and how it shows. `@nox/properties` renders select and multi-select options as today's tags, with `look = { color: TagColor, icon: TagIcon }`. It owns the palettes (`tagHues`, `tagIcons`), validates the look it reads, and offers the color/icon picker. Another renderer could ignore `look` or store something else in it (an emoji, an image id). Core stays free of Tailwind class names, and `ColorToken`/`IconToken` are gone.

**Typed values by augmentation.** Hidden properties carry structured values, so their types are declared where they're owned:

```ts
/** Property id → value type. Core and extensions augment it. */
export interface PropertyTypes {
  title: string;
  kind: NoteKind;
  created: number;
  modified: number;
  tags: string[];
  path: string;
  conflict: ConflictInfo;
}
// @nox/ext-onenote: "onenote:link": OneNoteLink

export type ValueOf<Id extends string> = Id extends keyof PropertyTypes
  ? PropertyTypes[Id]
  : PropertyValue;

export function prop<Id extends string>(
  note: Note,
  id: Id,
): ValueOf<Id> | undefined;
export function withProp<Id extends string>(
  note: Note,
  id: Id,
  value: ValueOf<Id> | undefined,
): Note;
```

**Write rule.** `NoteService.setProperty` (the path the UI and the agent's `set_property` take) refuses readonly and hidden properties. Owners write them through `withProp` inside `notes.update`, which is also what core does for `modified`.

### 4.2 Stored and derived properties

Every property above is **stored**: its value lives in `note.properties` and is saved, synced and conflict-merged with the note. Besides those, packages can contribute **derived** properties whose value is computed when read and never saved:

```ts
export type PropertyContribution =
  /** Stored: the definition is registered, values live on notes. */
  | {
      property: Omit<Property, "owner" | "render"> &
        Partial<Pick<Property, "render">>;
      stored: true;
    }
  /** Derived: computed from the note (or from outside it, e.g. spaces). */
  | {
      property: Omit<Property, "owner" | "render" | "access"> &
        Partial<Pick<Property, "render">> & { access?: "readonly" | "hidden" };
      read: (note: Note) => PropertyValue | undefined;
    };
// Stored "json" properties may add `validate: ZodType` to check values read from disk.

/** The catalog as everything reads it. */
export type PropertyEntry = {
  property: Property;
  read?: (note: Note) => PropertyValue | undefined; // set for derived ones
};
```

Examples of derived properties: `attachments` and `last-activity` (canvas), `ai-status` (agent), `essential` and `pinned-in` (spaces), `opened` (last-opened map, kept off the note so opening a note doesn't dirty it), and OneNote's `onenote-path`, `onenote-notebook`, `onenote-sync-status`, which now read from the hidden `onenote:link` property instead of a typed `Note` field.

This replaces `registerDerivedProperty` with its `computed | managed | virtual` sources and the special `"automatic"` type.

The catalog service (§6.4) merges user-defined definitions from `properties.json` with contributed ones, resolves key collisions (the `system-` prefix logic that exists today) and exposes:

```ts
export type PropertyCatalog = {
  all: Accessor<readonly PropertyEntry[]>;
  /** Without hidden ones: what the panel, cards, settings and suggestions list. */
  visible: Accessor<readonly PropertyEntry[]>;
  get: (id: PropertyId) => PropertyEntry | undefined; // tracks just that id
  resolve: (idKeyOrName: string) => PropertyEntry | undefined;
  read: <Id extends string>(note: Note, id: Id) => ValueOf<Id> | undefined;
  // user-defined properties only; core- and extension-owned ones refuse
  define: (property: Pick<Property, "name" | "type">) => Property;
  redefine: (property: Property) => void; // rename, change type (converts values)
  remove: (id: PropertyId) => void;
  addOption: (id: PropertyId, name: string) => PropertyOption;
};
```

### 4.3 Built-in properties (also outside core)

Same rule as the types: the built-in _properties_ are contributed by `@nox/property-types` (in `properties.ts`), not declared in core. Core only relies on a few **ids** and their **value types**, through `PropertyTypes` (`title: string`, `kind: NoteKind`, `created`/`modified: number`, `conflict: ConflictInfo`): the note service sets `kind`, `created` and `modified`; conflicts and templates read `conflict` and `template`. Core never needs to know which property _type_ renders them.

| id | type | access | stored / derived |
| --- | --- | --- | --- |
| `title` | text | editable | stored, not copied to new notes |
| `tags` | multi-select | editable | stored |
| `path` | text | editable | stored (what `@nox/query` nests trees by) |
| `template` | checkbox | editable | stored, not copied to new notes |
| `read-only` | checkbox | editable | stored |
| `kind` | select ("Type") | readonly | stored; options from the kind registry |
| `created`, `modified` | datetime | readonly | stored, not copied to new notes |
| `conflict` | json | hidden | stored, not copied to new notes |
| `opened` | datetime | readonly | derived (last-opened map) |
| `essential`, `pinned-in` | checkbox / list | readonly | derived (spaces) |

AI fields (`summary`, `description`, `terms`, `ai-status`), `attachments` and `last-activity` move out to the packages that own them (agent, canvas) and are contributed like any extension property.

### 4.4 Queries live outside core

Core has no query language, no saved queries, no grouping and no trees. All of it moves to a new package, **`@nox/query`**, which is an ordinary consumer of core: it reads notes and properties through the catalog, uses the types' `parse`/`compare`/`toText`, follows `isTypeOf` for built-on types, and stores its folders on spaces through a space data slot (§5.1).

What it needs from core is only:

| From core | Used for |
| --- | --- |
| `PropertyCatalog.resolve` / `read` / `visible` | `priority:>3`, `has:x`, suggestions |
| `PropertyTypeSpec.parse` / `compare` / `toText`, `isTypeOf` | comparing values, `date` buckets also on `deadline` |
| `Space.data` slot (§5.1) | saved-query folders per space |
| `ExtensionPoint` mechanism (§6.1) | its own points: default queries, tree decorators, query words |

What it owns (the data structures, moved as they were):

```ts
// @nox/query
export type Query = { source: string; terms: QueryTerm[] }; // parsed once, cached by source
export type QueryTerm =
  | { kind: "text"; text: string }
  | { kind: "tag"; tag: string; negate?: boolean }
  | { kind: "property"; term: PropertyTerm; negate?: boolean }
  | {
      kind: "time";
      bucket: TimeBucket;
      field: "created" | "modified" | "opened";
    };

export function parseQuery(source: string, catalog: PropertyCatalog): Query;
export function matches(
  note: Note,
  query: Query,
  catalog: PropertyCatalog,
): boolean;

export type SavedQuery = {
  id: string; // new: stable id, so renames don't lose state
  name: string;
  expression: string;
  layout:
    | { as: "list" }
    | { as: "groups"; by: PropertyId }
    | { as: "tree"; by: PropertyId }; // "path" by default; OneNote uses its own path property
};

export type TreeBranch = {
  key: string; // full path, unique in the tree
  label: string;
  depth: number;
  children: TreeBranch[];
  notes: NoteId[];
  look?: BranchLook; // from tree decorators
};

// its own extension points (declared with core's mechanism, §6.1)
export const queryPoints = {
  defaultQueries: defineExtensionPoint<SavedQuery>("query.defaultQueries"),
  treeDecorators: defineExtensionPoint<TreeDecorator>("query.treeDecorators"),
  /** Query words for a property type: `due:today`, `priority:high`. */
  words: defineExtensionPoint<{
    type: PropertyTypeId;
    value: (word: string, type: PropertyType) => PropertyValue | undefined;
  }>("query.words"),
  /** New query operators: `in:onenote`, `linked:<id>`. Matched before property terms. */
  operators: defineExtensionPoint<QueryOperator>("query.operators"),
};

export type QueryOperator = {
  /** The word before the colon: `in` for `in:onenote`. Namespaced by owner unless core-like. */
  prefix: string;
  description: string;                       // shown in filter suggestions
  /** Values to suggest after the colon. */
  suggest?: () => readonly string[];
  match: (note: Note, argument: string) => boolean;
};

declare module "@nox/core" {
  interface SpaceData {
    query: { folders: SavedQuery[] };
  }
}
```

The words for the built-in types (`today`, `this-week` for dates…) are contributed by `@nox/query` itself; an extension type that wants query words contributes to `queryPoints.words`. The sidebar, the All-notes filter, the agent's `find_notes` and the OneNote tree all import `@nox/query`.

---

## 5. Spaces

### 5.1 Data

```ts
/** What a tab shows. Serialized as `note:<id>` / `page:<id>`. */
export type TabRef =
  | { type: "note"; id: NoteId }
  | { type: "page"; id: PageId; state?: Json }; // state: e.g. which chat
export type TabKey = string; // the serialized form; what lists store

export type Space = {
  id: string;
  name: string;
  icon: string; // icon name; the sidebar maps and validates it
  /** Opaque look; the sidebar package defines and validates it. */
  look: SpaceLook;
  tabs: TabKey[]; // kept, in order
  preview: TabKey | null; // replaced by the next single-click open
  pinned: TabKey[]; // stay when closed
  /** Data packages keep per space, by owner (saved-query folders: `query`). Opaque to core. */
  data?: { [Owner in keyof SpaceData]?: SpaceData[Owner] };
  active: TabKey | null; // null = All notes
};

/** Owner → per-space data. Packages augment it (`@nox/query` adds `query`). */
export interface SpaceData {}

export type SpaceLook = {
  theme: string; // palette name, owned by @nox/sidebar
  appearance?: "auto" | "light" | "dark";
  custom?: Record<string, number>; // gradient/grain knobs, validated by the sidebar
};

export type SpacesState = {
  version: 2;
  spaces: Space[];
  activeId: string;
  essentials: TabKey[]; // shared by every space
};
```

Changes vs today: tabs carry a type (no more `itonox:` id prefixes and `isPageTab`), pinned/essentials can hold pages too (pin Claude), saved queries leave the space type for a `data.query` slot owned by `@nox/query`, and theme data is opaque to core.

### 5.2 Transitions (pure)

Already mostly pure in `spaces.ts`; they stay and take `TabKey`s:

```ts
openInSpace(space, key | null, keep?): Space
keepInSpace(space, key): Space
closeInSpace(space, key): Space
moveInSpace(space, key, targetKey, after): Space
togglePinInSpace(space, key): Space
moveTabBetweenSpaces(state, key, fromId, toId, target?): SpacesState
pruneSpaces(state, exists: (ref: TabRef) => boolean): SpacesState
neighborSpace(state, delta): Space | null
```

Navigation history moves from the store into core as a pure structure:

```ts
export type History = { stack: (TabKey | null)[]; index: number };
push(h, from, to, limit), back(h), forward(h);
```

### 5.3 Pages (extension point)

Replaces the `tabComponents` option and the activity/Claude Note stubs from your in-progress change.

```ts
export type PageSpec = {
  id: PageId; // "claude", "ai-activity"
  title: (state?: Json) => string; // the Claude tab shows the first prompt
  icon: IconNode;
  view: Component<{ state?: Json; active: boolean }>;
  /** One instance per space (Claude), or many with different state. */
  singleton?: boolean;
};
```

A `Tab` (what the sidebar renders) is then resolved, not stored:

```ts
export type Tab = {
  key: TabKey;
  ref: TabRef;
  title: string;
  icon: IconNode;
  view: Component<{ active: boolean }>;
};
```

`app.tab(key)` resolves a note tab through the kind registry's `view` and a page tab through the page registry. `Tab` objects are cached by key, as today.

### 5.4 The spaces service

```ts
export type SpacesService = {
  state: Accessor<SpacesState>;
  active: Accessor<Space>;
  activeTab: Accessor<Tab | undefined>;
  tabs: Accessor<Tab[]>;
  pinned: Accessor<Tab[]>;
  essentials: Accessor<Tab[]>;
  open: (ref: TabRef | null, opts?: { keep?: boolean; focus?: string }) => void;
  close: (key: TabKey) => void;
  keep;
  move;
  togglePin;
  toggleEssential;
  reopenClosed;
  back;
  forward;
  switchTo: (spaceId: string) => void;
  switchBy: (delta: number) => boolean;
  add;
  edit;
  remove;
  reorder;
  /** Change a package's per-space data (the query package's folders…). */
  setData: <O extends keyof SpaceData>(
    spaceId: string,
    owner: O,
    change: (data: SpaceData[O] | undefined) => SpaceData[O] | undefined,
  ) => void;
};
```

The store implements it with the pure functions above; it's the same code that now sits in `store.ts` lines 350–620, moved.

---

## 6. Extension system

### 6.1 Extension points: one generic mechanism

Today: 13 hand-written registries in `extensions.ts`, plus 4 scattered in other packages (`registerTreeDecorator`, `registerDefaultQuery`, `registerDerivedProperty`, `registerShortcut`), plus a matching `ext.registerX` wrapper for each. Concept:

```ts
export type ExtensionPoint<T> = {
  id: string;
  items: Accessor<readonly T[]>;
  /** Validate a contribution (e.g. unique ids). Throws to reject it. */
  validate?: (item: T, existing: readonly T[]) => void;
};
export function defineExtensionPoint<T>(id: string, options?: { validate?: ... }): ExtensionPoint<T>;

// An extension contributes through one call:
ext.contribute(points.commands, { id: "git.sync", ... });
```

Core's own points are declared in **one file**, `extensions/points.ts`. A package that is itself extensible (like `@nox/query`) declares its points with the same `defineExtensionPoint`, so extensions use one `ext.contribute` for all of them:

```ts
export const points = {
  // notes
  noteKinds: defineExtensionPoint<NoteKindSpec>("noteKinds"),
  noteBanners: defineExtensionPoint<Component<{ note: Note }>>("noteBanners"),
  noteDeleters: defineExtensionPoint<NoteDeleter>("noteDeleters"),
  /** What shared UI needs to know about a sync source's linked notes (deleting, conflict resolution). */
  syncLinks: defineExtensionPoint<SyncLink>("syncLinks"),
  conflictActions:
    defineExtensionPoint<ConflictActionsEntry>("conflictActions"),
  importers: defineExtensionPoint<FileImporter>("importers"),
  exporters: defineExtensionPoint<ExportTarget>("exporters"),
  // properties
  properties: defineExtensionPoint<PropertyContribution>("properties"),
  propertyTypes: defineExtensionPoint<PropertyTypeSpec>("propertyTypes"),
  // workbench
  pages: defineExtensionPoint<PageSpec>("pages"),
  commands: defineExtensionPoint<CommandSpec>("commands"),
  keybindings: defineExtensionPoint<KeybindingSpec>("keybindings"),
  menus: defineExtensionPoint<MenuItemSpec>("menus"),
  contextKeys: defineExtensionPoint<ContextKeySpec>("contextKeys"),
  dialogs: defineExtensionPoint<DialogEntry>("dialogs"),
  settingsSections:
    defineExtensionPoint<SettingsSectionSpec>("settingsSections"),
  syncProviders: defineExtensionPoint<SyncProvider>("syncProviders"),
} as const;
```

`SyncProvider`, `FileImporter`, `ExportTarget`, `NoteDeleter`, `DialogEntry` (and `TreeDecorator` in `@nox/query`) keep today's shapes. `AgentTool` is gone: agent tools are commands (§7.1). `SettingsSectionSpec` gains `order: number`, so built-ins and extensions sort the same way instead of being spliced in before "storage".

### 6.2 Events instead of single-purpose hooks

`registerOnSaved` becomes one event among several. Typed by an open interface:

```ts
export interface CoreEvents {
  "notes.saved": { ids: NoteId[] };
  "notes.changed": {
    upserts: NoteId[];
    removed: NoteId[];
    origin: "user" | "sync" | "agent";
  };
  "library.loaded": {};
  "library.reloaded": {};
  "space.switched": { from: string; to: string };
  "tab.opened": { key: TabKey };
}
ext.on("notes.saved", ({ ids }) => git.scheduleCommit());
```

Events are for _reacting_; anything that can _change the outcome_ stays a point (deleters, importers).

### 6.3 Extension definition and context

```ts
export type Extension = {
  id: string; // also the owner of its properties, its channel and command prefix
  name: string;
  description?: string;
  defaultEnabled?: boolean;
  /** Always on and not listed in Settings › Extensions (built-in property types, note kinds). */
  locked?: boolean;
  /** Ids of extensions this one needs active (activation order + disable cascade). */
  requires?: string[];
  activate: (ext: ExtensionContext) => void;
};

export type ExtensionContext = {
  id: string;
  contribute: <T>(point: ExtensionPoint<T>, item: T) => Disposer;
  on: <E extends keyof CoreEvents>(
    event: E,
    fn: (payload: CoreEvents[E]) => void,
  ) => Disposer;
  /** Any disposer (an effect, a timer, a package-owned registration). */
  track: (dispose: Disposer) => Disposer;
  /** Typed access to the app's services (§6.4). A package's own service is there once its extension is active. */
  services: Services;
  /** Offer a service under a name a package added to `Services` (canvas, agent, query…); removed on disable. */
  provide: <N extends keyof Services>(
    name: N,
    service: Services[N],
  ) => Disposer;
  /** Per-extension preferences, namespaced under its id. */
  preferences: PreferenceStore;
  /** Calls into this extension's main-process half (today's extensionBridge). */
  main: ExtensionBridge;
  log: Logger;
};
```

Lifecycle stays as today (a Solid root per activation, disposers in reverse, enable/disable from Settings), plus `requires`.

### 6.4 Services: the narrow app API, split by domain

`ExtensionApp` (one 25-member object typed through `Register`) becomes a set of services. Core defines the interfaces; `@nox/store` implements them (`createAppServices`); packages add their own by augmentation. Components and commands read them with `useServices()` / `ext.services`; there is no app-wide store object and no `useApp()`.

Services the app provides before any extension activates are non-optional in `useServices()`: core lists them in the open `AppProvidedServices` interface (packages add theirs by augmentation) and `CoreProvidedServices` derives from it. Services from optional extensions (`agent`, ...) stay optional.

```ts
export interface Services {
  notes: NoteService;
  properties: PropertyCatalog;
  propertyActions: PropertyActions; // create/save/delete a property, set a value, add an option
  spaces: SpacesService;
  commands: CommandService;
  keybindings: KeybindingOverrides;
  ui: UiService;
  library: LibraryService;
  overview: OverviewService;       // All notes: filter and results
  extensions: ExtensionsService;   // which extensions exist and which are on
  chat: ChatService;               // base in core, rest added by @nox/agent
  aiIndex: AiIndexService;
  sidebar: SidebarService;         // base in core, rest added by @nox/sidebar
}
// @nox/canvas augments:      canvas: CanvasService   (active scene, api, change/flush, export, import)
// @nox/properties augments:  tags: TagService
// @nox/query augments:       savedQueries: SavedQueriesService
// @nox/agent augments:       agent: AgentService     (optional)
```

`chat` and `sidebar` are declared by interface merging: core declares the few members that packages below the owner use, and the owning package adds the rest in its `augment.ts`. That lets, for example, interactive send a prompt without importing the agent. The members of each service are in the interfaces in `packages/nox-core/src/extensions/services.ts` and `packages/nox-core/src/spaces/types.ts`; the main ones of `NoteService`:

```ts
export type NoteService = {
  all; byId; get; latest;             // read: reactive, by id, untracked with unflushed writes
  create; createAndOpen; createFromTemplate; createTagged; rename;
  update;                             // origin "user" takes the editor's fast path (keeps a preview tab)
  setProperty;                        // refuses readonly and hidden properties
  remove(id, { ask });                // ask: confirm first
  removeTagged; removeEmpty;
  commit(next, origin);               // bulk (sync)
  saved; saveStatus; lastOpened; openedBucket; today;
};
```

Core types everything itself: `Register` only holds the app's bridge and extension list, and `@nox/store` is the default implementation of `Services` (`createAppServices` returns them; there is no store object). `PreviewContext`/`usePreviewApp` remain for the interactive sandbox's small `PreviewApp` type (`notesById`, `appearance`, `open`).

### 6.5 Main-process half

Unchanged in spirit (`defineMainExtension`, `ext.handle`, `ext.emit`, `queued`, `beforeQuit`), but `MainExtensionContext.library` is typed by a core-defined `LibraryAdapter` interface instead of `ReturnType<typeof createLibrary>`:

```ts
export type LibraryAdapter = {
  root: string;
  readNote: (id: NoteId) => Promise<Note | undefined>;
  writeNotes: (changes: { upserts: Note[]; removed: NoteId[] }) => Promise<void>;
  readSpaces: () => Promise<SpacesState>;   writeSpaces: (s: SpacesState) => Promise<void>;
  readProperties: () => Promise<PropertyConfig>; writeProperties: (c: PropertyConfig) => Promise<void>;
  files: { list(dir: string): Promise<string[]>; read(p: string): Promise<Uint8Array>; ... };
};
```

---

## 7. Commands, keybindings, context

Today: `SHORTCUT_DEFINITIONS` (a static list with categories and a human-readable `when`), `LayoutCommand` (store-owned, with fixed `commandGroups`), a hard-coded `switch` in `shortcuts.ts`, and commands and shortcuts linked only by matching ids. Concept: three independent, abstract layers, like VS Code.

### 7.1 Commands: what can be done

```ts
/** Command id → argument type. Packages augment it for typed `execute`. */
export interface CommandArgs {
  "workbench.palette": void;
  "notes.new": { kind: NoteKind };
  "tabs.switchTo": { index: number }; // ⌘1–9 becomes one command with an arg
}

export type CommandSpec<Id extends string = string> = {
  id: Id; // "git.sync", namespaced by owner
  title: string;
  category?: string; // free string; groups the palette ("Spaces")
  icon?: IconNode;
  /** Shown/runnable only when true (context expression, §7.3). */
  when?: string;
  /** Greyed out when false. */
  enabled?: string;
  /**
   * The arguments as a zod schema. Required for commands the agent may call;
   * the palette, keys and menus pass args as given.
   */
  args?: ZodObject;
  /**
   * Makes the command an agent tool. The agent lists every command with
   * `agent` set (and whose `when` holds) as an MCP tool named by its id.
   */
  agent?: {
    /** What the model reads to decide when to call it. */
    description: string;
    /** Past-tense step label in the chat, e.g. "Created note". */
    label: string;
    /** Arguments shown next to the label. */
    detail?: readonly string[];
  };
  /** The result goes back to the agent as the tool result; ignored elsewhere. */
  run: (
    args: Id extends keyof CommandArgs ? CommandArgs[Id] : unknown,
    ctx: CommandContext,
  ) => unknown;
  /** Sub-choices the palette lists after the title (today's `options`). */
  choices?: () => readonly CommandChoice[];
  /** Hidden from the palette (only keys/menus run it). */
  palette?: false;
};
export type CommandChoice = {
  title: string;
  args: unknown;
  icon?: IconNode;
  /** An option's look, drawn by its property's renderer (e.g. a tag command's tint). */
  look?: { property: PropertyId; option: string };
};

/** Who ran the command. Packages augment `CommandSources` (the agent adds its turn). */
export interface CommandSources {
  palette: {};
  key: { key: string };
  menu: { target: unknown };
  api: {};
}
export type CommandContext = {
  [S in keyof CommandSources]: { source: S } & CommandSources[S];
}[keyof CommandSources];
// @nox/agent augments:
//   agent: { afterTurn(task): void; touch(noteId): void; note(id?): Note; chatId: string }

export type CommandService = {
  all: Accessor<readonly CommandSpec[]>;
  execute: <Id extends keyof CommandArgs>(
    id: Id,
    args?: CommandArgs[Id],
  ) => Promise<void>;
  isEnabled: (id: string) => boolean;
};
```

Dynamic commands (one per space, one per tag) are `choices` of one command, not separate registrations — so the registry is static per extension and the palette stays fast.

**Commands and agent tools are one system** (decision Q7). There is no
separate `agentTools` point: a tool is a command with `args` and `agent`
set. The agent's `run_command` disappears, since every agent-callable
command already is a tool; the model sees the same `when` rules as the user,
so a tool that needs an open canvas is only offered while one is open. A
command that only the agent should see sets `palette: false`; one that the
agent must not call simply leaves out `agent`.

### 7.2 Keybindings: which keys run a command

```ts
export type KeybindingSpec = {
  key: string; // "Mod+Shift+J"; canonical combo syntax as today
  command: string;
  args?: unknown;
  when?: string;
  /** Lower wins later; user overrides beat everything. */
  weight?: "builtin" | "extension" | "user";
};

/** Persisted user overrides (replaces `Record<shortcutId, combo>`). */
export type KeybindingOverride =
  | { command: string; key: string; args?: unknown; when?: string } // add
  | { command: string; key: string; remove: true }; // unbind a default
```

The dispatcher in core: `keydown → combo → candidates for combo → first whose when is true → execute`. No feature knowledge: "leave ⌘[ to Excalidraw" becomes `when: "!canvasFocused"` on the binding; "blocked while a dialog is open" becomes a global `!modalOpen` guard. The shortcuts panel lists `keybindings × commands`, so it shows titles from the commands and needs no separate label/category list. Non-rebindable ranges (⌘1–9, ⌃Tab) are just bindings with `args`.

### 7.3 Context keys: when things apply

```ts
/** Context key → value type. Augmented by packages. */
export interface ContextKeys {
  modalOpen: boolean;
  paletteOpen: boolean;
  settingsOpen: boolean;
  inputFocused: boolean;
  activeTab: "note" | "page" | "none";
  activeNoteKind: NoteKind | undefined;
  activePage: PageId | undefined;
  spaceCount: number;
}
// @nox/canvas adds canvasFocused; @nox/agent adds agentRunning; …

export type ContextKeySpec<K extends keyof ContextKeys = keyof ContextKeys> = {
  key: K;
  value: Accessor<ContextKeys[K]>;
};

/** Tiny expression language: `a && !b`, `activeNoteKind == canvas`, `spaceCount > 1`. */
export function evaluateWhen(expression: string, keys: ContextReader): boolean;
```

Context keys are contributed like anything else (`points.contextKeys`); the same `when` strings drive the palette, keybindings and menus.

### 7.4 Menus: where commands show up

```ts
export type MenuId =
  | "note/context"
  | "tab/context"
  | "space/context"
  | "sidebar/new"
  | "titlebar"; // open: `string & {}`

export type MenuItemSpec = {
  menu: MenuId;
  command: string;
  args?: (target: unknown) => unknown; // the note/tab/branch the menu opened on
  group?: string; // separators between groups
  order?: number;
  when?: string;
};
```

`TreeAction`/`noteActions` of tree decorators become menu contributions to `note/context` and `tree/branch` (a menu id `@nox/query` adds; `MenuId` is an open string). → open question Q5 (menus may be phase 2).

---

## 8. Persistence contract

| File | Owner | Shape |
| --- | --- | --- |
| `notes/<id>.json` / `notes/<id>/node.json` | notes | **New format** (decision Q2): `{ version: 2, id, properties, ...data }`, the same shape as in memory. Interactive notes keep `index.jsx` and `assets/` via a storage hook in the main process. |
| `properties.json` | properties | `{ version: 3, properties: Property[] /* user-defined only, without `render`; core and extension ones come from code */, customTypes: CustomPropertyType[], hiddenOverviewTags, migrated }` |
| `spaces.json` | spaces | **New format**: `SpacesState` v2 (typed tab keys, `look`, `data` slots) |
| `preferences.json` | core | `Record<namespace, Json>`; extensions get their own namespace |

Loading follows `parse(raw) → migrate → validate`: files in the current format are parsed with zod; files in an older format are migrated once in memory by one pure function per file kind (`migrateNoteFile`, `migrateSpaces`, `migratePropertiesFile`, each with a fixture test), and the next save writes the new format. The library never writes an old format.

Canvas `elements` and `files` stay at the top level both in memory and on disk. The asset scanner continues to find references in `note.files` before Git prunes unused assets.

---

## 9. Migration plan

Each phase leaves the app working and typechecking.

1. **Extension point engine.** Add `defineExtensionPoint`, `ExtensionContext.contribute/on`, events. Re-express the existing 13 registries as points; keep `registerX` as thin aliases. Move derived properties onto points.
2. **Commands/keys/context/menus.** Add command registry, keybinding dispatcher, `when` evaluator, context keys and menus. Port `SHORTCUT_DEFINITIONS` + `shortcuts.ts` + `buildCommands` onto it, and turn every agent tool into a command (§7.1); store keeps building nothing but contributing.
3. **Property model.** Core gets the mechanism (`Property`, `PropertyTypeSpec`, registry, catalog); queries, sorting, search and trees move to the new `@nox/query`; the type logic from `model.ts`/`edit.ts`/`sorting.ts` and the built-in property definitions move into the new `@nox/property-types`, one file per type; drop `"automatic"`. `@nox/properties` keeps only the UI (panel, settings, badges).
4. **Note model into core.** Introduce `Note` and `NoteOf<K>` with top-level content fields (§3.1), hidden properties, `PropertyTypes` and the kind registry. Write the new note file format; old files are migrated on load (§8). Dissolve `@nox/notes`. (Largest phase: ~88 files import `@nox/notes`; good fit for parallel Sonnet subagents split by package.)
5. **Spaces into core.** `TabRef/TabKey`, pages point, history, `SpacesService`; theme data → sidebar.
6. **Services.** Replace `ExtensionApp` and `Register` with `Services`; extensions move to `ext.services.*`. **Done:** the store object, `useApp`, `AppContext`, the `agentHost` and `workbench` services are gone.
7. **Disk format.** Done inside phases 3–5: each phase writes its file in the new format and migrates old files on load (§8).

---

## 10. Decisions and open questions

Decided (2026-12-15):

- **Q1 — Name:** keep **`Note`** (types, services, events, points use "note").
- **Q2 — Disk format:** files on disk use the new format too (§8); old files are migrated on load. (Revised 2026-12-15; was "in memory only".)
- **Q3 — Kinds:** canvas, markdown and interactive are built-ins (`locked`), using the same `noteKinds` point.
- **Q4 — Query operators:** yes, `queryPoints.operators` in `@nox/query` (§4.4).
- **Q5 — Menus:** phase 2, together with commands.
- **Q6 — Property types:** registered (`PropertyTypeSpec`), extensions can add them.
- **Q7 — Agent tools:** commands and agent tools are one system (§7.1).
- **Q11 (part):** `owner` and `icon` are fields on `Property`.

Open:

- **Q8 — Hidden properties in queries:** should `has:conflict` / `kind:canvas` work (proposed), or should hidden properties be invisible to queries too?
- **Q9 — Last opened:** keep `opened` derived (proposed: opening a note doesn't dirty it or create a Git change), or store it on the note like `modified`?
- **Q10 — Interactive meta:** move `description` and `permissions` into properties as in §3.2, or keep both in `note.meta`?
- **Q11 — Card visibility and copying:** where do "show on card / hide when empty" and "copy to new notes" live: a per-view settings record (cards, panel), or optional fields on `Property`? And is the copy rule derived (editable properties copy, except `title`) or set per property? (Recommend: view settings record; derived copy rule.)
