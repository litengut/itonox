# Interactive notes and embeds

An interactive note is a full Solid view with its own source, metadata, assets and state. Use it for a board, dashboard or searchable list. Use a [Solid block](solid-blocks.md) when the control belongs in a paragraph of Markdown.

## Build a note finder

1. Choose **New interactive note**. Nox opens the assistant alongside the new note.
2. Ask “Build a searchable list of my notes with title, hover preview and an Open button. Remember the filter only on this device. Leave my notes unchanged.”
3. Inspect **Source** to see the implementation. **Run** shows the result. Try a search, clear the filter and open a match. **Reload** restarts the view.
4. To reuse the view on a drawing, open a canvas, choose **Embed interactive note** and pick the note. Check that the view fits its smaller frame.

For the JSX implementation, see the [SDK note finder](interactive-sdk.md). Follow the same workflow to change an existing view. Tell the assistant which state to preserve. The Source view displays the code. The built-in agent can read diagnostics and edit it.

## Choose where data belongs

| Example | Storage |
| --- | --- |
| Open menu or unsaved input | Solid signal for the current render |
| Filter or zoom remembered on one device | `itonox.useLocalState` |
| Board columns or saved presets | `itonox.useSyncedState`, saved as a property of the note |
| Status, priority or due date shared with the notebook | [Note properties](properties.md) |
| Image or data file bundled with this view | `itonox.assets()` and `itonox.asset(name)` |

Keep state keys stable across code edits. For a live list, call `itonox.useNotes` or `itonox.useNote` and read the returned accessor in JSX. Handle empty lists and deleted notes. Use [shared components](component-library.md) for UI that appears in several views.

## Review and troubleshoot

Reading, filtering and opening notes need no write permission. Creating notes or changing other notes through the SDK requires `notes:write`. Bind those operations to deliberate actions. For editing this note's values, use the [property API](property-previews.md).

Each view runs inside a sandbox. Approvals for source, dependencies and permissions are device-local. Review unfamiliar code and requested permissions before choosing **Trust and run**. Approved code can read notes. Synced changes can require a new review. The starter and interactive note edits made by the built-in agent can run automatically.

If rendering fails, inspect the error and **Source**. **Fix with AI** can help diagnose a failure. For missing assets, check the exact name against `itonox.assets()`. For a failing embed, open the original note and test it there. See the [interactive SDK](interactive-sdk.md) for globals, timers, cleanup, drag and drop and API signatures.
