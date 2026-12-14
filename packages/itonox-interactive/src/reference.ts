/**
 * What an interactive note's code can use, for Claude (returned by the
 * interactive_docs tool with topic "itonox"). Keep in sync with
 * src/renderer/globals.ts and src/renderer/sdk.ts.
 */
export const interactiveReference = String.raw`# Interactive notes

An interactive note is a folder: index.jsx (a Solid 2 component), node.json (title, tags, description, permissions), state.json (values saved with itonox.useSyncedState) and assets/ (images and data files). It renders in the note view like any other note.

## index.jsx

- Default-export the component: \`export default function View() { … }\`. Helper components and functions can live in the same file.
- Do not write import statements: everything below is already global. Imports are a compile error.
- JSX is compiled with Solid 2 (not React): components run once, and reactivity comes from signals. TypeScript syntax is allowed.
- Style with Tailwind CSS classes. Every Tailwind utility works (including arbitrary values like w-[calc(100%-2rem)] and variants like hover:, dark:, data-open:), plus the app's tokens: bg-surface, bg-surface-2, bg-field, bg-hover, bg-accent, text-accent-fg, text-fg, text-fg-muted, text-fg-faint, border-border, bg-danger-soft, text-danger, text-success, text-warning, shadow-card, shadow-popover, rounded-sm/md/lg, font-mono. Prefer the tokens so the note matches light and dark mode and the space tint.
- The note fills the content card. Give the root element its own padding (p-6 is typical) and let it scroll if it can grow.

## Globals

Solid 2 (from solid-js): createSignal, createMemo, createEffect, createStore, createRoot, createContext, useContext, onCleanup, onSettled, untrack, flush, For, Show, Switch, Match, Repeat, Errored, Loading, mapArray, reconcile, snapshot, …, plus Portal and Dynamic from @solidjs/web. Also as namespaces: Solid, Web.

UI: every @ui-sdk/solid component and controller, unstyled (UI.Select, UI.SelectTrigger, UI.Dialog, UI.Tabs, UI.Slider, UI.Tooltip, …). Call interactive_docs with a component name ("select", "slider", …) before using one you have not used. Style its parts with Tailwind classes and its data- state attributes (data-highlighted:, data-open:, data-checked:, …).

Kit: the app's styled pieces, already matching Nox:
- Kit.Button (variant: primary | secondary | outline | ghost | destructive | link; size: xs | sm | md | lg | icon-xs | icon-sm | icon), Kit.buttonClass(variant, size, extra)
- Kit.Dialog, Kit.DialogContent, Kit.DialogTitle, Kit.DialogDescription, Kit.DialogHeader, Kit.DialogFooter, Kit.DialogClose
- Kit.Menu, Kit.MenuTrigger, Kit.MenuContent, Kit.MenuItem, Kit.MenuSeparator, Kit.MenuGroup, Kit.MenuGroupLabel, Kit.MenuSub, Kit.MenuSubTrigger, Kit.MenuSubContent
- Kit.Popover, Kit.PopoverTrigger, Kit.PopoverContent, Kit.Tooltip, Kit.TooltipTrigger, Kit.TooltipContent
- Kit.Markdown (props: text), Kit.markdownToHtml(text), Kit.Kbd
- Kit.NotePreview (props: noteId, children, side?: "top" | "bottom" | "left" | "right", align?: "start" | "center" | "end", delay?, closeDelay?, disabled?, class?, contentClass?): wraps any card, row, or link representing a note and shows a rich hover preview (canvas thumbnail, Markdown excerpt, description, tags, and an Open button) when hovered. Kit.NotePreviewCard (props: noteId, class?, onOpen?) renders the preview card directly.
- Kit.createDragDrop({ onDrop(item, target), onNoteDrop?(noteId, target), canDrop?(item, target) }) + Kit.Draggable (props: dnd, item, label?, disabled?, class?, children) + Kit.DropZone (props: dnd?, id?, onNoteDrop?(noteId), class?, children): pointer-based drag-and-drop that works reliably in standalone notes and Excalidraw embeds, renders a floating ghost, suppresses NotePreview while dragging, and sets data-dragging on the source and data-over on the hovered drop zone (style with data-dragging:opacity-40 and data-over:bg-accent/10). Pass onNoteDrop on createDragDrop or directly on a standalone DropZone to accept notes dragged in from the sidebar, tabs, Essentials, or tag folders. Always prefer this over HTML5 draggable/onDragStart/onDrop.
- Kit.styles: class strings fieldInput, field, fieldLabel, popupSurface, popupItem, checkbox, checkboxIndicator, switchRoot, switchThumb, segmented, segmentedIndicator, segmentedItem, alert(tone)
- cn(...classes): joins and merges Tailwind classes.

Icons: <Icon icon={Icons.Check} size={16} class="text-fg-muted" />. Icons holds every lucide icon by PascalCase name.

lib: lib.dateFns (all of date-fns: format, addDays, differenceInDays, …).

Timers: setTimeout, setInterval, requestAnimationFrame (and their clear/cancel functions) are scoped to the note. They stop automatically when the note closes or reloads, so animation and simulation loops never leak, and errors in their callbacks show in the note's error panel. For listeners on window or document, pass { signal: itonox.signal } or remove them in onCleanup.

console: console.log/info/warn/error work and are recorded; read_interactive_note shows the latest entries.

## itonox (the notes SDK)

Reading notes is always allowed. Changing notes requires "notes:write" in permissions (set with create_interactive_note or edit_interactive_note).

- itonox.useNotes(query?) → accessor of NoteInfo[]. query uses the search syntax: "#project/alpha" (tag), "#status:done" (data tag), free text, "created:2026-01-31". It may be a string or a function returning one (reactive). Without a query: every note, newest first.
- itonox.useNote(id) → accessor of NoteInfo | undefined.
- itonox.getNotes(query?) / itonox.getNote(id): the same, read once without tracking (for event handlers).
- NoteInfo: { id, title, kind: "canvas" | "markdown" | "interactive", tags: string[], created: "YYYY-MM-DD", updated: number (ms), description?: string, markdown?: string (Markdown notes), text: string (plain-text preview) }.
- itonox.tags() → accessor of all tags in the sidebar: { tag, color?, icon? }[].
- itonox.updateNote(id, { title?, markdown?, tags?, addTags?, removeTags? }) (notes:write). tags replaces all tags; addTags/removeTags change some. Markdown only on Markdown notes. Data tags are "name:value" (status:done), so moving a card between columns is removeTags: ["status:todo"], addTags: ["status:done"].
- itonox.createNote({ kind?: "markdown" | "canvas", title, tags?, markdown? }) → id (notes:write).
- itonox.openNote(id): show a note to the user.
- itonox.self() → accessor of this note's NoteInfo plus { permissions, assets }.
- Where data lives: domain data (tasks, statuses, items) belongs in notes and their tags, through useNotes and updateNote, so the rest of the app sees it. Component state goes in one of these:
  - itonox.useLocalState(key, initial) → [get, set], like createSignal but remembered on this device only: the open tab, filters, zoom, playback position.
  - itonox.useSyncedState(key, initial) → [get, set], saved in the note's state.json and synced with it: durable settings such as the chosen project tag, columns, or presets. JSON values only, at most 64 KB, written about a second after the last change. Never per-frame simulation state.
- itonox.signal: an AbortSignal aborted when the note unmounts. Pass it to window/document listeners and fetch: window.addEventListener("resize", onResize, { signal: itonox.signal }).
- itonox.asset(name) → URL of assets/<name> (for <img src>, fetch, CSS url()). itonox.assets() lists them.
- itonox.appearance() → "light" | "dark".

## Solid 2 cheat sheet

\`\`\`jsx
export default function Board() {
  const [filter, setFilter] = createSignal("");
  const tasks = itonox.useNotes(() => "#project/alpha " + filter());
  const done = createMemo(() => tasks().filter((n) => n.tags.includes("status:done")).length);
  const [speed, setSpeed] = itonox.useSyncedState("speed", 1);

  let canvas;
  onSettled(() => {
    const ctx = canvas.getContext("2d");
    const frame = (t) => { /* draw with speed() */ requestAnimationFrame(frame); };
    requestAnimationFrame(frame); // stops by itself when the note closes
  });

  return (
    <div class="flex flex-col gap-4 p-6">
      <div class="h-2 overflow-hidden rounded-full bg-field">
        <div class="h-full bg-accent transition-[width]" style={{ width: (100 * done() / Math.max(1, tasks().length)) + "%" }} />
      </div>
      <input class={Kit.styles.fieldInput} value={filter()} onInput={(e) => setFilter(e.currentTarget.value)} />
      <For each={tasks()} keyed={(note) => note.id}>
        {(note) => (
          <Kit.Button variant="ghost" onClick={() => itonox.openNote(note().id)}>
            <Icon icon={Icons.FileText} /> {note().title}
          </Kit.Button>
        )}
      </For>
      <Show when={tasks().length === 0}><p class="text-fg-muted">No tasks yet.</p></Show>
      <canvas ref={canvas} width={400} height={200} class="rounded-md bg-surface-2" />
    </div>
  );
}
\`\`\`

- Read signals by calling them: count(), not count. Never destructure props (props.value stays reactive; const { value } = props does not).
- <For each={list()}>{(item, index) => …}</For> passes the item itself and index as an accessor (index()). With keyed={(item) => item.id}, rows stay mounted while their data changes and the item becomes an accessor: (note) => note().title. Prefer keyed for notes, since a note's info object changes whenever the note is edited. <Repeat count={n}>{(i) => …}</Repeat> renders by index.
- createEffect takes two functions: createEffect(() => source(), (value) => { side effect; return cleanup? }). Do not set signals inside the first function.
- onSettled(fn) runs after the component is in the DOM (use it for refs, canvas setup, measuring). onCleanup(fn) runs when it unmounts.
- Events: onClick, onInput, onPointerDown, … (lowercase DOM names also work: on:click). class, not className. style takes an object with CSS property names ("background-color") or a string.
- Errors thrown while rendering show an error panel with a "Fix with Claude" button; the rest of the app keeps running. Loops that run longer than about three seconds without yielding are stopped.

## Solid blocks in Markdown notes

A \`\`\`solid fence in a Markdown note runs as a small sandboxed component inside the note (a plain \`\`\`jsx fence stays display-only code). Give each block a stable id in the fence info: \`\`\`solid id="budget". The code needs no export: its statements run and the last expression (or a top-level return) is rendered.

\`\`\`solid id="counter"
const [n, setN] = itonox.useSyncedState("n", 0);
<Kit.Button onClick={() => setN(n() + 1)}>Clicked {n()} times</Kit.Button>
\`\`\`

Blocks you write or change don't run until the user reviews them and clicks "Run this code" in the block, so tell them to. Ids must not contain "@".

Blocks have the same globals as interactive notes, with state scoped to the note and block id (useSyncedState is saved in the note, useLocalState on this device), no notes:write permission, plus:
- properties: the note's properties as a reactive read-only object: properties.title, properties.tags, properties.created, properties.modified. Markdown text can show the same values with {{title}}.
- setProperty(name, value): not available yet (custom properties are coming); it reports an error.

## Component library

Reusable components live in notes/components/<Name>/index.jsx (a default export) with component.json ({ description, props: [{ name, type, default, description }] }). Solid blocks and interactive notes use them by name without importing: <ProgressBar value={properties.progress} />. Components can use each other. Editing a component updates every use.
`;
