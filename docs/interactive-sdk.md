# Interactive SDK reference

Start with [Interactive notes](interactive-notes.md) for a full view or [Solid blocks](solid-blocks.md) for Markdown. See [Property previews](property-previews.md) and [Component library](component-library.md) for reusable controls.

An interactive note folder contains index.jsx (a Solid 2 component), node.json (metadata and permissions), and assets/ (images and data files). It renders in the note view like any other note.

## index.jsx

- Default-export the component: `export default function View() { … }`. Helper components and functions can live in the same file.
- Use the globals below directly. Imports are a compile error.
- Solid 2 compiles JSX. Components run once and signals drive reactive updates. TypeScript syntax is allowed.
- Write complete Tailwind class names in the source so the compiler can detect them. Choose between whole strings for variants. Use the app's tokens: bg-surface, bg-surface-2, bg-field, bg-hover, bg-accent, text-accent-fg, text-fg, text-fg-muted, text-fg-faint, border-border, bg-danger-soft, text-danger, text-success, text-warning, shadow-card, shadow-popover, rounded-sm/md/lg, font-mono. Prefer the tokens so the note matches light and dark mode and the space tint.
- The note can fill a tab or a small canvas embed. Use responsive layouts, allow scrolling, label controls, and handle missing values and empty results.

## Globals

Solid 2 (from solid-js): createSignal, createMemo, createEffect, createStore, createRoot, createContext, useContext, onCleanup, onSettled, untrack, flush, For, Show, Switch, Match, Repeat, Errored, Loading, mapArray, reconcile, snapshot, …, plus Portal and Dynamic from @solidjs/web. Also as namespaces: Solid, Web.

UI: every @ui-sdk/solid component and controller, unstyled (UI.Select, UI.SelectTrigger, UI.Dialog, UI.Tabs, UI.Slider, UI.Tooltip, …). Call interactive_docs with a component name ("select", "slider", …) before using one you have not used. Style its parts with Tailwind classes and its data- state attributes (data-highlighted:, data-open:, data-checked:, …).

Kit: the app's styled pieces, already matching Nox:
- Kit.Button (variant: primary | secondary | outline | ghost | destructive | link; size: xs | sm | md | lg | icon-xs | icon-sm | icon), Kit.buttonClass(variant, size, extra)
- Kit.Dialog, Kit.DialogContent, Kit.DialogTitle, Kit.DialogDescription, Kit.DialogHeader, Kit.DialogFooter, Kit.DialogClose
- Kit.Menu, Kit.MenuTrigger, Kit.MenuContextTrigger, Kit.MenuContent, Kit.MenuItem, Kit.MenuSeparator, Kit.MenuGroup, Kit.MenuGroupLabel, Kit.MenuSub, Kit.MenuSubTrigger, Kit.MenuSubContent
- Kit.Popover, Kit.PopoverTrigger, Kit.PopoverContent, Kit.Tooltip, Kit.TooltipTrigger, Kit.TooltipContent
- Kit.Markdown (props: text), Kit.markdownToHtml(text), Kit.Kbd
- Kit.NotePreview (props: noteId, children, side?: "top" | "bottom" | "left" | "right", align?: "start" | "center" | "end", delay?, closeDelay?, disabled?, class?, contentClass?): wraps any card, row, or link representing a note and shows a rich hover preview (canvas thumbnail, Markdown excerpt, description, tags, and an Open button) when hovered. Kit.NotePreviewCard (props: noteId, class?, onOpen?) renders the preview card directly.
- Kit.createDragDrop({ onDrop(item, target), onNoteDrop?(noteId, target), canDrop?(item, target) }) + Kit.Draggable (props: dnd, item, label?, disabled?, class?, children) + Kit.DropZone (props: dnd?, id?, onNoteDrop?(noteId), class?, children): pointer-based drag-and-drop that works reliably in standalone notes and Excalidraw embeds, renders a floating ghost, suppresses NotePreview while dragging, and sets data-dragging on the source and data-over on the hovered drop zone (style with data-dragging:opacity-40 and data-over:bg-accent/10). Pass onNoteDrop on createDragDrop or directly on a standalone DropZone to accept notes dragged in from the sidebar, tabs, Essentials, or tag folders. Always prefer this over HTML5 draggable/onDragStart/onDrop.
- Kit.styles: class strings fieldInput, field, fieldLabel, popupSurface, popupItem, checkbox, checkboxIndicator, switchRoot, switchThumb, segmented, segmentedIndicator, segmentedItem, alert(tone)
- cn(...classes): joins and merges Tailwind classes.

Icons: `<Icon icon={Icons.Check} size={16} class="text-fg-muted" />`. Icons holds every lucide icon by PascalCase name.

lib: lib.dateFns (all of date-fns: format, addDays, differenceInDays, …).

Timers: setTimeout, setInterval, requestAnimationFrame (and their clear/cancel functions) are scoped to the note. They stop automatically when the note closes or reloads, so animation and simulation loops never leak, and errors in their callbacks show in the note's error panel. For listeners on window or document, pass { signal: itonox.signal } or remove them in onCleanup.

console: console.log/info/warn/error work and are recorded; read_interactive_note shows the latest entries.

## itonox (the notes SDK)

Reading and opening notes need no permissions. Only request "notes:write" for features that create or change notes. Make those writes in user action handlers. Rendering, filtering and opening a view should leave the library unchanged.

- itonox.useNotes(query?) → accessor of NoteInfo[]. Pass a search string or a function returning one. Combine free text with "#project/alpha", "created:2026-01-31" or a defined property like "status:done". An empty query returns every note by most recent update, including this view.
- itonox.useNote(id) → accessor of NoteInfo | undefined. Pass an ID or a function returning an ID. Handle deleted notes.
- itonox.getNotes(query?) / itonox.getNote(id): the same, read once without tracking (for event handlers).
- NoteInfo: { id, title, kind: "canvas" | "markdown" | "interactive", tags: string[], properties: Record<string, string | number | boolean | (string | number | boolean)[]>, created: "YYYY-MM-DD", updated: number (ms), description?: string, markdown?: string (Markdown notes), text: string (plain-text preview) }.
- itonox.propertyDefinitions() returns an array of { id, key, name, type, itemType?, options?: {id, name}[], builtIn? }. Read note.properties[def.id]. For a board, use an existing select definition and render its option names. Group by option ID, including an unassigned group for missing values.
- itonox.updateNote(note.id, { properties: { [def.id]: option.id } }) sets a select value. Pass an array of option IDs for multi-select, YYYY-MM-DD for dates, ordered arrays for lists, or null to clear a custom property. Built-in dates are read-only.
- itonox.tags() returns the sidebar array of { tag, color?, icon? } directly.
- itonox.updateNote(id, { title?, markdown?, tags?, addTags?, removeTags? }) returns the updated NoteInfo. Use addTags/removeTags for individual topic tags. Passing tags replaces the list. Only Markdown notes accept markdown.
- itonox.createNote({ kind?: "markdown" | "canvas", title, tags?, markdown? }) → id (notes:write).
- itonox.openNote(id): show a note to the user.
- itonox.self() returns this note's NoteInfo plus { permissions, assets }, or undefined.
- Where data lives: domain data (tasks, statuses, items) belongs in notes and their properties, through useNotes and updateNote, so the rest of the app sees it. Component state goes in one of these:
  - itonox.useLocalState(key, initial) → [get, set], like createSignal but remembered on this device only: the open tab, filters, zoom, playback position.
  - itonox.useSyncedState(key, initial) → [get, set], saved as a text property of the note named "state/<key>" (inside a Markdown solid block, "state/<block id>/<key>", with the key escaped so distinct keys never share a property), so it syncs with the note. Plain text is stored as it is; any other JSON value is stored as JSON text, so a key can hold values of any type. Templates don't copy it. For durable settings such as the chosen project tag, columns, or presets. Prefer itonox.useProperty for values the notebook should see as typed properties, and never use it for per-frame simulation state. Notes from earlier versions that kept this state in state.json (or per block in the note) are moved into properties when the library loads or a sync brings them in.
- itonox.signal: an AbortSignal aborted when the note unmounts. Pass it to window/document listeners and fetch: window.addEventListener("resize", onResize, { signal: itonox.signal }).
- itonox.asset(name) → URL of `assets/<name>` (for `<img src>`, fetch, CSS url()). itonox.assets() lists them.
- itonox.appearance() → "light" | "dark".

## Solid 2 example and conventions

```jsx
export default function NoteFinder() {
  const [filter, setFilter] = itonox.useLocalState("filter", "");
  const matches = itonox.useNotes(filter);
  const rows = createMemo(() =>
    matches().filter(note => note.id !== itonox.self()?.id).slice(0, 20)
  );

  return (
    <div class="flex h-full flex-col gap-2 overflow-auto p-4">
      <label class="flex flex-col gap-1">
        Find a note
        <input class={Kit.styles.fieldInput} value={filter()}
          onInput={e => setFilter(e.currentTarget.value)} />
      </label>
      <Show when={rows().length === 0}>
        <p class="text-fg-muted">No matching notes.</p>
      </Show>
      <For each={rows()} keyed={note => note.id}>
        {note => (
          <Kit.NotePreview noteId={note().id}>
            <Kit.Button variant="ghost" onClick={() => itonox.openNote(note().id)}>
              <span class="truncate">{note().title}</span>
            </Kit.Button>
          </Kit.NotePreview>
        )}
      </For>
    </div>
  );
}
```

- Call signals with parentheses, as in `count()`. Read `props.value` inside reactive expressions to keep tracking changes.
- `<For each={list()}>{(item, index) => …}</For>` passes the item itself and index as an accessor (index()). With keyed={(item) => item.id}, rows stay mounted while their data changes and the item becomes an accessor: (note) => note().title. Prefer keyed for notes, since a note's info object changes whenever the note is edited. `<Repeat count={n}>{(i) => …}</Repeat>` renders by index.
- createEffect takes two functions: createEffect(() => source(), (value) => { side effect; return cleanup? }). Do not set signals inside the first function.
- onSettled(fn) runs after the component is in the DOM (use it for refs, canvas setup, measuring). onCleanup(fn) runs when it unmounts.
- Events: onClick, onInput, onPointerDown, … (lowercase DOM names also work: on:click). class, not className. style takes an object with CSS property names ("background-color") or a string.
- Errors thrown while rendering show an error panel with a "Fix with AI" button; the rest of the app keeps running. Loops that run longer than about three seconds without yielding are stopped.

## Solid blocks in Markdown notes

A `solid` fence in Markdown runs a sandboxed component. A `jsx` fence displays code. Give each block a stable ID such as `budget`. The last expression or a top-level return supplies the output. No export is required.

```solid id="counter"
const [n, setN] = itonox.useSyncedState("n", 0);
<Kit.Button onClick={() => setN(n() + 1)}>Clicked {n()} times</Kit.Button>
```

When the assistant writes or changes a Markdown block, the user must review it and click **Run this code** before it runs. Ids must not contain "@".

## Property previews

Interactive notes have properties, setProperty and itonox.useProperty for their own note too. Call interactive_docs with topic "property-previews" for the API, hover and slider examples, and how to handle concurrent edits.

Blocks have the same globals as interactive notes, with state scoped to the note and block ID. Synced block state lives in the note. Local state stays on this device. Blocks lack the general `notes:write` permission. They can still read and update their own note’s properties.
- properties: the note's properties as a reactive read-only object, by key: properties.title, properties.tags, properties.created, properties.modified, plus every property defined in the library (properties.rating, properties.status…). Select values read as option names. Markdown text can show the same values with {{rating}}.
- setProperty(name, value): changes a property of this note by key or name. The value must fit the property's type (number, text, checkbox true/false, "YYYY-MM-DD" date, select option name, or an array); null clears it. A property the library doesn't have yet is added, typed from the first value (number, text, checkbox, date, url, or a list of one of those); errors show in the block.
- const [rating, setRating] = itonox.useProperty("rating") gives you a Solid signal pair. Each property updates independently.
- rating() is the value to display. rating.shared() reads the note value under any preview. rating.previewing() is true during a preview, even for a preview of null. All three are reactive.
- setRating(value) publishes to this note, including other blocks, canvas embeds, the Properties panel and {{rating}}. The change appears immediately. Rejected writes roll back and show an error.
- setRating.preview(value) updates only this block's rating() and properties.rating. It never saves or creates a property. Both setters accept a value, null to clear, or an updater of the displayed value.
- setRating.commit() publishes the preview once. setRating.cancel() restores the latest shared value. Both do nothing without a preview. Reloading discards previews.
- Global equivalents: setProperty.preview("rating", 4), setProperty.commit("rating"), setProperty.cancel("rating"). The older .soft spelling still works.

For hover, display the preview and compare clicks with the shared value. A click works even without a preceding hover, including keyboard activation.

```jsx
const [rating, setRating] = itonox.useProperty("rating");
<button onPointerEnter={() => setRating.preview(5)}
        onPointerLeave={setRating.cancel}
        onClick={() => setRating(rating.shared() === 5 ? null : 5)}>
  {rating() === 5 ? "★" : "☆"} 5 stars
</button>
```

For sliders, preview on input, commit on change, and cancel on Escape.

## Component library

Reusable components are interactive notes marked as components (meta.component in node.json, with props: [{ name, type, default, description }]). The note's title is the component name and its index.jsx is the component (a default export). Solid blocks and interactive notes use them by name without importing: `<ProgressBar value={properties.progress} />`. Components can use each other. Editing a component updates every use.
