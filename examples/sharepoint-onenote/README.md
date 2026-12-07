# SharePoint OneNote explorer

A standalone, read-only browser for OneNote storage under a SharePoint Online tenant’s `/sites/` namespace. The **SharePoint /sites/** tab groups indexed `.one` sections and `.onetoc2` notebook indexes by site and folder. Select a folder and use **Read folder from SharePoint** to see its direct files and folders, or enter a known site path and notebook folder manually. Folder paths are decoded, so type spaces, apostrophes, and percent signs directly.

SharePoint search depends on the tenant index and the signed-in user’s access. A folder may be visible through direct enumeration even when missing from search. A `.one` entry represents a section file. To view its pages, follow the SharePoint link. **Obsidian imports** browses the existing `OneNote/` folder inside a configured vault, with links to imported pages. That local view includes any notebooks already imported there, regardless of cloud origin.

Select a `.one` section to see its complete SharePoint file URL, the current account’s effective edit permission, and whether the file inherits permissions. If edit access is missing, send that URL to the notebook or site owner when requesting access. Use OneNote to edit the notebook. The explorer uses a read-only token and checks the SharePoint list item’s `EditListItems` permission without attempting a write. OneNote locks and sync restrictions are outside that check. [Microsoft’s effective permissions reference](https://learn.microsoft.com/en-us/openspecs/sharepoint_protocols/ms-csomspt/942e342a-4e69-4a91-86e0-a53603868277)

## My OneDrive

**My OneDrive** browses the default drive of the account that supplies the Microsoft Graph token. This can be your Microsoft 365 OneDrive or a personal Microsoft account. Open a notebook package or folder to find its `.one` sections. When Graph exposes a binary section, the same analyzer reads it. Some notebook packages do not expose section files through Graph.

Set `ONEDRIVE_GRAPH_TOKEN_FILE` or `ONEDRIVE_GRAPH_TOKEN` to a separate delegated Graph token with `Files.Read`. For a personal Microsoft account, obtain it using a public-client app registration that supports personal Microsoft accounts and the `consumers` authority. For your organizational account, the existing diagnostics `bun run auth graph` helper works with its configured tenant. The OneDrive view links to the file when Graph provides a browser URL. Check **Manage access** there for editing rights. Use OneNote to make changes. [Microsoft Graph drive-item listing](https://learn.microsoft.com/en-us/graph/api/driveitem-list-children) and [sharing permissions](https://learn.microsoft.com/en-us/graph/api/driveitem-list-permissions).

## Analyze a binary section

Choose **Read page text and file structure** on a SharePoint section, or open **Analyze a OneNote section** and choose a local `.one` file. The report shows recovered typed paragraphs and expandable storage records with byte locations, links between file-node fragments, revision roots and dependencies, object IDs, and property values or references. The 32 MiB input is processed by the local server. The analyzer does not save the file or send it to a third-party parser.

The analyzer uses the existing OneNote Sync parser. It shows the structures exposed by that parser. Unknown binary property payloads are summarized by size, nested property sets by presence, and ink and images are not transcribed. FSSHTTPB files expose object spaces and revisions through a storage index rather than desktop revision-store fragments. [OneNote revision store specification](https://learn.microsoft.com/en-us/openspecs/office_file_formats/ms-onestore/)

## Stage a test revision

After analyzing an FSSHTTPB section, choose **Add test revision to a copy**. This uses OneNote Sync’s native revision writer to add a native text box with a timestamped marker below the first writable page’s existing content. The explorer reopens the candidate, displays its revised page text and revision manifest, and offers a downloadable `.one` copy to try in OneNote. Staging itself only reads the source. The report highlights the new box and opens the page containing it.

After staging a SharePoint section, **Push test copy to SharePoint** uploads the generated `.one` bytes directly as a new file beside the original. It reads the uploaded file back and verifies the marker before offering **Open test page in OneNote**. The writer adds the box to the copy’s current object group while preserving its existing revision manifests. SharePoint upload requires delegated `AllSites.Write` and permission to add a file to the destination folder.

## Export an Itonox canvas

With the explorer running on the same Mac at `http://127.0.0.1:4179`, open a canvas in Itonox and choose **Export canvas to OneNote** from the command palette. Enter the decoded SharePoint path to a `.one` section. **Upload copy** adds the canvas as a PNG to the first writable page in a new `.one` file beside the selected section. **Open in OneNote** appears after the uploaded bytes pass readback. This uses the same delegated SharePoint sign-in and requires a section the binary writer can stage.

## Run locally

Requires Bun. The server binds to `127.0.0.1:4179`. Run the following in a Rex tab from this directory. The referenced diagnostics project already has a Microsoft device-code sign-in helper and the tenant configuration.

```sh
DIAGNOSTICS="$HOME/Documents/Codex/2026-11-27/referenced-chatgpt-conversation-this-is-an-2/outputs/onenote-diagnostics"
export ONENOTE_VAULT="$HOME/Library/Mobile Documents/iCloud~md~obsidian/Documents"
export SHAREPOINT_TOKEN_FILE="$DIAGNOSTICS/sharepoint.token"
export ONEDRIVE_GRAPH_TOKEN_FILE="$DIAGNOSTICS/graph.token" # organizational account example
export ONENOTE_PARSER_DIR="$HOME/Projects/excalidraw-math/onenote-sync/packages/one-parser/src"
bun --env-file="$DIAGNOSTICS/.env" server.mjs
```

For a renewable session, run the following from the prototype directory in Rex. Set `ONENOTE_PARSER_DIR` as shown above. The session stays on this Mac in an owner-only file under `~/Library/Application Support/Itonox/OneNoteExplorer/`. The server refreshes access automatically until Microsoft requires another interactive sign-in.

```sh
bun --env-file="$DIAGNOSTICS/.env" microsoft-session.mjs sharepoint
bun --env-file="$DIAGNOSTICS/.env" microsoft-session.mjs graph
```

The sign-ins request separate resources. SharePoint requests delegated `AllSites.Write` for test-copy uploads. Graph requests delegated `Files.Read` for OneDrive browsing. Explicit token environment variables and legacy token files are also supported.

Bun test command from this directory is `bun test sharepoint.test.mjs onedrive.test.mjs`.

The discovery and file-browsing approach comes from the Obsidian OneNote Sync plugin and the OneNote diagnostics project. [SharePoint search REST](https://learn.microsoft.com/en-us/sharepoint/dev/general-development/sharepoint-search-rest-api-overview) and [ResourcePath](https://learn.microsoft.com/en-us/sharepoint/dev/solution-guidance/supporting-and-in-file-and-folder-with-the-resourcepath-api).

[OfficeIMO.OneNote’s file-header model](https://github.com/EvotecIT/OfficeIMO/blob/master/OfficeIMO.OneNote/Reading/OneNoteFileHeader.cs) is a reference for the inspector’s header fields. [OfficeIMO.Reader.OneNote](https://github.com/EvotecIT/OfficeIMO/tree/master/OfficeIMO.Reader.OneNote) is a reference for presenting readable text by current page alongside native storage metadata.
