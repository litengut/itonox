# Nox

Nox is an Electron notebook built around editable Excalidraw canvases, with standalone Markdown notes and a flat All Notes overview.

Open the [Nox handbook](docs/README.md) for feature guides, keyboard shortcuts and working Solid examples. The built-in assistant can read and search the same guides.

## Run locally

Use Node.js 22 or later and Bun to install dependencies, build, and launch Nox. Electron runs the desktop window.

```sh
bun install
bun run dev
```

`bun run dev` opens Electron with the Vite dev server. Renderer edits reload the window. Changes to the main process or preload rebuild and restart Electron. Development uses the regular Nox notebook library and a separate Electron profile for browser data.

Use `bun run build` to build without launching, `bun run start` to launch an existing build, and `bun run typecheck` to check the desktop app.

The renderer is written in [Solid 2](https://github.com/solidjs/solid) with `@ui-sdk/solid` components and lucide icons. Excalidraw stays a React component, mounted as an island from `src/canvas/`. `vite-solid.ts` compiles the app's `.tsx` files with Solid's Babel compiler; files named `*.react.tsx` go through the React plugin instead.

The interface follows the Zen browser's design: a floating sidebar and content card on a grainy, sandy gradient, in light or dark.

- **Spaces** are separate sidebars, each with its own tabs, pinned notes, saved property and tag queries, icon and tint color. Swipe horizontally with two fingers on the sidebar to move between spaces, use the space icons at the bottom of the sidebar, or press **⌘⌥←/→** (**Ctrl+Alt+←/→** elsewhere). **Essentials** are notes pinned above every space.
- **Tabs** open as a preview when you single-click a note, and stay when you edit them or double-click. Drag tabs to reorder them, pin them, or move them to another space from their context menu. **⌘[** and **⌘]** go back and forward.
- **Compact sidebar** (Settings or the toggle at the top left) hides the sidebar until you move the pointer to the window's left edge.

Nox opens to **All notes**, a flat grid with drawing previews for canvases and text previews for Markdown notes. Open a note to use the full window. Open the command palette with **⌘K** on macOS or **Ctrl+K** on Windows and Linux to return to **All notes**, rename the current note, find notes, jump to matching canvas elements, or switch canvas tools. See [Storage and sync](docs/sync.md) for the active notes folder.

- **Markdown notes** open in Live mode. Click formatted text to edit its markup, fold sections with the chevrons, or use Source to see every marker. Type `/` at the start of a line to insert a block and `[[` to link a note by title. Use ⌘-click to follow a link while editing, ⌘Enter to check a task, and ⌘⇧P to switch between editing and Preview. On Windows and Linux use Ctrl in place of ⌘.
- **Properties** are shared across the library. Manage them under **Settings → Properties**, or expand **Properties** on a note and choose **Add property**. Tags is a built-in multi-select. Adding a tag such as `project:alpha` keeps it literal. Use the Project property to assign an option, and search for `#project:alpha` to match the literal tag. Created, Modified and Last opened are read-only. Last opened stays on this device.
- **[Property previews in Solid blocks](docs/property-previews.md)** let you try a value locally before saving it. The guide includes a star rating and a slider you can paste into a note.
- **Arrays** keep the order of their text, number, date, checkbox or URL values, including duplicates. Drag a handle or focus it and press ↑ or ↓ to reorder items.
- **Property search** supports queries like `#work`, `status:"In progress"`, `has:deadline`, `scores:>90`, `authors.length:>2` and `resources:empty`. Combine conditions in the sidebar with `&`, `|`, `!` and parentheses. Use **Group by** on a saved query to organize its results by property.
- **Existing libraries** upgrade on first open. Plain tags stay in Tags and `name:value` entries become multi-select properties. Nox backs up affected note metadata and settings under `property-backups` in the app data folder before writing the new format. Definitions live in `notes/properties.json`. Use the updated app on every device that syncs the library.
- **Canvas text** supports the fork's MathJax modes, ASCII math, TeX, inline colors, and Markdown rendering. Select a text element and use **Render as Markdown** in its context menu. The text properties panel exposes the math modes.
- **PDF imports** accept page ranges and a column count. Nox places rendered pages into the open canvas or creates a new canvas from All Notes. The overview and palette search the extracted page text.
- **Claude sidebar** uses your local Claude Code sign-in through the Claude Agent SDK (Claude Opus 5.5). Open **Show Claude** from the palette (⌘⇧J) while viewing a note. The conversation is saved with the note. Claude works through in-process Nox tools: it reads, searches, adds, edits and deletes canvas elements, appends Markdown, and sets note properties and tags. It has no file or shell access. The sidebar streams Claude's reply and its steps live. It also offers New chat, Retry, and starter prompts for the note.
- **AI index** runs automatically in the background about 12 seconds after edits settle. Each note gets a one-sentence description (shown on All Notes cards), a summary, search keywords, and up to four tags. The tagger reuses your existing tags where they fit, and it never adds back a tag you removed. Toggle **automatic AI indexing** and **automatic AI tagging** from the palette, or use **Index and summarize notes with Claude** to run it right away.

## Storage and Git sync

Each note is saved as its own JSON file in `~/Documents/Nox/notes`. To use a different folder, go to **Settings → Notes folder → Change…**. The library moves to an empty folder you pick, or Nox opens a folder that already holds Nox notes. Libraries in the old location (`Itonox/library` inside Electron’s user-data directory) move automatically on first launch. Canvas elements, embedded files, Markdown text, and saved Claude chats stay with their note. Nox imports older `notes.json` libraries once and leaves the original file as a backup.

To sync, create an empty Git repository or choose a dedicated branch that contains only Nox note files. Open **Git sync settings** from the command palette and enter the remote and branch. Use your existing SSH key or Git credential helper for authentication. Use **Sync notes with Git** in the palette or click the sync icon in All Notes. Nox also commits your changes automatically to the library's local Git repository about 30 seconds after you stop editing and when you quit, with a message naming the edited notes, so you get version history even without a remote. Turn this off with **Commit changes automatically** in Git sync settings. Sync then only needs to merge and push. Use **Test connection** in the settings dialog to check the remote before the first sync. Sync commits local changes with a message naming the edited notes, merges remote changes, then pushes the result. If the same note changed in both copies, the most recently edited version keeps its place and the other is saved as a separate "(conflict copy)" note, so no edits are lost. Settings → Git sync shows when you last synced, how many notes have unsynced changes, and the last error. Notes and their history are sent to the configured remote.

## Source

[View the desktop architecture diagram](docs/architecture.svg) to trace a note edit from the Solid renderer through Electron IPC to the local library. Explore the [interactive package and extension map](docs/packages.html) locally in a browser.

The monorepo includes the normal Excalidraw editor from the user's `excalidraw-math/excalidraw-zsviczian` snapshot at parent commit `bf3fc5a`. Nox consumes the editor directly from workspace source. The standalone PDF port lives in the built-in PDF extension (`extensions/pdf`) and follows the page rendering and import workflow in Obsidian Excalidraw's `EmbeddedFileLoader` and `InsertPDFModal`.

One-node integration is reserved for a future pass.
