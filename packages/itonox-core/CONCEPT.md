# @itonox/core — refactor concept

Status: **draft for review** (2026-12-15). Nothing here is implemented yet.

## 1. Goal

`@itonox/core` becomes the one package that defines **what the app is made of** and **every place a package or extension can plug in**:

| Core owns | Core does not own |
| --- | --- |
| The node model (`Node`, kinds, conflict copies, templates) | How a kind is edited or rendered (canvas, workspace, interactive) |
| The property model (properties, types, values, catalog) | Property UI (editor, badges, settings) → `@itonox/properties` |
| Spaces (spaces, tabs, pinned, essentials, history) | Sidebar, tab strip, theme editor UI → `@itonox/sidebar` |
|  | Queries: the query language, saved-query folders, grouping, trees → `@itonox/query` (§4.4) |
| Commands, keybindings, context keys, menus | The palette and shortcuts panel UI |
| Extension points, the extension lifecycle, services, events | Any concrete feature (Git, OneNote, PDF, agent, AI index) |
| The persistence contract (what the library must store) | The Node/Electron implementation → `@itonox/library` |

Principles:

1. **Core is abstract.** No Excalidraw, no Electron, no component code, no feature names. Its only runtime dependency is `solid-js` (signals) and `zod` (schemas). Types such as `Component` are imported as types.
2. **Everything that varies is a contribution.** Built-ins use the same extension points as extensions (`canvas`, `markdown`, the "Appearance" settings section, "New canvas"…). No `builtinSettingsSections`, no `SHORTCUT_DEFINITIONS`, no `isPageTab`.
3. **Pure data + transitions, one reactive holder.** Every domain is split into plain types, pure functions (testable without Solid), and one _service_ that holds the signal and persists it.
4. **Typed by augmentation, not by `any`.** Kinds, extension data, services, context keys and command arguments are open interfaces other packages extend with `declare module "@itonox/core"`. This replaces the `Register { store }` trick: core no longer needs the store's type at all.

## 2. Layout after the refactor

```
packages/itonox-core/src/
  index.ts
  reactive/        registry.ts (createRegistry, Disposer), events.ts
  nodes/           types.ts, kinds.ts, node.ts (newNode, withProperty…), conflict.ts, templates.ts
  properties/      types.ts, catalog.ts, values.ts   (no built-in types or properties, no queries)
  spaces/          types.ts, transitions.ts, history.ts, pages.ts, load.ts
  commands/        types.ts, registry.ts, context.ts, keybindings.ts, keys.ts (combo parsing), menus.ts
  extensions/      points.ts (the catalog of every extension point), extension.ts, services.ts, main.ts
  storage/         contract.ts (LibraryAdapter, PreferenceStore), session.ts
  platform.ts, log.ts
```

Moves _into_ core: the Note model from `@itonox/notes`, the property model from `@itonox/properties` (`model.ts`, `types.ts`), the `LayoutCommand` type and the generic part of `commands.ts` from the store.

Moves _out of_ core: `spaceThemes`/`randomSpaceTheme`/tint math → `@itonox/sidebar`; `ActiveScene`, `CanvasElementSkeletons`, `insertCanvasElements` → `@itonox/canvas` (as a service, §6.4); `settingsSections.ts` built-ins → contributed by the app; the hard-coded handler switch in `shortcuts.ts` → commands.

Moves to the new `@itonox/query`: `query.ts`, `tagQuery.ts`, `sorting.ts`, `timeTags.ts`, `noteSearch.ts`, `fuzzySearch.ts` from `@itonox/properties`, `treeDecorators.ts` from `@itonox/sidebar`, and saved queries from spaces.

`@itonox/notes` dissolves: chat types (`Conversation`, `ChatMessage`, `AgentStep`) → `@itonox/agent`; AI index helpers → `@itonox/agent`; interactive types → `@itonox/interactive`; `elementText`/drawing helpers → `@itonox/canvas`.

### Dependency direction

```
@itonox/ui
    ↑
@itonox/core            (types + pure logic + registries; no feature imports)
    ↑
property-types · query · canvas · workspace · interactive · properties(UI) · sidebar · agent · library
extensions/git · onenote · pdf
    ↑
@itonox/store           (implements the core services; wires contributions)
    ↑
apps/nox                (shell: lists extensions + built-in contributions)
```

Core never imports a sibling. Today it imports `@itonox/library` (for `MainLibrary`) and Excalidraw types; both go away.

---

## 3. Nodes

### 3.1 The node

A node is an id, its properties, and its data. Everything that isn't the content itself (title, kind, dates, conflict info, sync links) is a property; the ones users shouldn't see or edit are **hidden properties** (§4.1).

```ts
export type NodeId = string;

export type Node<D = unknown> = {
  id: NodeId;
  /** Every fact about the node, by property id: visible, read-only and hidden ones (§4). */
  properties: PropertyValues;
  /** The content. Opaque to core; only the node's kind reads and writes it. */
  data: D;
};
```

`data` is generic. Core never looks inside it; the kind (a hidden property) says how to read it, and the kind's package supplies the type by augmentation:

```ts
/** Kind → data type. Packages that add a kind augment this interface. */
export interface NodeKinds {}
// @itonox/canvas:      canvas:      { elements: readonly ExcalidrawElement[]; files: BinaryFiles }
// @itonox/workspace:   markdown:    { text: string }
// @itonox/interactive: interactive: { source: string; meta: InteractiveMeta; assets?: string[] }

export type NodeKind = keyof NodeKinds & string;
export type NodeOf<K extends NodeKind> = Node<NodeKinds[K]>;

/** Narrows a node to its kind, so `node.data` is typed. */
export function isKind<K extends NodeKind>(
  node: Node,
  kind: K,
): node is NodeOf<K>;
```

Typical code:

```ts
if (isKind(node, "canvas")) node.data.elements; // typed
prop(node, "title"); // string
prop(node, "onenote:link")?.pageId; // OneNoteLink, typed by the extension
```

### 3.2 Where today's `Note` fields go

| Today (`Note`) | Concept | Property access |
| --- | --- | --- |
| `id` | `id` | — |
| `title` | property `title` | visible, user-editable |
| `kind` | property `kind` | read-only, shown as "Type" (replaces the derived `type` property) |
| `creationDate` (day key) | property `created` (epoch ms) | read-only; the day key is derived |
| `updated` | property `modified` (epoch ms) | read-only; set by the node service on every change |
| `properties` | `properties` | — |
| `markdown` / `elements` + `files` / `interactive` | `data`, typed by kind | — |
| `oneNote: OneNoteLink` | property `onenote:link` | hidden, owner `onenote` |
| `conflict: { of, source, at, summary }` | property `conflict` | hidden, owner `core` (§3.4) |
| `interactive.meta.description` | property `description` | the same property the AI indexer writes |
| `interactive.meta.permissions` | property `interactive:permissions` | hidden, owner `interactive` |
| `blocks`, `interactive.state` (legacy) | dropped; read once by the load migration | — |
| `activityTab`, `claudeTab` stubs | gone; pages aren't nodes (§5.3) | — |

Result: core's node type has no feature names at all, Git/PDF/OneNote attach data the same way (a hidden property each), and anything stored on a node is readable by every package that reads properties (so the query package can match `kind:canvas`, `has:conflict`) and travels through the same save, sync and conflict code.

### 3.3 Node kinds (extension point)

```ts
export type NodeKindSpec<K extends NodeKind = NodeKind> = {
  kind: K;
  label: string; // "Canvas"
  untitled: string; // "Untitled canvas"
  icon: IconNode;
  /** Data of a new, empty node. */
  create: () => NodeKinds[K];
  /** Data for a copy (duplicate, new from template). Default: structuredClone. */
  copy?: (data: NodeKinds[K]) => NodeKinds[K];
  /** Validate/repair data read from disk (untrusted). */
  parse: (raw: unknown) => NodeKinds[K];
  /** Plain text for search, previews, AI indexing and fingerprints. */
  text: (data: NodeKinds[K]) => string;
  /** One-line preview for cards; defaults to the first line of `text`. */
  preview?: (data: NodeKinds[K]) => string;
  /** Shows the node in a tab. */
  view: Component<{ node: NodeOf<K>; active: boolean }>;
  /** Optional: finer search hits (an element to focus…). */
  search?: (data: NodeKinds[K], query: string) => SearchHit[];
};
export type SearchHit = { ref: string; text: string };
```

`noteKinds`, `noteKindLabels`, `untitledTitles`, `preview()`, `noteSource()` and `elementSearchText` all read from the kind registry instead of switches. A node whose `kind` has no registered spec (an extension turned off) still loads, saves and syncs untouched; it just shows a "can't open" view.

### 3.4 Conflict copies (one model for Git and OneNote)

The hidden `conflict` property holds:

```ts
export type ConflictInfo = {
  of: NodeId; // the node this copy was split from
  source: string; // sync provider id: "git", "onenote"
  at: number;
  summary?: string;
};
```

Core owns making a copy (`splitConflict(node, source)`), the banner, and the generic actions _Keep this_, _Keep other_, _Keep both_. Sources add buttons via the `conflictActions` point (§6.1).

### 3.5 Templates

Built-in, as decided: a template is any node with the `template` property. `nodeFromTemplate(template)` copies `data` through the kind's `copy`, and copies only properties marked to copy (Q11). That excludes `title`, `created`, `modified`, `template`, `conflict`, the AI fields, `state/*` and every sync link, without a hard-coded key list.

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
};

export type PropertyRenderProps = {
  node: Node;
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

What used to be extra fields on a definition moves into the **type**: `options` (select, multi-select), `itemType` (list, now `item`). Whatever isn't type-specific (`icon`, card visibility, "copy to new notes") → open question Q11.

#### Property types (extension point)

A type is no longer a closed string union; it is registered like a node kind, so a package can add one ("person", "relation", "rating"):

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

Core defines only the _mechanism_: `PropertyTypeSpec`, `definePropertyType`, the registry, and `PropertyType` derived from `PropertyTypeConfigs`. It contains **no type**, not even "text". The built-in types are ordinary contributions in their own package, **`@itonox/property-types`**, one file per type, each holding its config schema, logic, renderer and its own augmentation:

```
packages/itonox-property-types/src/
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

// @itonox/property-types/src/select.ts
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
declare module "@itonox/core" {
  interface PropertyTypeConfigs {
    select: z.infer<typeof select.config>; // { options: PropertyOption[] }
  }
}

// @itonox/property-types/src/index.ts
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

declare module "@itonox/core" {
  interface PropertyTypeConfigs {
    rating: z.infer<typeof rating.config>; // { max: number }
  }
}

ext.contribute(points.propertyTypes, rating);
// now valid everywhere: { id: "rating", max: 5 } is a PropertyType
```

#### Custom types

"date" is not special: it is one file in `@itonox/property-types`, written the same way any new type is. That file is the template for a custom type:

```ts
// @itonox/property-types/src/date.ts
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
declare module "@itonox/core" {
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
declare module "@itonox/core" {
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

**Looks belong to the renderer.** Core has no colors or icons for options: an option is an id and a name, plus an opaque `look`. The renderer decides what a look is and how it shows. `@itonox/properties` renders select and multi-select options as today's tags, with `look = { color: TagColor, icon: TagIcon }`. It owns the palettes (`tagHues`, `tagIcons`), validates the look it reads, and offers the color/icon picker. Another renderer could ignore `look` or store something else in it (an emoji, an image id). Core stays free of Tailwind class names, and `ColorToken`/`IconToken` are gone.

**Typed values by augmentation.** Hidden properties carry structured values, so their types are declared where they're owned:

```ts
/** Property id → value type. Core and extensions augment it. */
export interface PropertyTypes {
  title: string;
  kind: NodeKind;
  created: number;
  modified: number;
  tags: string[];
  path: string;
  conflict: ConflictInfo;
}
// @itonox/ext-onenote: "onenote:link": OneNoteLink

export type ValueOf<Id extends string> = Id extends keyof PropertyTypes
  ? PropertyTypes[Id]
  : PropertyValue;

export function prop<Id extends string>(
  node: Node,
  id: Id,
): ValueOf<Id> | undefined;
export function withProp<Id extends string>(
  node: Node,
  id: Id,
  value: ValueOf<Id> | undefined,
): Node;
```

**Write rule.** `NodeService.setProperty` (the path the UI and the agent's `set_property` take) refuses readonly and hidden properties. Owners write them through `withProp` inside `nodes.update`, which is also what core does for `modified`.

### 4.2 Stored and derived properties

Every property above is **stored**: its value lives in `node.properties` and is saved, synced and conflict-merged with the node. Besides those, packages can contribute **derived** properties whose value is computed when read and never saved:

```ts
export type PropertyContribution =
  /** Stored: the definition is registered, values live on nodes. */
  | {
      property: Omit<Property, "owner" | "render"> &
        Partial<Pick<Property, "render">>;
      stored: true;
    }
  /** Derived: computed from the node (or from outside it, e.g. spaces). */
  | {
      property: Omit<Property, "owner" | "render" | "access"> &
        Partial<Pick<Property, "render">> & { access?: "readonly" | "hidden" };
      read: (node: Node) => PropertyValue | undefined;
    };
// Stored "json" properties may add `validate: ZodType` to check values read from disk.

/** The catalog as everything reads it. */
export type PropertyEntry = {
  property: Property;
  read?: (node: Node) => PropertyValue | undefined; // set for derived ones
};
```

Examples of derived properties: `attachments` and `last-activity` (canvas), `ai-status` (agent), `essential` and `pinned-in` (spaces), `opened` (last-opened map, kept off the node so opening a note doesn't dirty it), and OneNote's `onenote-path`, `onenote-notebook`, `onenote-sync-status`, which now read from the hidden `onenote:link` property instead of a typed `Note` field.

This replaces `registerDerivedProperty` with its `computed | managed | virtual` sources and the special `"automatic"` type.

The catalog service (§6.4) merges user-defined definitions from `properties.json` with contributed ones, resolves key collisions (the `system-` prefix logic that exists today) and exposes:

```ts
export type PropertyCatalog = {
  all: Accessor<readonly PropertyEntry[]>;
  /** Without hidden ones: what the panel, cards, settings and suggestions list. */
  visible: Accessor<readonly PropertyEntry[]>;
  get: (id: PropertyId) => PropertyEntry | undefined; // tracks just that id
  resolve: (idKeyOrName: string) => PropertyEntry | undefined;
  read: <Id extends string>(node: Node, id: Id) => ValueOf<Id> | undefined;
  // user-defined properties only; core- and extension-owned ones refuse
  define: (property: Pick<Property, "name" | "type">) => Property;
  redefine: (property: Property) => void; // rename, change type (converts values)
  remove: (id: PropertyId) => void;
  addOption: (id: PropertyId, name: string) => PropertyOption;
};
```

### 4.3 Built-in properties (also outside core)

Same rule as the types: the built-in _properties_ are contributed by `@itonox/property-types` (in `properties.ts`), not declared in core. Core only relies on a few **ids** and their **value types**, through `PropertyTypes` (`title: string`, `kind: NodeKind`, `created`/`modified: number`, `conflict: ConflictInfo`): the node service sets `kind`, `created` and `modified`; conflicts and templates read `conflict` and `template`. Core never needs to know which property _type_ renders them.

| id | type | access | stored / derived |
| --- | --- | --- | --- |
| `title` | text | editable | stored, not copied to new notes |
| `tags` | multi-select | editable | stored |
| `path` | text | editable | stored (what `@itonox/query` nests trees by) |
| `template` | checkbox | editable | stored, not copied to new notes |
| `read-only` | checkbox | editable | stored |
| `kind` | select ("Type") | readonly | stored; options from the kind registry |
| `created`, `modified` | datetime | readonly | stored, not copied to new notes |
| `conflict` | json | hidden | stored, not copied to new notes |
| `opened` | datetime | readonly | derived (last-opened map) |
| `essential`, `pinned-in` | checkbox / list | readonly | derived (spaces) |

AI fields (`summary`, `description`, `terms`, `ai-status`), `attachments` and `last-activity` move out to the packages that own them (agent, canvas) and are contributed like any extension property.

### 4.4 Queries live outside core

Core has no query language, no saved queries, no grouping and no trees. All of it moves to a new package, **`@itonox/query`**, which is an ordinary consumer of core: it reads nodes and properties through the catalog, uses the types' `parse`/`compare`/`toText`, follows `isTypeOf` for built-on types, and stores its folders on spaces through a space data slot (§5.1).

What it needs from core is only:

| From core | Used for |
| --- | --- |
| `PropertyCatalog.resolve` / `read` / `visible` | `priority:>3`, `has:x`, suggestions |
| `PropertyTypeSpec.parse` / `compare` / `toText`, `isTypeOf` | comparing values, `date` buckets also on `deadline` |
| `Space.data` slot (§5.1) | saved-query folders per space |
| `ExtensionPoint` mechanism (§6.1) | its own points: default queries, tree decorators, query words |

What it owns (the data structures, moved as they were):

```ts
// @itonox/query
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
  node: Node,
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
  nodes: NodeId[];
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
};

declare module "@itonox/core" {
  interface SpaceData {
    query: { folders: SavedQuery[] };
  }
}
```

The words for the built-in types (`today`, `this-week` for dates…) are contributed by `@itonox/query` itself; an extension type that wants query words contributes to `queryPoints.words`. The sidebar, the All-notes filter, the agent's `find_notes` and the OneNote tree all import `@itonox/query`.

---

## 5. Spaces

### 5.1 Data

```ts
/** What a tab shows. Serialized as `node:<id>` / `page:<id>`. */
export type TabRef =
  | { type: "node"; id: NodeId }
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

/** Owner → per-space data. Packages augment it (`@itonox/query` adds `query`). */
export interface SpaceData {}

export type SpaceLook = {
  theme: string; // palette name, owned by @itonox/sidebar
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

Changes vs today: tabs carry a type (no more `itonox:` id prefixes and `isPageTab`), pinned/essentials can hold pages too (pin Claude), saved queries leave the space type for a `data.query` slot owned by `@itonox/query`, and theme data is opaque to core.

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

`app.tab(key)` resolves a node tab through the kind registry's `view` and a page tab through the page registry. `Tab` objects are cached by key, as today.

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

Core's own points are declared in **one file**, `extensions/points.ts`. A package that is itself extensible (like `@itonox/query`) declares its points with the same `defineExtensionPoint`, so extensions use one `ext.contribute` for all of them:

```ts
export const points = {
  // nodes
  nodeKinds: defineExtensionPoint<NodeKindSpec>("nodeKinds"),
  nodeBanners: defineExtensionPoint<Component<{ node: Node }>>("nodeBanners"),
  nodeDeleters: defineExtensionPoint<NodeDeleter>("nodeDeleters"),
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
  // agent
  agentTools: defineExtensionPoint<AgentTool>("agentTools"),
} as const;
```

`SyncProvider`, `FileImporter`, `ExportTarget`, `NodeDeleter`, `AgentTool`, `DialogEntry` (and `TreeDecorator` in `@itonox/query`) keep today's shapes (with `Note` → `Node`). `SettingsSectionSpec` gains `order: number`, so built-ins and extensions sort the same way instead of being spliced in before "storage".

### 6.2 Events instead of single-purpose hooks

`registerOnSaved` becomes one event among several. Typed by an open interface:

```ts
export interface CoreEvents {
  "nodes.saved": { ids: NodeId[] };
  "nodes.changed": {
    upserts: NodeId[];
    removed: NodeId[];
    origin: "user" | "sync" | "agent";
  };
  "library.loaded": {};
  "library.reloaded": {};
  "space.switched": { from: string; to: string };
  "tab.opened": { key: TabKey };
}
ext.on("nodes.saved", ({ ids }) => git.scheduleCommit());
```

Events are for _reacting_; anything that can _change the outcome_ stays a point (deleters, importers).

### 6.3 Extension definition and context

```ts
export type Extension = {
  id: string; // also its NodeData / channel / command prefix
  name: string;
  description?: string;
  defaultEnabled?: boolean;
  /** Always on and not listed in Settings › Extensions (built-in property types, node kinds). */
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

`ExtensionApp` (one 25-member object typed through `Register`) becomes a set of services. Core defines the interfaces; the store implements them; packages add their own by augmentation:

```ts
export interface Services {
  nodes: NodeService;
  properties: PropertyCatalog;
  spaces: SpacesService;
  commands: CommandService;
  ui: UiService;
  library: LibraryService;
}
// @itonox/canvas augments:  canvas: CanvasService   (activeScene, insertElements, reload, view)
// @itonox/agent augments:   agent: AgentService

export type NodeService = {
  all: Accessor<readonly Node[]>;
  byId: Accessor<ReadonlyMap<NodeId, Node>>;
  get: (id: NodeId) => Node | undefined;
  latest: () => readonly Node[]; // untracked, includes unflushed writes
  create: <K extends NodeKind>(kind: K, init?: Partial<Node<K>>) => Node<K>;
  update: (
    id: NodeId,
    change: (node: Node) => Node,
    origin?: ChangeOrigin,
  ) => void;
  setProperty: (
    id: NodeId,
    prop: PropertyId,
    value: PropertyValue | undefined,
  ) => boolean;
  remove: (id: NodeId, opts?: { ask?: boolean }) => void;
  commit: (next: readonly Node[], origin: ChangeOrigin) => void; // bulk (sync)
  saved: () => Promise<boolean>;
};

export type UiService = {
  ask: (form: Form) => void; // one Form type (today there are two)
  message: (text: string) => void;
  openSettings: (section?: string) => void;
  closeSettings: () => void;
  settingsOpen: Accessor<boolean>;
};

export type LibraryService = {
  ready: Accessor<boolean>;
  busy: Accessor<boolean>;
  withLock: <T>(task: () => Promise<T>) => Promise<T | undefined>;
  reload: () => Promise<void>;
};
```

This is what removes core's need for `Register`/`AppStore`: core types everything itself, and `@itonox/store` becomes "the default implementation of `Services`".

### 6.5 Main-process half

Unchanged in spirit (`defineMainExtension`, `ext.handle`, `ext.emit`, `queued`, `beforeQuit`), but `MainExtensionContext.library` is typed by a core-defined `LibraryAdapter` interface instead of `ReturnType<typeof createLibrary>`:

```ts
export type LibraryAdapter = {
  root: string;
  readNode: (id: NodeId) => Promise<Node | undefined>;
  writeNodes: (changes: { upserts: Node[]; removed: NodeId[] }) => Promise<void>;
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
  "nodes.new": { kind: NodeKind };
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
  run: (
    args: Id extends keyof CommandArgs ? CommandArgs[Id] : unknown,
  ) => void | Promise<void>;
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
  activeTab: "node" | "page" | "none";
  activeNodeKind: NodeKind | undefined;
  activePage: PageId | undefined;
  spaceCount: number;
}
// @itonox/canvas adds canvasFocused; @itonox/agent adds agentRunning; …

export type ContextKeySpec<K extends keyof ContextKeys = keyof ContextKeys> = {
  key: K;
  value: Accessor<ContextKeys[K]>;
};

/** Tiny expression language: `a && !b`, `activeNodeKind == canvas`, `spaceCount > 1`. */
export function evaluateWhen(expression: string, keys: ContextReader): boolean;
```

Context keys are contributed like anything else (`points.contextKeys`); the same `when` strings drive the palette, keybindings and menus.

### 7.4 Menus: where commands show up

```ts
export type MenuId =
  | "node/context"
  | "tab/context"
  | "space/context"
  | "sidebar/new"
  | "titlebar"; // open: `string & {}`

export type MenuItemSpec = {
  menu: MenuId;
  command: string;
  args?: (target: unknown) => unknown; // the node/tab/branch the menu opened on
  group?: string; // separators between groups
  order?: number;
  when?: string;
};
```

`TreeAction`/`noteActions` of tree decorators become menu contributions to `node/context` and `tree/branch` (a menu id `@itonox/query` adds; `MenuId` is an open string). → open question Q5 (menus may be phase 2).

---

## 8. Persistence contract

| File | Owner | Shape |
| --- | --- | --- |
| `notes/<id>.json` / `notes/<id>/node.json` | nodes | `Node` minus `body` for folder kinds; kinds may store body files next to it (`index.jsx`, `assets/`) via a `NodeKindSpec.storage` hook in the main process |
| `properties.json` | properties | `{ version: 3, properties: Property[] /* user-defined only, without `render`; core and extension ones come from code */, customTypes: CustomPropertyType[], hiddenOverviewTags, migrated }` |
| `spaces.json` | spaces | `SpacesState` v2 |
| `preferences.json` | core | `Record<namespace, Json>`; extensions get their own namespace |

Load path: `parse(raw) → migrate(version) → validate`. One migration per file, run once, recorded in `properties.json.migrated` as today. The node file migration maps `markdown/elements/files/interactive/oneNote/creationDate` → `body/data/created`. → open question Q2 (whether to change files on disk now).

---

## 9. Migration plan

Each phase leaves the app working and typechecking.

1. **Extension point engine.** Add `defineExtensionPoint`, `ExtensionContext.contribute/on`, events. Re-express the existing 13 registries as points; keep `registerX` as thin aliases. Move derived properties onto points.
2. **Commands/keys/context.** Add command registry, keybinding dispatcher, `when` evaluator, context keys. Port `SHORTCUT_DEFINITIONS` + `shortcuts.ts` + `buildCommands` onto it; store keeps building nothing but contributing.
3. **Property model.** Core gets the mechanism (`Property`, `PropertyTypeSpec`, registry, catalog); queries, sorting, search and trees move to the new `@itonox/query`; the type logic from `model.ts`/`edit.ts`/`sorting.ts` and the built-in property definitions move into the new `@itonox/property-types`, one file per type; drop `"automatic"`. `@itonox/properties` keeps only the UI (panel, settings, badges).
4. **Node model into core.** Introduce `Node` with `body`/`data` as the in-memory shape, adapters at the library boundary; kind registry; dissolve `@itonox/notes`. (Largest phase: ~88 files import `@itonox/notes`; good fit for parallel Sonnet subagents split by package.)
5. **Spaces into core.** `TabRef/TabKey`, pages point, history, `SpacesService`; theme data → sidebar.
6. **Services.** Replace `ExtensionApp` and `Register` with `Services`; extensions move to `ext.services.*`.
7. **Disk format** (if Q2 = yes): node file v3 + spaces v2 migrations.

---

## 10. Open questions

- **Q1 — Name:** `Node` or keep `Note`? (Recommend `Node` in code, "note" in UI text.) note
- **Q2 — Disk format:** change node files to `body`/`data` now, or keep today's files and map only in memory? (Recommend: in-memory first, disk later; Git diffs of every note on first save are noisy.)
- **Q3 — Kinds as extensions:** should canvas/markdown/interactive be toggleable extensions, or always-on built-ins that just use the same point? (Recommend: built-ins, not toggleable.)
- **Q4 — Query operators:** should `@itonox/query` also let extensions add operators (`in:onenote`), or are contributed properties enough? (Recommend: skip until something needs it.)
- **Q5 — Menus:** do it in phase 2 with commands, or later?
- **Q6 — Property types:** settled by `PropertyTypeSpec`: types are registered, so extensions can add them.
- **Q7 — Agent tools:** keep as their own point, or make every command callable by the agent (with a zod schema for args) so `run_command` and agent tools merge?
- **Q11 — Extra property fields:** `Property` now has only id, name, key, type, render, access, owner. Where do `icon`, "show on card / hide when empty" and "copy to new notes" (templates, duplicate) live: back on `Property` as optional fields, in a per-view settings record (cards/panel), or derived from `access`/`owner`? (Recommend: `icon` on `Property`; card visibility in a view settings record, since it's a display choice per place; copy rule derived — editable properties copy, except `title`.)
