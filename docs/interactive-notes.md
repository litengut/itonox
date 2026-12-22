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
| Filter or zoom remembered on one device | `nox.useLocalState` |
| Board columns or saved presets | `nox.useSyncedState`, saved as a property of the note |
| Status, priority or due date shared with the notebook | [Note properties](properties.md) |
| Image or data file bundled with this view | `nox.assets()` and `nox.asset(name)` |

Interactive notes follow the Nox look by default: a dot-grid stage (`bg-dots`) with content floating on it, quiet card sections with small uppercase labels, Zen switches and segmented controls, option tiles and styled dropdowns from `Kit`. The [interactive SDK](interactive-sdk.md#design-language) lists the pieces.

Keep state keys stable across code edits. For a live list, call `nox.useNotes` or `nox.useNote` and read the returned accessor in JSX. Handle empty lists and deleted notes. Use [shared components](component-library.md) for UI that appears in several views.

## Review and troubleshoot

Reading, filtering and opening notes need no write permission. Creating notes or changing other notes through the SDK requires `notes:write`. Bind those operations to deliberate actions. For editing this note's values, use the [property API](property-previews.md).

Each view runs inside a sandbox. Approvals for source, dependencies and permissions are device-local. Review unfamiliar code and requested permissions before choosing **Trust and run**. Approved code can read notes. Synced changes can require a new review. The starter and interactive note edits made by the built-in agent can run automatically.

If rendering fails, inspect the error and **Source**. **Fix with AI** can help diagnose a failure. For missing assets, check the exact name against `nox.assets()`. For a failing embed, open the original note and test it there. See the [interactive SDK](interactive-sdk.md) for globals, timers, cleanup, drag and drop and API signatures.

## Export or publish a website

Open an approved interactive note and choose **Publish**. Under **Include data**, select assets and any Markdown notes the site needs. Selected notes include their ID and title. Full text and additional fields are optional. Review the selection carefully. Anyone who can view the page can inspect the shipped code and data.

Choose **Preview**, then **Export HTML ZIP**. Extract the archive and serve its self-contained `index.html` at any static site root or subfolder. ZIP copies have no access controls. Changes to the hosted site's permissions cannot revoke copies someone already downloaded. The website stores visitor changes in that browser. It cannot open the desktop editor or write to your notebook.

### Connect one Cloudflare Worker

Choose **Sign in with Cloudflare** in the Publish dialog or under **Settings → Publishing**. Approve access in your browser. Nox detects your account and asks you to choose only if you have several. Nox creates the shared Worker and private storage, then encrypts the publishing key on your device. The Publish dialog stays open while you approve access and continues with the address and access level once the Worker is connected. The Publish dialog and settings show the connected account and Worker address. Use **Check connection** and **Update Worker** beside the address in either place. This panel lists the current notebook's published sites.

In the note's **Publish** dialog, choose a domain and, for Public or Link sites, a path. An empty path uses the note title. To use a custom domain, first add it to the Worker in the Cloudflare dashboard. When HTTPS is active, add it under **Settings → Publishing → Domains**.

Choose who can see the site:

- **Public**: listed on the domain's index page.
- **Link**: uses your chosen address and is not listed.
- **Unlisted**: uses a random address. Anyone with the link can open it.
- **Password**: uses a random address and requires a shared password of at least 12 characters.

Choose **Publish** after checking the preview. Use **Update website** for manual updates or enable **Update automatically** to upload subsequent saved edits to this interactive note without another preview. Selected snapshot data refreshes with those uploads. **Save sharing settings** changes the address or audience independently of draft edits. **Version history** restores an earlier build and pauses automatic updates. **Unpublish** takes the site offline and retains its stored versions. See [Cloudflare publishing](publishing.md) for diagrams of the infrastructure and both update flows.

Once a note is published, its toolbar button shows the site's state and opens a small popover. It shows a preview, the address and when the site was last updated, and lets you change who can see it, its domain and when it updates. A new access level or domain applies after you choose **Apply**. **Publish changes** uploads pending edits, and **All settings** opens the full dialog.
