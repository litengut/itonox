# Storage, Git sync and OneNote

Nox saves edits locally. Git sync exchanges the library with a repository. OneNote sync connects canvases to pages in selected SharePoint notebooks. Enabling one does not configure the other.

## Find or move a library

Open **Settings → Notes folder** to check the location. The default is `~/Documents/Nox/notes`. Use **Change…** to select a new location. An empty destination allows the library to move. A destination that already contains Nox notes opens that library.

Keep a backup of the full library before a migration. Markdown and canvas notes use JSON files. Interactive notes, including library components, use folders with source, metadata and assets. The library also contains `properties.json` and spaces. A single Markdown export cannot recreate all of these. Last-opened data, block approvals and device preferences stay on the device.

Older property migrations can convert legacy key-value tags to choices. The app backs up affected metadata and settings under `property-backups` in its app data folder. Update each device before sharing a migrated library.

## Connect a Git remote

1. Enable the Git extension and choose **Git sync settings**. Use an empty repository or a dedicated branch for the notebook. The remote receives note content, history and saved conversations. Check who can access it.
2. Enter the remote and branch. Use your existing SSH key or credential helper. Select **Test connection** before syncing.
3. Choose **Sync notes with Git** or use the sync control in All notes. Check **Settings → Git sync** for the last sync, unsynced changes and errors.

With **Commit changes automatically** enabled, Nox makes local commits after edits settle and when quitting. A local commit alone does not publish changes. Sync commits outstanding edits, merges remote changes and pushes the result.

If the same note changed on both sides, look for a separate “(conflict copy)” alongside the newer version. A banner above either note offers **Keep this**, **Keep other**, **Keep both** and **Open other**; OneNote adds **Keep local & overwrite OneNote**. The same banner handles OneNote conflict copies. If a connection fails, verify the remote, branch and credentials and retry **Test connection**.

## Connect OneNote

1. Enable the OneNote extension. In **Settings → OneNote sync**, enter the SharePoint origin and the Entra client and tenant settings required by your organization. Select **Save connection** and **Sign in**.
2. Choose **Refresh list**, select notebooks and use **Pull from OneNote (download only)** to download changes without pushing local edits.
3. For two-way updates, use **Enable write** if shown and choose **Sync OneNote notebooks**. To send a drawing to a section, open it and choose **Export canvas to OneNote**. Synced pages show their place in the read-only `onenote-path` property; dropping a note on a section in the OneNote tree uploads it.

Use the OneNote sidebar tree to navigate notebooks, sections and pages. **Open in OneNote** opens the linked content. The conflict banner lets you view the counterpart. **Keep both** retains separate versions. **Use OneNote version** takes the remote version. **Keep local & overwrite OneNote** writes your local version over the remote page. Review both before choosing a replacement.

See [Canvas and file exchange](canvas.md) for individual imports and exports.
