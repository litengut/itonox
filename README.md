# Itonox

Itonox is an Electron notebook built around editable Excalidraw canvases, with standalone Markdown notes and a flat All Notes overview.

## Run locally

Use Node.js 22 or later and Bun to install dependencies, build, and launch Itonox. Electron runs the desktop window.

```sh
bun install
bun run dev
```

`bun run dev` opens Electron with Vite Fast Refresh. Renderer edits update in place where Fast Refresh can preserve state. Changes to the main process or preload rebuild and restart Electron. Development uses the regular Itonox notebook library and a separate Electron profile for browser data.

Use `bun run build` to build without launching, `bun run start` to launch an existing build, and `bun run typecheck` to check the desktop app.

Itonox opens to **All notes**, a flat grid with drawing previews for canvases and text previews for Markdown notes. Open a note to use the full window. Open the command palette with **⌘K** on macOS or **Ctrl+K** on Windows and Linux to return to **All notes**, rename the current note, find notes, jump to matching canvas elements, or switch canvas tools. Itonox saves notes in Electron’s local user-data directory.

- **Canvas text** supports the fork's MathJax modes, ASCII math, TeX, inline colors, and Markdown rendering. Select a text element and use **Render as Markdown** in its context menu. The text properties panel exposes the math modes.
- **PDF imports** accept page ranges and a column count. Itonox places rendered pages into the open canvas or creates a new canvas from All Notes. The overview and palette search the extracted page text.
- **Codex** uses the local Codex sign-in. Open **Show Codex** from the palette while viewing a note. The docked sidebar saves the conversation with the note and shows the active tool when Codex reads or edits it. Every turn attaches the live Excalidraw MCP server, with tools for reading, searching, adding elements, and editing text. Use **Index notes with Codex** in the palette to generate semantic search terms for new and changed notes. The local text index is available immediately.

## Storage and Git sync

Each note is saved as its own JSON file in `Itonox/library/notes` inside Electron’s user-data directory. Canvas elements, embedded files, Markdown text, and saved Codex chat stay with their note. Itonox imports older `notes.json` libraries once and leaves the original file as a backup.

To sync, create an empty Git repository or choose a dedicated branch that contains only Itonox note files. Open **Git sync settings** from the command palette and enter the remote and branch. Use your existing SSH key or Git credential helper for authentication. Use **Sync notes with Git** in the palette or click the sync icon in All Notes. Sync commits local changes, merges remote changes, then pushes the result. If Git reports a conflict, Itonox stops the merge and preserves both versions in Git. Notes and their history are sent to the configured remote.

## Source

The monorepo includes the normal Excalidraw editor from the user's `excalidraw-math/excalidraw-zsviczian` snapshot at parent commit `bf3fc5a`. Itonox consumes the editor directly from workspace source. The standalone PDF port lives in `packages/itonox-pdf` and follows the page rendering and import workflow in Obsidian Excalidraw's `EmbeddedFileLoader` and `InsertPDFModal`.

One-node integration is reserved for a future pass.
