# @itonox/core — refactor concept

Status: **draft for review** (2026-12-15). Nothing here is implemented yet.

## 1. Goal

`@itonox/core` becomes the one package that defines **what the app is made of**
and **every place a package or extension can plug in**:

| Core owns | Core does not own |
|---|---|
| The node model (`Node`, kinds, conflict copies, templates) | How a kind is edited or rendered (canvas, workspace, interactive) |
| The property model (definitions, values, sources, catalog, queries, grouping, path trees) | Property UI (editor, badges, settings) → `@itonox/properties` |
| Spaces (spaces, tabs, pinned, essentials, saved queries, history) | Sidebar, tab strip, theme editor UI → `@itonox/sidebar` |
| Commands, keybindings, context keys, menus | The palette and shortcuts panel UI |
| Extension points, the extension lifecycle, services, events | Any concrete feature (Git, OneNote, PDF, agent, AI index) |
| The persistence contract (what the library must store) | The Node/Electron implementation → `@itonox/library` |

Principles:

1. **Core is abstract.** No Excalidraw, no Electron, no component code, no
   feature names. Its only runtime dependency is `solid-js` (signals) and `zod`
   (schemas). Types such as `Component` are imported as types.
2. **Everything that varies is a contribution.** Built-ins use the same
   extension points as extensions (`canvas`, `markdown`, the "Appearance"
   settings section, "New canvas"…). No `builtinSettingsSections`, no
   `SHORTCUT_DEFINITIONS`, no `isPageTab`.
3. **Pure data + transitions, one reactive holder.** Every domain is split into
   plain types, pure functions (testable without Solid), and one *service*
   that holds the signal and persists it.
4. **Typed by augmentation, not by `any`.** Kinds, extension data, services,
   context keys and command arguments are open interfaces other packages
   extend with `declare module "@itonox/core"`. This replaces the
   `Register { store }` trick: core no longer needs the store's type at all.

## 2. Layout after the refactor

```
packages/itonox-core/src/
  index.ts
  reactive/        registry.ts (createRegistry, Disposer), events.ts
  nodes/           types.ts, kinds.ts, node.ts (newNode, withProperty…), conflict.ts, templates.ts
  properties/      types.ts, catalog.ts, values.ts, query.ts, group.ts, tree.ts, builtins.ts
  spaces/          types.ts, transitions.ts, history.ts, pages.ts, load.ts
  commands/        types.ts, registry.ts, context.ts, keybindings.ts, keys.ts (combo parsing), menus.ts
  extensions/      points.ts (the catalog of every extension point), extension.ts, services.ts, main.ts
  storage/         contract.ts (LibraryAdapter, PreferenceStore), session.ts
  platform.ts, log.ts
```

Moves *into* core: the Note model from `@itonox/notes`, the property model
from `@itonox/properties` (`model.ts`, `query.ts`, `tagQuery.ts`, `sorting.ts`,
`timeTags.ts`, `types.ts`), `treeDecorators.ts` from `@itonox/sidebar`, the
`LayoutCommand` type and the generic part of `commands.ts` from the store.

Moves *out of* core: `spaceThemes`/`randomSpaceTheme`/tint math → `@itonox/sidebar`;
`ActiveScene`, `CanvasElementSkeletons`, `insertCanvasElements` → `@itonox/canvas`
(as a service, §6.4); `settingsSections.ts` built-ins → contributed by the app;
the hard-coded handler switch in `shortcuts.ts` → commands.

`@itonox/notes` dissolves: chat types (`Conversation`, `ChatMessage`, `AgentStep`)
→ `@itonox/agent`; AI index helpers → `@itonox/agent`; interactive types →
`@itonox/interactive`; `elementText`/drawing helpers → `@itonox/canvas`.

### Dependency direction

```
@itonox/ui
    ↑
@itonox/core            (types + pure logic + registries; no feature imports)
    ↑
canvas · workspace · interactive · properties(UI) · sidebar · agent · library
extensions/git · onenote · pdf
    ↑
@itonox/store           (implements the core services; wires contributions)
    ↑
apps/nox                (shell: lists extensions + built-in contributions)
```

Core never imports a sibling. Today it imports `@itonox/library` (for
`MainLibrary`) and Excalidraw types; both go away.

---

## 3. Nodes

### 3.1 The node

```ts
export type NodeId = string;

/** Kind → body. Packages that add a kind augment this interface. */
export interface NodeKinds {}
// @itonox/canvas:      canvas:      { elements: readonly ExcalidrawElement[]; files: BinaryFiles }
// @itonox/workspace:   markdown:    { text: string }
// @itonox/interactive: interactive: { source: string; meta: InteractiveMeta; assets?: string[] }

export type NodeKind = keyof NodeKinds & string;

/** Extension-owned data on a node, by owner id. Augmented the same way. */
export interface NodeData {}
// @itonox/ext-onenote: onenote: OneNoteLink

export type Node<K extends NodeKind = NodeKind> = {
  id: NodeId;
  kind: K;
  title: string;
  /** Epoch ms. `created` replaces the `creationDate` day key (derive the key). */
  created: number;
  updated: number;
  /** Stored property values, by property id (§4). */
  properties: PropertyValues;
  /** What the kind stores. Only the kind's package reads it. */
  body: NodeKinds[K];
  /** Data owned by extensions (sync links…). Never read by core. */
  data?: { [Owner in keyof NodeData]?: NodeData[Owner] };
  /** Set on a conflict copy (§3.3). */
  conflict?: ConflictInfo;
};
```

What changes vs today's `Note`:

| Today | Concept | Why |
|---|---|---|
| `markdown`, `elements`, `files`, `interactive` all on every note | `body`, typed by `kind` | Core stops knowing about Excalidraw; a markdown note no longer carries `elements: []` |
| `oneNote?: OneNoteLink` | `data.onenote` | Core stops knowing about OneNote; Git/PDF get the same slot |
| `properties?` optional | `properties` always present (`{}`) | Removes `?.` everywhere |
| `creationDate` day string | `created` ms | One time field per fact; day keys derive |
| `blocks`, `interactive.state` (legacy) | dropped from the type; read only in the load-time migration | Per the "one clean migration" decision |
| `activityTab`, `claudeTab` Note-shaped stubs | gone; pages are not nodes (§5.3) | |

Name: the concept uses **Node** (matches `node.json`, "nodes" in your request).
If you'd rather keep `Note`, everything below works with a rename. → open question Q1.

### 3.2 Node kinds (extension point)

```ts
export type NodeKindSpec<K extends NodeKind = NodeKind> = {
  kind: K;
  label: string;                    // "Canvas"
  untitled: string;                 // "Untitled canvas"
  icon: IconNode;
  /** The body of a new node; `template` copies from a template node. */
  create: (template?: NodeKinds[K]) => NodeKinds[K];
  /** Plain text for search, previews, AI indexing and fingerprints. */
  text: (body: NodeKinds[K]) => string;
  /** One-line preview for cards; defaults to the first line of `text`. */
  preview?: (body: NodeKinds[K]) => string;
  /** Validate/repair a body read from disk (untrusted). */
  parse: (raw: unknown) => NodeKinds[K];
  /** Shows the node in a tab. */
  view: Component<NodeViewProps<K>>;
  /** Optional: other things search should match (an element id to focus…). */
  search?: (body: NodeKinds[K], query: string) => SearchHit[];
};
export type NodeViewProps<K extends NodeKind> = { node: Node<K>; active: boolean };
export type SearchHit = { ref: string; text: string };
```

`noteKinds`, `noteKindLabels`, `untitledTitles`, `preview()`, `noteSource()`,
`elementSearchText` and the `type` derived property all read from the kind
registry instead of switch statements.

### 3.3 Conflict copies (one model for Git and OneNote)

```ts
export type ConflictInfo = {
  /** The node this copy was split from. */
  of: NodeId;
  /** Who found the conflict: a sync provider id ("git", "onenote"). */
  source: string;
  at: number;
  summary?: string;
};
```

Core owns making a copy (`splitConflict(node, source)`), the banner, and the
generic actions *Keep this*, *Keep other*, *Keep both*. Sources add buttons via
the `conflictActions` point (§6.2). This is what exists today, just moved and
shared.

### 3.4 Templates

Built-in, as decided: a template is any node with the `template` property.
`nodeFromTemplate(template)` lives in core and calls the kind's
`create(template.body)`; it strips properties whose definition says
`copyToNew: false` (AI fields, `state/*`, `template` itself) instead of the
hard-coded key list.

---

## 4. Properties

### 4.1 Definitions

```ts
export type ScalarType = "text" | "number" | "date" | "checkbox" | "url";
export type PropertyType = ScalarType | "select" | "multi-select" | "list";
//  "array" → "list" (rename, same meaning). "automatic" disappears: Created,
//  Modified and Last opened become computed properties (§4.3).

export type Scalar = string | number | boolean;
export type PropertyValue = Scalar | Scalar[];
export type PropertyValues = Record<PropertyId, PropertyValue>;
export type PropertyId = string;

export type PropertyOption = {
  id: string;
  name: string;
  color?: ColorToken;               // was TagColor; core keeps it a string token
  icon?: IconToken;                 // was TagIcon
};

export type PropertyDefinition = {
  id: PropertyId;
  /** Stable query name; survives renames. */
  key: string;
  name: string;
  type: PropertyType;
  /** Item type of a "list". */
  itemType?: ScalarType;
  /** Choices of select / multi-select. */
  options?: PropertyOption[];
  icon?: IconToken;
  display?: {
    onCard?: boolean;
    hideWhenEmpty?: boolean;
  };
  /** Whether "new from template" and duplicate copy the value. Default true. */
  copyToNew?: boolean;
  /** Who defined it. Built-in and contributed ones can't be deleted or renamed. */
  origin: "user" | "builtin" | { contributedBy: string };
};
```

`ColorToken`/`IconToken` are plain strings in core; `@itonox/properties`
(UI) owns the palettes (`tagHues`, `tagIcons`) and validates them. Core stays
free of Tailwind class names.

### 4.2 Where a value comes from: providers

Today: stored definitions in `properties.json`, plus `registerDerivedProperty`
with `source: "computed" | "managed" | "virtual"`, plus the special
`"automatic"` type. Concept: **one definition, one provider**.

```ts
export type PropertyProvider =
  /** Stored in node.properties, edited by the user. Persisted in properties.json. */
  | { from: "stored" }
  /** Derived from the node itself (kind, attachments, created, modified). */
  | { from: "computed"; read: (node: Node) => PropertyValue | undefined }
  /** Read from extension data on the node (OneNote path, sync status). */
  | { from: "data"; owner: keyof NodeData; read: (node: Node) => PropertyValue | undefined }
  /** Looked up outside the node (spaces: essential, pinned-in; last opened). */
  | { from: "external"; read: (node: Node) => PropertyValue | undefined };

/** What a package contributes; stored ones come from properties.json instead. */
export type PropertyContribution = {
  definition: Omit<PropertyDefinition, "origin">;
  provider: Exclude<PropertyProvider, { from: "stored" }>;
  /** Optional write-back: makes a non-stored property editable (e.g. read-only → a OneNote flag). */
  write?: (node: Node, value: PropertyValue | undefined) => Node;
};

/** The catalog as everything reads it. */
export type PropertyEntry = { definition: PropertyDefinition; provider: PropertyProvider; writable: boolean };
```

The catalog service (§6.4) merges stored + contributed entries, resolves key
collisions (the `system-` prefix logic that exists today) and exposes:

```ts
export type PropertyCatalog = {
  all: Accessor<readonly PropertyEntry[]>;
  get: (id: PropertyId) => PropertyEntry | undefined;    // tracks just that id
  resolve: (idKeyOrName: string) => PropertyEntry | undefined;
  read: (node: Node, id: PropertyId) => PropertyValue | undefined;
  // writes (user-defined only; contributed ones refuse)
  define: (def: Omit<PropertyDefinition, "id" | "origin">) => PropertyDefinition;
  redefine: (def: PropertyDefinition) => void;           // rename, change type (converts values)
  remove: (id: PropertyId) => void;
  addOption: (id: PropertyId, name: string) => PropertyOption;
};
```

### 4.3 Built-in properties (contributed by core itself)

| id | type | provider |
|---|---|---|
| `tags` | multi-select | stored |
| `path` | text | stored (tree source, §4.5) |
| `template` | checkbox | stored, `copyToNew: false` |
| `read-only` | checkbox | stored |
| `type` | select | computed: `node.kind` (options from the kind registry) |
| `created`, `modified` | date | computed |
| `opened` | date | external (last-opened map) |
| `essential`, `pinned-in` | checkbox / list | external (spaces) |

AI fields (`summary`, `description`, `terms`, `ai-status`), `attachments` and
`last-activity` move out to the packages that own them (agent, canvas) and are
contributed like any extension property.

### 4.4 Queries

The query language stays (`tag`, `has:x`, `x:empty`, `x.length:>2`,
`priority:>3`, time buckets). It moves into core as a pure module:

```ts
export type Query = { source: string; terms: QueryTerm[] };   // parsed once, cached by source
export type QueryTerm =
  | { kind: "text"; text: string }
  | { kind: "tag"; tag: string; negate?: boolean }
  | { kind: "property"; term: PropertyTerm; negate?: boolean }
  | { kind: "time"; bucket: TimeBucket; field: "created" | "modified" | "opened" };

export function parseQuery(source: string, catalog: PropertyCatalog): Query;
export function matches(node: Node, query: Query, catalog: PropertyCatalog): boolean;
```

Extensions can add **query operators** (point `queryOperators`) instead of
deriving a property just to make it queryable: `{ prefix: "in:", match(node, arg) }`.
→ open question Q4 (maybe YAGNI).

### 4.5 Trees and grouping

```ts
export type SavedQuery = {
  id: string;                       // new: stable id, so renames don't lose state
  name: string;
  expression: string;
  /** How results are arranged. */
  layout:
    | { as: "list" }
    | { as: "groups"; by: PropertyId }
    | { as: "tree"; by: PropertyId };   // "path" by default; OneNote uses its own path property
};

export type TreeBranch = {
  key: string;                      // full path, unique in the tree
  label: string;
  depth: number;
  children: TreeBranch[];
  nodes: NodeId[];
  look?: BranchLook;                // from tree decorators
};
```

Tree decorators (OneNote: "this branch is a section, drop uploads there") move
from `@itonox/sidebar` into core as the `treeDecorators` point, since they
describe the data, not the sidebar.

---

## 5. Spaces

### 5.1 Data

```ts
/** What a tab shows. Serialized as `node:<id>` / `page:<id>`. */
export type TabRef =
  | { type: "node"; id: NodeId }
  | { type: "page"; id: PageId; state?: Json };     // state: e.g. which chat
export type TabKey = string;                         // the serialized form; what lists store

export type Space = {
  id: string;
  name: string;
  icon: IconToken;
  /** Opaque look; the sidebar package defines and validates it. */
  look: SpaceLook;
  tabs: TabKey[];                   // kept, in order
  preview: TabKey | null;           // replaced by the next single-click open
  pinned: TabKey[];                 // stay when closed
  queries: SavedQuery[];
  active: TabKey | null;            // null = All notes
};

export type SpaceLook = {
  theme: string;                    // palette name, owned by @itonox/sidebar
  appearance?: "auto" | "light" | "dark";
  custom?: Record<string, number>;  // gradient/grain knobs, validated by the sidebar
};

export type SpacesState = {
  version: 2;
  spaces: Space[];
  activeId: string;
  essentials: TabKey[];             // shared by every space
};
```

Changes vs today: tabs carry a type (no more `itonox:` id prefixes and
`isPageTab`), pinned/essentials can hold pages too (pin Claude), saved queries get
ids and a `layout`, and theme data is opaque to core.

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
push(h, from, to, limit), back(h), forward(h)
```

### 5.3 Pages (extension point)

Replaces the `tabComponents` option and the activity/Claude Note stubs from
your in-progress change.

```ts
export type PageSpec = {
  id: PageId;                       // "claude", "ai-activity"
  title: (state?: Json) => string;  // the Claude tab shows the first prompt
  icon: IconNode;
  view: Component<{ state?: Json; active: boolean }>;
  /** One instance per space (Claude), or many with different state. */
  singleton?: boolean;
};
```

A `Tab` (what the sidebar renders) is then resolved, not stored:

```ts
export type Tab = { key: TabKey; ref: TabRef; title: string; icon: IconNode; view: Component<{ active: boolean }> };
```

`app.tab(key)` resolves a node tab through the kind registry's `view` and a
page tab through the page registry. `Tab` objects are cached by key, as today.

### 5.4 The spaces service

```ts
export type SpacesService = {
  state: Accessor<SpacesState>;
  active: Accessor<Space>;
  activeTab: Accessor<Tab | undefined>;
  tabs: Accessor<Tab[]>; pinned: Accessor<Tab[]>; essentials: Accessor<Tab[]>;
  open: (ref: TabRef | null, opts?: { keep?: boolean; focus?: string }) => void;
  close: (key: TabKey) => void;
  keep, move, togglePin, toggleEssential, reopenClosed, back, forward,
  switchTo: (spaceId: string) => void;
  switchBy: (delta: number) => boolean;
  add, edit, remove, reorder,
  setQueries: (change: (q: SavedQuery[]) => SavedQuery[]) => void;
};
```

The store implements it with the pure functions above; it's the same code
that now sits in `store.ts` lines 350–620, moved.

---

## 6. Extension system

### 6.1 Extension points: one generic mechanism

Today: 13 hand-written registries in `extensions.ts`, plus 4 scattered in
other packages (`registerTreeDecorator`, `registerDefaultQuery`,
`registerDerivedProperty`, `registerShortcut`), plus a matching
`ext.registerX` wrapper for each. Concept:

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

All points are declared in **one file**, `extensions/points.ts`, so it is the
single map of where the app can be extended:

```ts
export const points = {
  // nodes
  nodeKinds:        defineExtensionPoint<NodeKindSpec>("nodeKinds"),
  nodeBanners:      defineExtensionPoint<Component<{ node: Node }>>("nodeBanners"),
  nodeDeleters:     defineExtensionPoint<NodeDeleter>("nodeDeleters"),
  conflictActions:  defineExtensionPoint<ConflictActionsEntry>("conflictActions"),
  importers:        defineExtensionPoint<FileImporter>("importers"),
  exporters:        defineExtensionPoint<ExportTarget>("exporters"),
  // properties & queries
  properties:       defineExtensionPoint<PropertyContribution>("properties"),
  defaultQueries:   defineExtensionPoint<SavedQuery>("defaultQueries"),
  treeDecorators:   defineExtensionPoint<TreeDecorator>("treeDecorators"),
  // workbench
  pages:            defineExtensionPoint<PageSpec>("pages"),
  commands:         defineExtensionPoint<CommandSpec>("commands"),
  keybindings:      defineExtensionPoint<KeybindingSpec>("keybindings"),
  menus:            defineExtensionPoint<MenuItemSpec>("menus"),
  contextKeys:      defineExtensionPoint<ContextKeySpec>("contextKeys"),
  dialogs:          defineExtensionPoint<DialogEntry>("dialogs"),
  settingsSections: defineExtensionPoint<SettingsSectionSpec>("settingsSections"),
  syncProviders:    defineExtensionPoint<SyncProvider>("syncProviders"),
  // agent
  agentTools:       defineExtensionPoint<AgentTool>("agentTools"),
} as const;
```

`SyncProvider`, `FileImporter`, `ExportTarget`, `NodeDeleter`, `AgentTool`,
`DialogEntry`, `TreeDecorator` keep today's shapes (with `Note` → `Node`).
`SettingsSectionSpec` gains `order: number`, so built-ins and extensions sort
the same way instead of being spliced in before "storage".

### 6.2 Events instead of single-purpose hooks

`registerOnSaved` becomes one event among several. Typed by an open interface:

```ts
export interface CoreEvents {
  "nodes.saved":    { ids: NodeId[] };
  "nodes.changed":  { upserts: NodeId[]; removed: NodeId[]; origin: "user" | "sync" | "agent" };
  "library.loaded": {};
  "library.reloaded": {};
  "space.switched": { from: string; to: string };
  "tab.opened":     { key: TabKey };
}
ext.on("nodes.saved", ({ ids }) => git.scheduleCommit());
```

Events are for *reacting*; anything that can *change the outcome* stays a
point (deleters, importers).

### 6.3 Extension definition and context

```ts
export type Extension = {
  id: string;                       // also its NodeData / channel / command prefix
  name: string;
  description?: string;
  defaultEnabled?: boolean;
  /** Ids of extensions this one needs active (activation order + disable cascade). */
  requires?: string[];
  activate: (ext: ExtensionContext) => void;
};

export type ExtensionContext = {
  id: string;
  contribute: <T>(point: ExtensionPoint<T>, item: T) => Disposer;
  on: <E extends keyof CoreEvents>(event: E, fn: (payload: CoreEvents[E]) => void) => Disposer;
  /** Any disposer (an effect, a timer, a package-owned registration). */
  track: (dispose: Disposer) => Disposer;
  /** Typed access to the app's services (§6.4). */
  services: Services;
  /** Per-extension preferences, namespaced under its id. */
  preferences: PreferenceStore;
  /** Calls into this extension's main-process half (today's extensionBridge). */
  main: ExtensionBridge;
  log: Logger;
};
```

Lifecycle stays as today (a Solid root per activation, disposers in reverse,
enable/disable from Settings), plus `requires`.

### 6.4 Services: the narrow app API, split by domain

`ExtensionApp` (one 25-member object typed through `Register`) becomes a set of
services. Core defines the interfaces; the store implements them; packages add
their own by augmentation:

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
  latest: () => readonly Node[];                         // untracked, includes unflushed writes
  create: <K extends NodeKind>(kind: K, init?: Partial<Node<K>>) => Node<K>;
  update: (id: NodeId, change: (node: Node) => Node, origin?: ChangeOrigin) => void;
  setProperty: (id: NodeId, prop: PropertyId, value: PropertyValue | undefined) => boolean;
  remove: (id: NodeId, opts?: { ask?: boolean }) => void;
  commit: (next: readonly Node[], origin: ChangeOrigin) => void;  // bulk (sync)
  saved: () => Promise<boolean>;
};

export type UiService = {
  ask: (form: Form) => void;                             // one Form type (today there are two)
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

This is what removes core's need for `Register`/`AppStore`: core types
everything itself, and `@itonox/store` becomes "the default implementation of
`Services`".

### 6.5 Main-process half

Unchanged in spirit (`defineMainExtension`, `ext.handle`, `ext.emit`,
`queued`, `beforeQuit`), but `MainExtensionContext.library` is typed by a
core-defined `LibraryAdapter` interface instead of `ReturnType<typeof createLibrary>`:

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

Today: `SHORTCUT_DEFINITIONS` (a static list with categories and a
human-readable `when`), `LayoutCommand` (store-owned, with fixed
`commandGroups`), a hard-coded `switch` in `shortcuts.ts`, and commands and
shortcuts linked only by matching ids. Concept: three independent, abstract
layers, like VS Code.

### 7.1 Commands: what can be done

```ts
/** Command id → argument type. Packages augment it for typed `execute`. */
export interface CommandArgs {
  "workbench.palette": void;
  "nodes.new": { kind: NodeKind };
  "tabs.switchTo": { index: number };      // ⌘1–9 becomes one command with an arg
}

export type CommandSpec<Id extends string = string> = {
  id: Id;                                  // "git.sync", namespaced by owner
  title: string;
  category?: string;                       // free string; groups the palette ("Spaces")
  icon?: IconNode;
  /** Shown/runnable only when true (context expression, §7.3). */
  when?: string;
  /** Greyed out when false. */
  enabled?: string;
  run: (args: Id extends keyof CommandArgs ? CommandArgs[Id] : unknown) => void | Promise<void>;
  /** Sub-choices the palette lists after the title (today's `options`). */
  choices?: () => readonly CommandChoice[];
  /** Hidden from the palette (only keys/menus run it). */
  palette?: false;
};
export type CommandChoice = { title: string; args: unknown; icon?: IconNode; color?: ColorToken };

export type CommandService = {
  all: Accessor<readonly CommandSpec[]>;
  execute: <Id extends keyof CommandArgs>(id: Id, args?: CommandArgs[Id]) => Promise<void>;
  isEnabled: (id: string) => boolean;
};
```

Dynamic commands (one per space, one per tag) are `choices` of one command,
not separate registrations — so the registry is static per extension and the
palette stays fast.

### 7.2 Keybindings: which keys run a command

```ts
export type KeybindingSpec = {
  key: string;                             // "Mod+Shift+J"; canonical combo syntax as today
  command: string;
  args?: unknown;
  when?: string;
  /** Lower wins later; user overrides beat everything. */
  weight?: "builtin" | "extension" | "user";
};

/** Persisted user overrides (replaces `Record<shortcutId, combo>`). */
export type KeybindingOverride =
  | { command: string; key: string; args?: unknown; when?: string }   // add
  | { command: string; key: string; remove: true };                   // unbind a default
```

The dispatcher in core: `keydown → combo → candidates for combo → first whose
when is true → execute`. No feature knowledge: "leave ⌘[ to Excalidraw"
becomes `when: "!canvasFocused"` on the binding; "blocked while a dialog is
open" becomes a global `!modalOpen` guard. The shortcuts panel lists
`keybindings × commands`, so it shows titles from the commands and needs no
separate label/category list. Non-rebindable ranges (⌘1–9, ⌃Tab) are just
bindings with `args`.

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

Context keys are contributed like anything else (`points.contextKeys`); the
same `when` strings drive the palette, keybindings and menus.

### 7.4 Menus: where commands show up

```ts
export type MenuId =
  | "node/context" | "tab/context" | "space/context"
  | "tree/branch" | "sidebar/new" | "titlebar";        // open: `string & {}`

export type MenuItemSpec = {
  menu: MenuId;
  command: string;
  args?: (target: unknown) => unknown;   // the node/tab/branch the menu opened on
  group?: string;                        // separators between groups
  order?: number;
  when?: string;
};
```

`TreeAction`/`noteActions` of tree decorators become menu contributions to
`node/context` and `tree/branch`. → open question Q5 (menus may be phase 2).

---

## 8. Persistence contract

| File | Owner | Shape |
|---|---|---|
| `notes/<id>.json` / `notes/<id>/node.json` | nodes | `Node` minus `body` for folder kinds; kinds may store body files next to it (`index.jsx`, `assets/`) via a `NodeKindSpec.storage` hook in the main process |
| `properties.json` | properties | `{ version: 3, definitions: PropertyDefinition[] /* stored only */, hiddenOverviewTags, migrated }` |
| `spaces.json` | spaces | `SpacesState` v2 |
| `preferences.json` | core | `Record<namespace, Json>`; extensions get their own namespace |

Load path: `parse(raw) → migrate(version) → validate`. One migration per
file, run once, recorded in `properties.json.migrated` as today. The node file
migration maps `markdown/elements/files/interactive/oneNote/creationDate` →
`body/data/created`. → open question Q2 (whether to change files on disk now).

---

## 9. Migration plan

Each phase leaves the app working and typechecking.

1. **Extension point engine.** Add `defineExtensionPoint`, `ExtensionContext.contribute/on`, events. Re-express the existing 13 registries as points; keep `registerX` as thin aliases. Move `treeDecorators`, `defaultQueries`, derived properties onto points.
2. **Commands/keys/context.** Add command registry, keybinding dispatcher, `when` evaluator, context keys. Port `SHORTCUT_DEFINITIONS` + `shortcuts.ts` + `buildCommands` onto it; store keeps building nothing but contributing.
3. **Property model into core.** Move `model/query/tagQuery/sorting/timeTags/types` from `@itonox/properties`; introduce providers; drop `"automatic"`. `@itonox/properties` keeps only UI.
4. **Node model into core.** Introduce `Node` with `body`/`data` as the in-memory shape, adapters at the library boundary; kind registry; dissolve `@itonox/notes`. (Largest phase: ~88 files import `@itonox/notes`; good fit for parallel Sonnet subagents split by package.)
5. **Spaces into core.** `TabRef/TabKey`, pages point, history, `SpacesService`; theme data → sidebar.
6. **Services.** Replace `ExtensionApp` and `Register` with `Services`; extensions move to `ext.services.*`.
7. **Disk format** (if Q2 = yes): node file v3 + spaces v2 migrations.

---

## 10. Open questions

- **Q1 — Name:** `Node` or keep `Note`? (Recommend `Node` in code, "note" in UI text.)
- **Q2 — Disk format:** change node files to `body`/`data` now, or keep today's files and map only in memory? (Recommend: in-memory first, disk later; Git diffs of every note on first save are noisy.)
- **Q3 — Kinds as extensions:** should canvas/markdown/interactive be toggleable extensions, or always-on built-ins that just use the same point? (Recommend: built-ins, not toggleable.)
- **Q4 — Query operators point:** needed, or are contributed properties enough? (Recommend: skip until something needs it.)
- **Q5 — Menus:** do it in phase 2 with commands, or later?
- **Q6 — Property types:** keep the closed set of types, or let extensions register types (e.g. "person", "relation")? (Recommend: closed for now.)
- **Q7 — Agent tools:** keep as their own point, or make every command callable by the agent (with a zod schema for args) so `run_command` and agent tools merge?
