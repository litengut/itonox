# Building on @nox/core

Status: **partly implemented**. Companion to [CONCEPT.md](./CONCEPT.md):
that document defines core; this one defines how every other package is
built on it. Written as a draft on 2026-12-15; the services (`@nox/store`, and how agent, canvas, sidebar and the host provide and use them) are built as described in §5. Other parts were not checked against the code again; where they differ, the code wins. Parts not built are marked "not built".

- §1 Rules every package follows
- §2 Anatomy of a package
- §3 Recipes: one per kind of thing a package can add
- §4 The package map
- §5 Contract of each package
- §6 Activation order
- §7 What goes away

---

## 1. Rules every package follows

1. **Depend down, never sideways into internals.** A package imports
   `@nox/core`, `@nox/ui`, and the *public entry* of packages below it in
   the map (§4). Never `@nox/store`, never `packages/nox` or an app, never another
   package's `src/` files that its `package.json` `exports` doesn't list.
2. **One extension per package.** Everything a package adds to the app goes
   through one `defineExtension({ id, activate })`, exported as
   `<name>Extension`. Built-in feature packages are `locked: true` (always on,
   not shown in Settings › Extensions). Optional features (Git, OneNote, PDF)
   are not locked.
3. **Contribute, don't patch.** A package changes the app only by
   `ext.contribute(point, item)`, `ext.provide(service)`, `ext.on(event)`, and
   writes through services (`ext.services.notes.update`…). It never reaches
   into another package's state.
4. **Types by augmentation, in one file.** Every `declare module "@nox/core"`
   of a package lives in `src/augment.ts` (or `augment.ts` at the root for
   small packages), imported once by its `index.ts`. Reading that file tells
   you everything the package adds to core's types.
5. **The extension id is the owner.** It prefixes the package's hidden
   properties (`onenote:link`), commands (`onenote.sync`), events, IPC
   channels and preference namespace. Core rejects contributions whose
   prefix doesn't match the contributing extension.
6. **Owners write their own data.** Hidden and read-only properties, `SpaceData`
   slots and each kind's content fields are written only by the package that owns
   them. Everyone else reads.
7. **UI lives with the feature.** A package ships the components for what it
   adds (its note view, its renderer, its settings section). `@nox/ui`
   holds only primitives. Styling is Tailwind; no new custom CSS.
8. **Pure logic is separate from Solid.** Data transitions, parsing and
   matching are plain functions in their own files, testable without a DOM.
   Components and `activate` are thin wiring around them.
9. **Main-process code is separate.** Anything that runs in Electron's main
   process is in `src/main.ts` (a `defineMainExtension`) and imports no Solid
   and no renderer modules.

Layout (unchanged from today): a package with roughly ≤ 6 source files keeps
them at its root; larger ones use `src/`, `src/ui/` for components, `tests/`.

---

## 2. Anatomy of a package

```
packages/nox-<name>/
  package.json          name @nox/<name>, exports map, deps
  src/
    index.ts            public API + `<name>Extension`
    augment.ts          every `declare module "@nox/core"` of the package
    extension.tsx       defineExtension: the only place that calls ext.*
    model.ts            pure data + functions (no Solid)
    service.ts          the package's service, if it offers one
    main.ts             defineMainExtension, if it has main-process work
    ui/                 components
  tests/
```

The extension file reads like a table of contents of the package:

```ts
// src/extension.tsx
export const canvasExtension = defineExtension({
  id: "canvas",
  name: "Canvas",
  locked: true,
  activate(ext) {
    ext.contribute(points.noteKinds, canvasKind);
    ext.provide("canvas", createCanvasService(ext.services));
    ext.contribute(points.contextKeys, { key: "canvasFocused", value: canvasFocused });
    ext.contribute(points.properties, attachmentsProperty);
    ext.contribute(points.importers, excalidrawImporter);
    ext.contribute(points.exporters, pngExporter);
    canvasCommands.forEach((c) => ext.contribute(points.commands, c));
    canvasKeybindings.forEach((k) => ext.contribute(points.keybindings, k));
    ext.contribute(points.commands, editCanvasCommand);   // also an agent tool (`agent` set)
  },
});
```

Wiring a new package into the app (checklist, as today): `packages/nox/package.json`
dep, `apps/electron/tsconfig.json` paths, `packages/nox/vite/config.ts` alias,
`vitest.config.mts` alias, Solid plugin include, Tailwind `@source` file glob,
bundled by the desktop build. Then add `<name>Extension` to
`packages/nox/src/extensions.ts`.

---

## 3. Recipes

Each recipe is the complete set of steps; nothing else needs to change.

### 3.1 A note kind

```ts
// augment.ts
type CanvasData = { elements: readonly ExcalidrawElement[]; files: BinaryFiles };
declare module "@nox/core" {
  interface NoteKinds { canvas: CanvasData }
}
// extension.tsx
ext.contribute(points.noteKinds, {
  kind: "canvas", label: "Canvas", untitled: "Untitled canvas", icon: PenTool,
  create: () => ({ elements: [], files: {} }),
  parse: parseCanvasData,          // untrusted disk data → CanvasData
  text: canvasText,                // search, previews, AI index
  view: CanvasView,                // Component<{ note: NoteOf<"canvas">; active }>
});
```

Core builds the note as `{ id, properties, ...data }`, where `data` is the
object returned by `create` or `parse`. The keys `id` and `properties` are
reserved. After `isKind(note, "canvas")`, read `note.elements` and `note.files`
directly. A kind that stores content across multiple files, like an
interactive note, adds a `storage` hook in `main.ts` (CONCEPT §8).

### 3.2 A property type

`definePropertyType` + `PropertyTypeConfigs` augmentation + contribute
(CONCEPT §4.1). To build on an existing type, use `extendPropertyType(base, …)`.
If it should understand query words, also contribute to `queryPoints.words`. A new filter word that isn't a property (`in:onenote`) is a `queryPoints.operators` contribution.

### 3.3 A property

```ts
// stored, with a typed value
declare module "@nox/core" {
  interface PropertyTypes { "onenote:link": OneNoteLink }
}
ext.contribute(points.properties, {
  stored: true,
  property: { id: "onenote:link", key: "onenote-link", name: "OneNote link",
              type: { id: "json" }, access: "hidden" },
});

// derived: computed when read, never saved
ext.contribute(points.properties, {
  property: { id: "onenote:path", key: "onenote-path", name: "OneNote path", type: { id: "text" } },
  read: (note) => oneNotePath(prop(note, "onenote:link")),
});
```

Write a hidden or read-only value only as its owner, with
`services.notes.update(id, (n) => withProp(n, "onenote:link", link))`.

### 3.4 A page (a tab that isn't a note)

```ts
ext.contribute(points.pages, { id: "claude", title, icon: MessageSquare, view: ClaudePage, singleton: true });
// open it
ext.services.spaces.open({ type: "page", id: "claude" }, { keep: true });
```

### 3.5 A command, its keys and its context

```ts
declare module "@nox/core" {
  interface CommandArgs { "git.sync": void }
  interface ContextKeys { gitBusy: boolean }
}
ext.contribute(points.contextKeys, { key: "gitBusy", value: () => git.busy() });
ext.contribute(points.commands, {
  id: "git.sync", title: "Sync with Git", category: "Sync",
  when: "!gitBusy", run: () => git.sync(),
});
ext.contribute(points.keybindings, { key: "Mod+Shift+G", command: "git.sync" });
```

To let the agent call it too, give it an argument schema and an `agent`
block; there is no separate tool registry:

```ts
ext.contribute(points.commands, {
  id: "git.commit", title: "Commit changes", category: "Sync",
  args: z.object({ message: z.string().describe("Commit message") }),
  agent: { description: "Commit the library's changes to Git.", label: "Committed" },
  run: ({ message }, ctx) => git.commit(message),   // ctx.source: "palette" | "key" | "menu" | "agent"
});
```

Never handle `keydown` in a package; never hard-code a key in a component.
Show a key with `services.commands.keyLabel("git.sync")`.

### 3.6 A settings section

```ts
ext.contribute(points.settingsSections, {
  id: "git", label: "Git", hint: "Sync your notes", description: "…",
  icon: GitBranch, order: 500, component: GitSettings,
});
```

Orders: 100 appearance, 200 sidebar, 300 properties, 400 AI,
500–800 extensions, 900 notes folder, 1000 extensions list.

### 3.7 Per-space data

```ts
declare module "@nox/core" { interface SpaceData { query: { folders: SavedQuery[] } } }
ext.services.spaces.setData(spaceId, "query", (d) => ({ folders: [...(d?.folders ?? []), folder] }));
```

### 3.8 A service

```ts
declare module "@nox/core" { interface Services { canvas: CanvasService } }
ext.provide("canvas", service);
```

A package that uses another package's service declares it in `requires`
(`requires: ["canvas"]`), so it activates after it and is disabled with it.

### 3.9 Its own extension point

A package that others extend declares points with core's mechanism and
exports them:

```ts
export const queryPoints = {
  treeDecorators: defineExtensionPoint<TreeDecorator>("query.treeDecorators"),
};
```

Contributors use the same `ext.contribute(queryPoints.treeDecorators, …)`.

### 3.10 Main-process work

```ts
// main.ts
export const gitMain = defineMainExtension({
  id: "git",
  activateMain(ext) {
    ext.handle("status", () => status(ext.library().root), { queued: true });
  },
});
// renderer
ext.main.invoke("status");
```

### 3.11 Explaining data saved in notes

Contributions made in `always(ext)` instead of `activate(ext)` stay while the
extension is off, because notes still hold its data. Use it only for that (a
`syncLinks` entry, a Markdown embed), never for anything that does work.

### 3.12 Reacting to changes

```ts
ext.on("notes.saved", ({ ids }) => scheduleCommit(ids));
```

Use an event to react. Use a point (`noteDeleters`, `importers`) when the
package must be able to change the outcome.

---

## 4. The package map

```
layer 0   @nox/ui                 primitives (Button, Dialog, Menu, Icon…)
layer 1   @nox/core               model, registries, points, services (interfaces), contracts
layer 2   @nox/library            main process: files on disk (implements core's NotesLibrary)
          @nox/property-types     built-in property types + built-in properties
          @nox/ai                 model catalog, providers (Claude/Codex/Antigravity/Ollama), generate()
layer 3   @nox/query              query language, saved queries, trees, search, AI index fields
layer 4   @nox/properties         property panel, badges, Properties settings
layer 5   @nox/interactive        interactive kind, sandbox, component library
layer 6   @nox/canvas             canvas kind, canvas service
layer 7   @nox/workspace          markdown kind, note frame, All notes, conflict banner
          @nox/sidebar            sidebar, tabs, spaces UI, Library drawer
          @nox/agent              chat pages, agent tools, indexing (runs on @nox/ai)
          extensions/git · graph · pdf
layer 8   extensions/instagram · map · publishing · onenote
layer 9   @nox/store              implements core's services, installs extensions
layer 10  packages/nox (@nox/app) shell: layout, extension list, bridge types
layer 11  @nox/host               the bridge handlers, free of Electron (uses @nox/app's bridge types)
layer 12  apps/electron           Electron main/preload
```

`scripts/checkBoundaries.ts` (run by `bun run lint:nox`) holds this table as
code and fails on:

- an `@nox/*` or `@excalidraw/*` import that the importing package's
  `package.json` does not declare (`devDependencies` are fine for tests only);
- a production import of the same or a higher layer (tests are exempt from
  the layer order, not from declaring what they import);
- any cycle between packages in production code;
- an extension importing another extension unless listed in
  `EXTENSION_LINKS` (today only `ext-onenote` → `ext-pdf`);
- `electron` imported in `packages/nox-*`;
- an allow-list or `EXTENSION_LINKS` entry that no longer matches an import.

Known exceptions go in `ALLOWED` in the script with a reason; it is empty.
Change the layer table and this block together.

How the ordering is kept honest: anything a lower package needs from a higher
one is a contract in core, not an import. `NotesLibrary`, `Preferences` and
`PropertyMigration` (core `storage`) are what `@nox/library` implements;
`AgentTurn` (core `commands/types`, in `CommandSources.agent`) is what agent
tools such as the interactive ones receive; and a note kind's `searchParts` /
`embedParts` hooks (core `notes`) tell `@nox/query` what to rank, focus and
embed without knowing about Excalidraw elements.

| Package | Imports | Contributes to | Declares |
| --- | --- | --- | --- |
| property-types | core, ui | `propertyTypes`, `properties` | `PropertyTypeConfigs`, `PropertyTypes` (built-in ids) |
| library | core | — (main process) | `LibraryAdapter` implementation |
| ai | core | — (main extension `ai`) | — |
| query | core, ui | `commands`, `keybindings`, `menus`, `queryPoints.words` | `queryPoints`, `SpaceData.query`, `Services.query` |
| workspace | core, ui, query, properties, interactive, canvas | `noteKinds`, `commands`, `noteBanners`, `noteFooters` | `NoteKinds.markdown` |
| canvas | core, ui, query, property-types, properties, interactive | `noteKinds`, `importers`, `exporters`, `properties`, `contextKeys`, `commands`, `keybindings` | `NoteKinds.canvas`, `Services.canvas`, `ContextKeys.canvasFocused` |
| interactive | core, ui, query, property-types, properties | `noteKinds`, `properties`, `dialogs`, `commands` | `NoteKinds.interactive`, `PropertyTypes["interactive:permissions"]` |
| properties | core, ui, property-types, query | `settingsSections`, `dialogs`, `commands`, `menus` | — |
| sidebar | core, ui, query, property-types, properties | `settingsSections`, `commands`, `keybindings`, `contextKeys`, `dialogs` | `SpaceLook` palettes |
| agent | core, ui, query, ai, property-types, properties, interactive, canvas | `pages`, `properties`, `settingsSections`, `commands`, `keybindings`, `contextKeys` | `Services.agent`, `ContextKeys.agentRunning` (`CommandSources.agent` lives in core) |
| ext-git | core, ui | `syncProviders`, `settingsSections`, `commands`, `keybindings`, `dialogs`, `conflictActions`, events | `PropertyTypes["git:…"]` if any |
| ext-onenote | core, ui, query | `syncProviders`, `properties`, `queryPoints.*`, `syncLinks`, `conflictActions`, `noteDeleters`, `exporters`, … | `PropertyTypes["onenote:link"]` |
| ext-instagram | core, ui, workspace | `markdownPoints.embeds` (the `instagram` fence), `properties`, `settingsSections`, `commands`, … | — |
| ext-pdf | core, ui | `importers`, `exporters`, `commands`, `dialogs` | — (`requires: ["canvas"]`) |
| store | everything's public types | — | implements `Services` |

---

## 5. Contract of each package

Each entry: **role**, **owns**, **adds**, **uses**, **moves in from today**.

### @nox/ui
- **Role:** primitives only. No core import, no app knowledge.
- **Owns:** Button, Dialog, Menu, Popover, Icon, Kbd, Markdown, DragDrop, `cn`, time formatting.
- **Moves in:** nothing new. `errors.ts` stays.

### @nox/property-types
- **Role:** every built-in property type and every built-in property. No other logic.
- **Owns:** one file per type (`text`, `number`, `date`, `datetime`, `checkbox`, `url`, `select`, `multi-select`, `list`, `json`), each with config schema, `parse`/`compare`/`toText`/`convert` and its renderer; `properties.ts` with `title`, `tags`, `path`, `template`, `read-only`, `kind`, `created`, `modified`, `conflict`.
- **Adds:** `propertyTypes`, `properties`. `locked`.
- **Moves in:** type logic from `@nox/properties` `model.ts`, `edit.ts`; option rendering and tag looks (`sidebarModel.ts` palettes) as the select/multi-select renderer.

### @nox/library (main process)
- **Role:** the files. Implements core's `LibraryAdapter`; knows the disk format and migrations; nothing about Solid or the UI.
- **Owns** the file formats (the new `{ id, properties, ...data }` note files, spaces v2) and the one-time migrations from older files (CONCEPT §8), `properties.json` v3, atomic writes, the write queue and kind `storage` hooks. Canvas asset references stay in `note.files`.
- **Moves in:** nothing; loses its import of `@nox/notes` (uses core's `Note`).

### @nox/query
- **Role:** finding and arranging notes.
- **Owns:** `parseQuery`, `matches`, `SavedQuery`, grouping, `TreeBranch`, tree decorators, fuzzy and full-text search, sorting.
- **Adds:** query words for built-in types (`today`, `this-week`…), the default folder for a new space, commands ("New folder from filter"), the `tree/branch` menu.
- **Declares:** `queryPoints` (`defaultQueries`, `treeDecorators`, `words`, `operators`), `SpaceData.query`, `Services.query`:
  ```ts
  type QueryService = {
    results: (expression: string) => Accessor<readonly Note[]>;
    tree: (query: SavedQuery) => Accessor<TreeBranch[]>;
    search: (text: string) => Accessor<readonly SearchResult[]>;
    folders: (spaceId: string) => Accessor<readonly SavedQuery[]>;
    setFolders: (spaceId: string, change: (q: SavedQuery[]) => SavedQuery[]) => void;
  };
  ```
- **Moves in:** `query.ts`, `tagQuery.ts`, `sorting.ts`, `timeTags.ts`, `noteSearch.ts`, `fuzzySearch.ts` (properties), `treeDecorators.ts` (sidebar), saved-query logic (store).

### @nox/workspace
- **Role:** the content area around a note, and Markdown.
- **Owns:** the markdown kind (`NoteKinds.markdown = { text }`), the note frame (title, banners from `noteBanners`, the kind's `view`, then panels from `noteFooters`), All notes (Overview, cards, previews), the conflict banner (rendering core's conflict actions plus `conflictActions` contributions; resolution is the pure `conflictResolution.ts`, which takes sync-source details from `syncLinks`), Markdown embeds (`markdownPoints.embeds`, exported as `@nox/workspace/markdownEmbeds`: a fenced-code language rendered as an element in Live and Preview; the `image` embed is built in, others such as `instagram` come from extensions), time badges.
- **Uses:** `query` for All notes results, `properties` render via `property.render(type)` on cards.
- **Moves in:** markdown parts now in `@nox/notes`; `ConflictBanner` stays here.

### @nox/canvas
- **Role:** the canvas kind and everything Excalidraw. The only package (with interactive's renderer) that imports Excalidraw.
- **Owns:** `CanvasData`, the canvas view, previews cache, viewports, element text for search.
- **Adds:** kind, `Services.canvas` (`activeScene`, `insertElements`, `reload`, `view`, plus the editor's `latestApi`, `setApi`, `onChange`, `flush`, `focusPending`, `waitFor`, `exportNote`, `openImport`, `importFile`), `canvasFocused`, derived properties `attachments`, `last-activity`, `.excalidraw` importer, PNG/SVG exporters, canvas commands and keys (theme flip), `edit_canvas` tool.
- **Moves in:** `ActiveScene`, `CanvasElementSkeletons`, `insertCanvasElements`, `canvasView`, `reloadCanvas` from core/store; `elementText`, `hasDrawing` from `@nox/notes`; canvas session viewports from core `session.ts`.

### @nox/interactive
- **Role:** interactive notes: a component in a sandbox.
- **Owns:** `InteractiveData = { source, meta: { component? }, assets? }`, sandbox, SDK, trust, component library.
- **Adds:** kind (+ `storage` hook for its folder in `main.ts`), hidden `interactive:permissions`, synced state as `state/*` properties, component-library dialog, commands (some agent-callable).
- **Moves in:** interactive types from `@nox/notes`.

### @nox/properties
- **Role:** the property UI that isn't a single value: the panel on a note, badges on cards, Settings › Properties, tag customize dialog, custom types editor (CONCEPT §4.1 "Custom types").
- **Uses:** `services.properties` (catalog), `property.render(type)` for every value. Never type-specific code: a new type shows up in the panel with no change here.
- **Moves out:** everything in `model.ts`/`query.ts`/… goes to core, property-types or query. What stays is `NoteProperties`, `PropertyBadges`, `PropertySettings*`, `OptionControls`, `ui/*`.

### @nox/sidebar
- **Role:** navigation UI: spaces, tabs (vertical and strip), essentials, pinned, folders, the Library drawer, theme editor, shortcuts panel, sync footer.
- **Owns:** `SpaceLook` palettes and tint math (moved out of core), space icons.
- **Uses:** `services.spaces` for all tab/space state, `services.query` for folders and trees, `syncProviders` for the footer, `services.commands` for the shortcuts panel (it lists keybindings × commands; no own list).
- **Adds:** the rest of `Services.sidebar` (core declares mode, collapsed, collapsed style and tab layout; sidebar adds toggles, width, library mode and tint, theme editor), Appearance and Sidebar settings sections, space and tab commands and keys (⌘1–9, ⌃Tab, next/prev space), `sidebarFocused` context key.

### @nox/ai
- **Role:** the one way any package talks to a model. No UI, no feature knowledge.
- **Owns:** the model catalog (`promptModels`, efforts, indexing models), the shared run types (`AgentRequest`, `AgentEvent`, `AgentStep`, `AgentToolSpec`), the runner and providers (Claude Agent SDK, Codex CLI, Antigravity CLI, local Ollama), the MCP server that exposes app tools to them.
- **Offers:** `generate` / `generateJson` (one-off prompt on any model, `ollama:<name>` for local) from `@nox/ai/generate` in the main process, and the same `generate` from `@nox/ai/client` in the renderer (through the `ai` main extension). Chat turns with tools go through `runAssistant(client, request, instructions, signal, runtime)`; the caller owns its system prompt.
- **Entry points:** `@nox/ai` (renderer-safe: catalog, types, helpers), `/client` (renderer), `/generate`, `/runner`, `/ollama`, `/main` (main process only).

### @nox/agent
- **Role:** the assistant: chats, the Nox system prompt and agent tools, AI index. Runs models through `@nox/ai`.
- **Owns:** chat types (`Conversation`, `ChatMessage`, `AgentStep`) and chat storage, model settings, the MCP bridge: every command with `agent` set becomes a tool; it adds `CommandSources.agent` (the turn context: `afterTurn`, `touch`, `note`).
- **Adds:** pages `claude` and `ai-activity`, `Services.agent` (the turn and the tools; optional), the rest of `Services.chat` (core declares only `setShowClaude`, `runningChat`, `prompt`; the agent merges in the chat's surface, including `afterTurn` and `touchNote`), `agentRunning`, properties `summary`, `description`, `terms` (stored) and `ai-status` (derived), the AI settings section, commands and keys, its own agent commands (`find_notes`, `set_property`, `create_note`…). Indexing runs through the normal runner and writes properties.
- **Uses:** `query` for `find_notes`, `notes`/`properties` services for everything it changes.
- **Moves in:** AI index helpers and chat types from `@nox/notes`; Claude/activity state from the store.

### extensions/git, onenote, pdf
- **Role:** optional features, built exactly like the packages above, not `locked`.
- **git:** sync provider, settings, commands/keys, dialog, `notes.saved` → commit, Git conflict copies through core's conflict model, agent-callable commands.
- **onenote:** hidden `onenote:link` + derived path/notebook/section/sync-status properties, tree decorator, default folder and an `in:onenote` operator (`queryPoints`), sync provider, conflict actions, note deleter, exporter, settings, dialogs. `requires: ["query"]`.
- **pdf:** importer, exporter, commands, dialogs. `requires: ["canvas"]`.

### @nox/store
- **Role:** the default implementation of core's services, nothing else. `createAppServices(options)` wires the factories and returns the services (`CoreServices`); there is no store object and no `useApp()`.
- **Owns:** `notes` (load, save queue, debounced writes, `modified`), `properties` and `propertyActions` (catalog + `properties.json`), `spaces` (state, persistence, history), `commands` and `keybindings` (registry, dispatcher, context evaluation, overrides), `ui` (forms, messages, settings, palette), `library` (lock, reload), `overview`, `extensions` (the extension host), `chat`, `aiIndex`, `sidebar`, `canvas`, `tags`, `savedQueries` (built from the owning packages' factories), and the workbench commands (`workbench.ts`, an extension that reads `ext.services`).
- **Must not import** a feature package's UI. It imports the factories and types it wires; the layer check (`scripts/checkBoundaries.ts`) enforces the allowed imports.
- **Not built:** the dependency list in §4 still shows the target; the store still imports the agent, canvas, interactive, properties and sidebar factories to wire them.

### packages/nox (@nox/app)
- **Role:** shell. Lays out sidebar, content area (the active tab's view), dialogs, palette; lists extensions. Hosted by `apps/electron` (Electron main/preload).
- **Owns:** `extensions.ts` (the only place features are named, in activation order), the settings page frame (sections come from the point), the "Extensions" and "Notes folder" sections.

---

## 6. Activation order

`packages/nox/src/extensions.ts`, top to bottom (`requires` is checked against it):

```ts
export const extensions = [
  propertyTypesExtension,   // locked: types and built-in properties first
  queryExtension,           // locked
  workspaceExtension,       // locked: markdown
  canvasExtension,          // locked
  interactiveExtension,     // locked
  propertiesExtension,      // locked: property UI
  sidebarExtension,         // locked
  agentExtension,           // locked (Q: optional?)
  gitExtension,             // optional
  oneNoteExtension,         // optional, requires query
  pdfExtension,             // optional, requires canvas
];
```

All extensions activate **before the library loads**, so kinds, types and
properties are registered when notes are parsed. A note of a kind (or a
property of a type) whose extension is off is kept untouched (CONCEPT §3.3).

---

## 7. What goes away

| Today | Replaced by |
| --- | --- |
| `@nox/notes` | core (`Note`), workspace, canvas, interactive, agent |
| `Register { store, bridge }` + `useApp()` returning the whole store | `Services` + `ext.services` / `useServices()` (done; `Register` keeps the bridge only) |
| `ExtensionApp` | `Services` |
| `ext.registerX(...)` (13 wrappers) | `ext.contribute(points.x, ...)` |
| `registerAgentTools`, `run_command`, `AgentToolContext` | commands with `args` + `agent`, `CommandContext` |
| `registerTreeDecorator`, `registerDefaultQuery`, `registerDerivedProperty` | `queryPoints.*`, `points.properties` |
| `SHORTCUT_DEFINITIONS`, `shortcuts.ts` switch, `LayoutCommand` | commands + keybindings + context keys |
| `builtinSettingsSections` | `settingsSections` contributions with `order` |
| `tabComponents`, `activityTab`/`claudeTab` stubs, `isPageTab` | `pages` point, `TabRef` |
| `Note.oneNote`, `Note.conflict` (in memory) | hidden properties `onenote:link` and `conflict` |
| `Note.markdown`, `Note.interactive` (in memory) | top-level `text` for Markdown and `source`, `meta`, `assets?` for interactive notes. Files stay unchanged. |

---

## 8. Open questions

- **P1 — Agent locked?** Should the agent be an optional extension (turn off all AI) instead of locked?
- **P2 — Workspace vs markdown:** keep markdown inside `@nox/workspace`, or split a small `@nox/markdown` so the workspace frame has no kind of its own?
- **P3 — Component access:** components outside `activate` (e.g. the sidebar) get services through `useServices()` (a context provided by the shell). OK, or should every component get what it needs as props from its package's extension?
- **P4 — Same-layer imports:** workspace and sidebar import `@nox/query` directly (it's a library-like package). Allowed as stated, or should they only go through `services.query`?
