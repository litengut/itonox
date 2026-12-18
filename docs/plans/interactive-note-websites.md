# Publish an interactive note as a website

## User flow

Open an interactive note and choose **Publish website** beside Run and Source. Review the included files and data, then preview the site as a visitor. Choose **Export HTML bundle** to save a ZIP or **Publish to Cloudflare** to deploy the same files directly. Export works without a Cloudflare account. Editing the original leaves the website unchanged until the author publishes again.

Start with one standalone interactive note per site in Nox desktop. Visitors can use its controls without installing Nox. Shared live data, collaboration, custom domains and publishing whole notebooks are outside the first release.

## 1. Build a portable site

- Add a website builder in `packages/itonox-interactive`. Reuse the trust checks in `renderer/build.ts` and compilation in `renderer/runtime.ts`, including referenced library components. Refuse unapproved code and surface build diagnostics before writing or uploading anything.
- Produce one immutable collection of relative paths, content types and bytes. Include a root `index.html`, browser runtime, compiled view, theme, fonts and selected note assets. Bundle dependencies locally. Reject unsafe paths and collisions. Exclude source maps, app settings and workspace paths.
- Adapt the existing sandbox protocol to a small browser host. Keep note code isolated from the desktop bridge. Support asset lookup and visitor-local state scoped to the site. Start synced state from approved snapshot values or note defaults. Visitor changes stay in that browser and never write back to Nox.
- Prove portability first with a counter using a shared component, a bundled image and persistent state. Serve the extracted bundle over static HTTP at both root and nested paths. Require no Nox process or external runtime downloads.

## 2. Review public data and preview

- Build the website payload from an explicit allowlist. Never serialize the running sandbox's notebook feed. Default to no other notes, private properties, saved state or device-local values. List assets and make clear that visitors can inspect all shipped code and data.
- For note queries, let the author select specific records and fields to freeze into a read-only snapshot. Show exactly what will ship. Flag missing inputs and unsupported operations such as opening the desktop editor or writing to the library. Provide actionable diagnostics for calls discovered during preview or at runtime.
- Add the dialog in `renderer/InteractiveView.tsx`. Preview the generated files in isolation with only the public data. Invalidate the preview when inputs change. Bind export and upload to the reviewed build so subsequent edits cannot silently change the payload.

## 3. Export the ZIP

- Use the desktop save dialog and write the reviewed files with `index.html` at the archive root. Handle cancellation, disk errors and incomplete writes. Offer **Show in folder** on success.
- Document extraction and static hosting in [Interactive notes](../interactive-notes.md). Treat double-clicking a local HTML file as a separate compatibility goal.

## 4. Publish directly to Cloudflare

- Use [Workers Static Assets direct uploads](https://developers.cloudflare.com/workers/static-assets/direct-upload/), Cloudflare's [recommended path for new static sites](https://developers.cloudflare.com/pages/get-started/direct-upload/). Keep the provider adapter in the Electron main process behind narrowly scoped bridge calls.
- Let the author select an account and site name and supply a scoped API token. Keep credentials out of note code, logs, sync and exports. Offer storage only when OS-backed secure storage is available and the author opts in.
- Show the destination and public visibility before confirmation. Create a dedicated site on first publish. Reject name collisions with unrelated Workers. Save the account and site identity locally per note after success. Confirm the target again on republish.
- Submit a file manifest, upload requested assets, finalize the static deployment and verify the public workers.dev URL. Show progress, **Open site** and **Copy URL**. Distinguish upload failures from a deployed site awaiting URL verification. Preserve the local export option throughout.

## 5. Release checks

- Compare extracted ZIP paths and file hashes with the upload manifest. Check appearance, interactions, reload persistence, mobile layout and offline asset availability after loading.
- Use a fixture containing unrelated private notes, hidden properties and mock credentials. Verify their absence from files, preview and outgoing requests. Exercise missing assets, untrusted components and unsupported SDK calls.
- Mock authentication failures, naming conflicts, interrupted uploads and retries. With an authorized disposable Cloudflare target, publish twice and confirm the same URL serves the updated site and removed files disappear.

Ship the portable preview and ZIP first, then connect Cloudflare to the verified builder. Both paths are complete when a visitor can use the same reviewed interactive note from either host.
