# Interactive SDK reference

Start with [Interactive notes](interactive-notes.md) for a full view or [Solid blocks](solid-blocks.md) for Markdown. See [Property previews](property-previews.md) and [Component library](component-library.md) for reusable controls.

An interactive note folder contains index.jsx (a Solid 2 component), node.json (metadata and permissions), and assets/ (images and data files). It renders in the note view like any other note.

## index.jsx

- Default-export the component: `export default function View() { … }`. Helper components and functions can live in the same file.
- Use the globals below directly. Imports are a compile error.
- Solid 2 compiles JSX. Components run once and signals drive reactive updates. TypeScript syntax is allowed.
- Write complete Tailwind class names in the source so the compiler can detect them. Choose between whole strings for variants. Use the app's tokens: bg-surface, bg-surface-2, bg-field, bg-hover, bg-accent, bg-accent-soft, text-accent, text-accent-fg, text-fg, text-fg-muted, text-fg-faint, border-border, bg-danger-soft, text-danger, text-success, text-warning, shadow-card, shadow-popover, rounded-sm/md/lg, font-mono, and bg-dots (the dot-grid backdrop). Prefer the tokens so the note matches light and dark mode and the space tint.
- The note can fill a tab or a small canvas embed. Use responsive layouts, allow scrolling, label controls, and handle missing values and empty results.
- Follow the design language below so the note looks like the rest of Nox.

## Design language

Nox is clean and minimal, in the spirit of Linear and Vercel, with macOS-style controls. Build notes from these pieces by default:

- **Dot-grid stage.** Put the view on `bg-dots` and let the content float on it: a card, a sheet (`Kit.styles.stageSheet`) for a preview, canvas or chart, or a centered empty state. Keep the stage quiet: the dots are a backdrop, never a pattern behind text.
- **Quiet card sections.** Group related fields in `Kit.styles.cardSection` (a rounded `bg-surface-2` card with a thin border and `gap-3`) and title each group with a small uppercase grey heading, `<h2 class={Kit.styles.sectionLabel}>Filters</h2>`. Use `Kit.styles.card` for a card you lay out yourself (rows with `border-t border-border` between them).
- **Controls.** `Kit.Switch` or `Kit.ToggleRow` for on/off, `Kit.Segmented` for 2–3 short options (view modes, units, light/dark), `Kit.OptionCards` for 3 or more options that each need a line of explanation, and `Kit.Select` for any other choice from a list. Never use a native `<select>` or a checkbox styled as a switch; checkboxes are for picking several items from a list. Use `Kit.Button` for actions, with at most one `primary` button per area.
- **Browser frame.** When the note previews a page or website, wrap it in a sheet with a top bar of three small dots, a rounded URL pill in the middle and a `Kit.Segmented` desktop/phone toggle on the right.
- **Details.** Accent only for the selected or primary thing (`bg-accent`, `text-accent`, `inset-ring-accent`, `bg-accent-soft`). Rounded corners (`rounded-md` for tiles, `rounded-lg` for cards), thin low-contrast borders (`inset-ring inset-ring-border` or `border-border`), 13px body text, `text-fg-muted` for secondary text. In a tall view, keep a header and footer with the main actions sticky (`sticky top-0` / `sticky bottom-0` on `bg-surface`).

```jsx
<div class="bg-dots flex min-h-full flex-col items-center gap-4 p-6">
  <section class={cn(Kit.styles.cardSection, "w-full max-w-lg")}>
    <h2 class={Kit.styles.sectionLabel}>Display</h2>
    <Kit.ToggleRow title="Show finished" detail="Include tasks marked done."
      checked={showDone()} onChange={setShowDone} />
    <div class="flex items-center justify-between gap-3">
      <span class="font-medium">Layout</span>
      <Kit.Segmented label="Layout" value={layout()} onChange={setLayout}
        options={[{ value: "list", label: "List", icon: Icons.List },
                  { value: "board", label: "Board", icon: Icons.Columns3 }]} />
    </div>
    <Kit.Select label="Group by" value={group()} onChange={setGroup}
      options={[{ value: "status", label: "Status" }, { value: "tag", label: "Tag" }]} />
  </section>
</div>
```

## Globals

Solid 2 (from solid-js): createSignal, createMemo, createEffect, createStore, createRoot, createContext, useContext, onCleanup, onSettled, untrack, flush, For, Show, Switch, Match, Repeat, Errored, Loading, mapArray, reconcile, snapshot, …, plus Portal and Dynamic from @solidjs/web. Also as namespaces: Solid, Web.

UI: every @ui-sdk/solid component and controller, unstyled (UI.Tabs, UI.Slider, UI.Tooltip, UI.Combobox, …). Prefer the styled Kit pieces when one fits (Kit.Select over UI.Select, Kit.Switch over UI.Switch). Call interactive_docs with a component name ("select", "slider", …) before using one you have not used. Style its parts with Tailwind classes and its data- state attributes (data-highlighted:, data-open:, data-checked:, …).

Kit: the app's styled pieces, already matching Nox:
- Kit.Button (variant: primary | secondary | outline | ghost | destructive | link; size: xs | sm | md | lg | icon-xs | icon-sm | icon), Kit.buttonClass(variant, size, extra)
- Kit.Dialog, Kit.DialogContent, Kit.DialogTitle, Kit.DialogDescription, Kit.DialogHeader, Kit.DialogFooter, Kit.DialogClose
- Kit.Menu, Kit.MenuTrigger, Kit.MenuContextTrigger, Kit.MenuContent, Kit.MenuItem, Kit.MenuSeparator, Kit.MenuGroup, Kit.MenuGroupLabel, Kit.MenuSub, Kit.MenuSubTrigger, Kit.MenuSubContent
- Kit.Popover, Kit.PopoverTrigger, Kit.PopoverContent, Kit.Tooltip, Kit.TooltipTrigger, Kit.TooltipContent
- Kit.Select (props: value, options: { value, label, icon?, detail?, disabled? }[], onChange(value), label (accessible name), placeholder?, disabled?, class?): the Zen dropdown. Values are strings. Use it for every dropdown instead of a native `<select>`.
- Kit.OptionCards (props: value, options: { value, label, detail?, icon?, disabled? }[], onChange(value), label, columns? = 2, class?): option tiles (icon, title, one-line description; the selected tile gets an accent ring) for 3 or more options that need explaining.
- Kit.Switch (props: checked, onChange(on), label?, disabled?): the Zen on/off switch. Not Solid's `<Switch>`, which picks between `<Match>` branches. Kit.ToggleRow (props: title, detail?, checked, onChange(on), disabled?): a title, optional detail line and a switch on the right; the whole row toggles.
- Kit.Segmented (props: value, options: { value, label?, icon?, title? }[], onChange(value), label, class?): the segmented control with a sliding indicator, for 2–3 short options. Give icon-only options a title.
- Kit.Markdown (props: text), Kit.markdownToHtml(text), Kit.Kbd
- Kit.NotePreview (props: noteId, children, side?: "top" | "bottom" | "left" | "right", align?: "start" | "center" | "end", delay?, closeDelay?, disabled?, class?, contentClass?): wraps any card, row, or link representing a note and shows a rich hover preview (canvas thumbnail, Markdown excerpt, description, tags, and an Open button) when hovered. Kit.NotePreviewCard (props: noteId, class?, onOpen?) renders the preview card directly.
- Kit.createDragDrop({ onDrop(item, target), onNoteDrop?(noteId, target), canDrop?(item, target) }) + Kit.Draggable (props: dnd, item, label?, disabled?, class?, children) + Kit.DropZone (props: dnd?, id?, onNoteDrop?(noteId), class?, children): pointer-based drag-and-drop that works reliably in standalone notes and Excalidraw embeds, renders a floating ghost, suppresses NotePreview while dragging, and sets data-dragging on the source and data-over on the hovered drop zone (style with data-dragging:opacity-40 and data-over:bg-accent/10). Pass onNoteDrop on createDragDrop or directly on a standalone DropZone to accept notes dragged in from the sidebar, tabs, Essentials, or tag folders. Always prefer this over HTML5 draggable/onDragStart/onDrop.
- Kit.styles: class strings card, cardSection, sectionLabel, dotStage ("bg-dots"), stageSheet, fieldInput, field, fieldLabel, popupSurface, popupItem, checkbox, checkboxIndicator, switchRoot, switchThumb, segmented, segmentedIndicator, segmentedItem, alert(tone)
- cn(...classes): joins and merges Tailwind classes.

Icons: `<Icon icon={Icons.Check} size={16} class="text-fg-muted" />`. Icons holds every lucide icon by PascalCase name.

lib: lib.dateFns (all of date-fns: format, addDays, differenceInDays, …).

Timers: setTimeout, setInterval, requestAnimationFrame (and their clear/cancel functions) are scoped to the note. They stop automatically when the note closes or reloads, so animation and simulation loops never leak, and errors in their callbacks show in the note's error panel. For listeners on window or document, pass { signal: nox.signal } or remove them in onCleanup.

console: console.log/info/warn/error work and are recorded; read_interactive_note shows the latest entries.

## nox (the notes SDK)

Notes written before Nox was renamed call it `itonox`; that name still works. Use `nox` in new code.

Reading and opening notes need no permissions. Only request "notes:write" for features that create or change notes. Make those writes in user action handlers. Rendering, filtering and opening a view should leave the library unchanged.

- nox.useNotes(query?) → accessor of NoteInfo[]. Pass a search string or a function returning one. Combine free text with "#project/alpha", "created:2026-01-31" or a defined property like "status:done". An empty query returns every note by most recent update, including this view.
- nox.useNote(id) → accessor of NoteInfo | undefined. Pass an ID or a function returning an ID. Handle deleted notes.
- nox.getNotes(query?) / nox.getNote(id): the same, read once without tracking (for event handlers).
- NoteInfo: { id, title, kind: "canvas" | "markdown" | "interactive", tags: string[], properties: Record<string, string | number | boolean | (string | number | boolean)[]>, created: "YYYY-MM-DD", updated: number (ms), description?: string, markdown?: string (Markdown notes), text: string (plain-text preview) }.
- nox.propertyDefinitions() returns an array of { id, key, name, type, itemType?, options?: {id, name}[], builtIn? }. Read note.properties[def.id]. For a board, use an existing select definition and render its option names. Group by option ID, including an unassigned group for missing values.
- nox.updateNote(note.id, { properties: { [def.id]: option.id } }) sets a select value. Pass an array of option IDs for multi-select, YYYY-MM-DD for dates, ordered arrays for lists, or null to clear a custom property. Built-in dates are read-only.
- nox.tags() returns the sidebar array of { tag, color?, icon? } directly.
- nox.updateNote(id, { title?, markdown?, tags?, addTags?, removeTags? }) returns the updated NoteInfo. Use addTags/removeTags for individual topic tags. Passing tags replaces the list. Only Markdown notes accept markdown.
- nox.createNote({ kind?: "markdown" | "canvas", title, tags?, markdown? }) → id (notes:write).
- nox.openNote(id): show a note to the user.
- nox.self() returns this note's NoteInfo plus { permissions, assets }, or undefined.
- Where data lives: domain data (tasks, statuses, items) belongs in notes and their properties, through useNotes and updateNote, so the rest of the app sees it. Component state goes in one of these:
  - nox.useLocalState(key, initial) → [get, set], like createSignal but remembered on this device only: the open tab, filters, zoom, playback position.
  - nox.useSyncedState(key, initial) → [get, set], saved as a text property of the note named "state/<key>" (inside a Markdown solid block, "state/<block id>/<key>", with the key escaped so distinct keys never share a property), so it syncs with the note. Plain text is stored as it is; any other JSON value is stored as JSON text, so a key can hold values of any type. Templates don't copy it. For durable settings such as the chosen project tag, columns, or presets. Prefer nox.useProperty for values the notebook should see as typed properties, and never use it for per-frame simulation state. Notes from earlier versions that kept this state in state.json (or per block in the note) are moved into properties when the library loads or a sync brings them in.
- nox.signal: an AbortSignal aborted when the note unmounts. Pass it to window/document listeners and fetch: window.addEventListener("resize", onResize, { signal: nox.signal }).
- nox.asset(name) → URL of `assets/<name>` (for `<img src>`, fetch, CSS url()). nox.assets() lists them.
- nox.appearance() → "light" | "dark".

## Solid 2 example and conventions

```jsx
export default function NoteFinder() {
  const [filter, setFilter] = nox.useLocalState("filter", "");
  const matches = nox.useNotes(filter);
  const rows = createMemo(() =>
    matches().filter(note => note.id !== nox.self()?.id).slice(0, 20)
  );

  return (
    <div class="bg-dots flex min-h-full justify-center overflow-auto p-6">
      <section class={cn(Kit.styles.cardSection, "h-fit w-full max-w-lg")}>
        <h2 class={Kit.styles.sectionLabel}>Find a note</h2>
        <input class={Kit.styles.fieldInput} value={filter()} aria-label="Find a note"
          placeholder="Search titles and text" onInput={e => setFilter(e.currentTarget.value)} />
        <Show when={rows().length === 0}>
          <p class="m-0 py-6 text-center text-fg-muted">No matching notes.</p>
        </Show>
        <For each={rows()} keyed={note => note.id}>
          {note => (
            <Kit.NotePreview noteId={note().id}>
              <Kit.Button variant="ghost" class="justify-start"
                onClick={() => nox.openNote(note().id)}>
                <span class="truncate">{note().title}</span>
              </Kit.Button>
            </Kit.NotePreview>
          )}
        </For>
      </section>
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
const [n, setN] = nox.useSyncedState("n", 0);
<Kit.Button onClick={() => setN(n() + 1)}>Clicked {n()} times</Kit.Button>
```

When the assistant writes or changes a Markdown block, the user must review it and click **Run this code** before it runs. Ids must not contain "@".

## Property previews

Interactive notes have properties, setProperty and nox.useProperty for their own note too. Call interactive_docs with topic "property-previews" for the API, hover and slider examples, and how to handle concurrent edits.

Blocks have the same globals as interactive notes, with state scoped to the note and block ID. Synced block state lives in the note. Local state stays on this device. Blocks lack the general `notes:write` permission. They can still read and update their own note’s properties.
- properties: the note's properties as a reactive read-only object, by key: properties.title, properties.tags, properties.created, properties.modified, plus every property defined in the library (properties.rating, properties.status…). Select values read as option names. Markdown text can show the same values with {{rating}}.
- setProperty(name, value): changes a property of this note by key or name. The value must fit the property's type (number, text, checkbox true/false, "YYYY-MM-DD" date, select option name, or an array); null clears it. A property the library doesn't have yet is added, typed from the first value (number, text, checkbox, date, url, or a list of one of those); errors show in the block.
- const [rating, setRating] = nox.useProperty("rating") gives you a Solid signal pair. Each property updates independently.
- rating() is the value to display. rating.shared() reads the note value under any preview. rating.previewing() is true during a preview, even for a preview of null. All three are reactive.
- setRating(value) publishes to this note, including other blocks, canvas embeds, the Properties panel and {{rating}}. The change appears immediately. Rejected writes roll back and show an error.
- setRating.preview(value) updates only this block's rating() and properties.rating. It never saves or creates a property. Both setters accept a value, null to clear, or an updater of the displayed value.
- setRating.commit() publishes the preview once. setRating.cancel() restores the latest shared value. Both do nothing without a preview. Reloading discards previews.
- Global equivalents: setProperty.preview("rating", 4), setProperty.commit("rating"), setProperty.cancel("rating"). The older .soft spelling still works.

For hover, display the preview and compare clicks with the shared value. A click works even without a preceding hover, including keyboard activation.

```jsx
const [rating, setRating] = nox.useProperty("rating");
<button onPointerEnter={() => setRating.preview(5)}
        onPointerLeave={setRating.cancel}
        onClick={() => setRating(rating.shared() === 5 ? null : 5)}>
  {rating() === 5 ? "★" : "☆"} 5 stars
</button>
```

For sliders, preview on input, commit on change, and cancel on Escape.

## Component library

Reusable components are interactive notes marked as components (meta.component in node.json, with props: [{ name, type, default, description }]). The note's title is the component name and its index.jsx is the component (a default export). Solid blocks and interactive notes use them by name without importing: `<ProgressBar value={properties.progress} />`. Components can use each other. Editing a component updates every use.
