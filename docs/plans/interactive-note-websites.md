# Publish an interactive note as a website

## User flow

Open an interactive note and choose **Publish website** beside Run and Source. Review the included files and data, then preview the site as a visitor. Choose **Export HTML bundle** to save a ZIP or **Publish to Cloudflare** to choose an access level and URL, then deploy the same files directly. Export works without a Cloudflare account. Updates are manual unless the author enables automatic publishing for that note.

Use one shared Cloudflare Worker for all published notes. Each note gets a stable path such as `/dashboard/` or `/portfolio/` on the same host. ZIP exports remain standalone per note. Visitors can use the note’s controls without installing Nox. Shared live data, collaboration and publishing whole notebooks are outside the first release.

## 1. Build a portable site

- Add a website builder in `packages/itonox-interactive`. Reuse the trust checks in `renderer/build.ts` and compilation in `renderer/runtime.ts`, including referenced library components. Refuse unapproved code and surface build diagnostics before writing or uploading anything.
- Produce one immutable collection of relative paths, content types and bytes. Include a root `index.html`, browser runtime, compiled view, theme, fonts and selected note assets. Bundle dependencies locally. Reject unsafe paths and collisions. Exclude source maps, app settings and workspace paths.
- Adapt the existing sandbox protocol to a small browser host. Keep note code isolated from the desktop bridge. Keep note code in an opaque-origin sandbox because all paths share an origin. Let the host scope storage by publication ID and resolve assets only from that note’s manifest. Never serve user scripts or HTML as unsandboxed documents on the shared origin. Start synced state from approved snapshot values or note defaults. Visitor changes stay in that browser and never write back to Nox.
- Prove portability first with a counter using a shared component, a bundled image and persistent state. Serve the extracted bundle over static HTTP at both root and nested paths. Require no Nox process or external runtime downloads.

## 2. Review public data and preview

- Build the website payload from an explicit allowlist. Never serialize the running sandbox's notebook feed. Default to no other notes, private properties, saved state or device-local values. List assets and make clear that visitors can inspect all shipped code and data.
- For note queries, let the author select specific records and fields to freeze into a read-only snapshot. Show exactly what will ship. Flag missing inputs and unsupported operations such as opening the desktop editor or writing to the library. Provide actionable diagnostics for calls discovered during preview or at runtime.
- Add the dialog in `renderer/InteractiveView.tsx`. Preview the generated files in isolation with only the public data. Invalidate the preview when inputs change. Bind export and manual upload to the reviewed build so subsequent edits cannot silently change the payload.

## 3. Export the ZIP

- Use the desktop save dialog and write the reviewed files with `index.html` at the archive root. Handle cancellation, disk errors and incomplete writes. Offer **Show in folder** on success.
- Document extraction and static hosting in [Interactive notes](../interactive-notes.md). Treat double-clicking a local HTML file as a separate compatibility goal.

## 4. Publish through one shared Cloudflare Worker

- Set up one Worker and one private [R2 bucket](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/) for all notes. Deploy the routing code once and reuse it for every publication. Verify ownership before reusing a Worker. Keep setup credentials and authenticated upload requests in the Electron main process. Store secrets only with opt-in OS-backed secure storage.
- Show the full URL and access level before confirmation. Reserve a unique slug on first publish and persist its association with the publication ID. Keep the path stable across title changes. Reject reserved paths, traversal and conflicts with another note.
- Upload the reviewed files to an immutable version under the publication ID. Once complete, conditionally switch only that slug’s active version using the previous manifest ETag. Reject stale updates and leave the previous version live on upload failure. No other note needs rebuilding or redeploying.
- Serve a trusted host at `/<slug>/` and pin its assets to the selected version. Keep publishing endpoints authenticated and separate from public reads. Return 404 for unknown paths. Verify the published URL and offer **Open site** and **Copy URL**.

## 5. Choose access and URL per note

Place **Access** and **Note URL** together in the publish dialog. Show the resulting HTTPS link and audience before confirmation. Reopen with the saved settings. **Save sharing settings** changes the live policy or address without publishing draft edits. A ZIP is an unrestricted copy and carries no hosted access controls.

Use a single **Access** dropdown. Start new notes on **Private**. Show only the fields required by the selected option and block publishing until they are valid.

| Option | Who can view | Additional controls |
| --- | --- | --- |
| Private | Verified owner only | Show the owner account |
| Restricted | Owner and invited people | Add or remove verified email addresses |
| Password | Anyone who enters the password | Set or replace password |
| Unlisted | Anyone with the full link, including people it is forwarded to | Generate or rotate a random link and omit it from listings |
| Public | Anyone | No extra fields |

Keep the policy separate from the bundle. Resolve each request to a publication and enforce its current policy before serving HTML, assets or prior versions. Verify identity server-side for Private and Restricted. Rate-limit password attempts and store only salted password hashes. Scope sessions to the publication and policy revision. Deny missing policies, prevent shared caching of protected responses and invalidate old grants on changes. Explain that revocation cannot recall downloaded copies.

Under **Note URL**, choose a connected domain or **Add custom domain** and edit the path. Support three arrangements on the same Worker.

- Default address, such as `nox.account.workers.dev/dashboard/`.
- Shared custom domain, such as `notes.example.com/dashboard/` and `notes.example.com/portfolio/`.
- Dedicated domain or subdomain for one note, such as `portfolio.example.com/`. Reserve that hostname for this note.

Validate the hostname against the author’s Cloudflare zones. Explain that [Workers Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) route the entire hostname to the Worker. Refuse conflicting DNS records or existing sites. Confirm the hostname before connecting it and show DNS and certificate status. Keep the current URL active until HTTPS verification succeeds. Then switch the canonical address and reject obsolete routes, including alternate workers.dev and preview URLs. Never expose an unlisted note through a predictable root or slug. Disconnecting a shared domain requires moving its remaining notes first.

## 6. Connect updates to GitHub sync

Add an **Update mode** dropdown to each note’s publishing settings. Require an explicit first publication. Explain that automatic updates can go live without another preview, including changes received from collaborators.

| Mode | When Nox updates the published note |
| --- | --- |
| Manual (default) | The author previews the changes and chooses **Update website**. |
| On GitHub sync | Nox completes a successful [Git sync](../sync.md) with the configured repository and branch and the published inputs have changed. |
| On save | Local edits settle and save successfully. Combine rapid saves into one update. |

- Keep export, manual publishing and on-save updates available without Git. Store automatic publishing preferences on the authorizing device. Keep credentials, passwords, access rules and deployment settings out of the synced library.
- Have the Git extension report the synchronized commit after a successful push or incoming fast-forward. Build from that revision so later edits stay local. A local auto-commit, a failed sync or a push elsewhere on GitHub cannot trigger this mode.
- Compare each opted-in publication’s source, shared components, assets and approved snapshot inputs with the live build. Skip unchanged bundles and discard superseded jobs. Never publish a new note, conflict copy or additional data automatically.
- Pause affected updates for unresolved conflicts, untrusted code or changes to the approved data selection. Show **Review required** with the reason. Keep the current site live on failure and offer **Retry** independently of Git sync.
- Record the trigger, time, bundle hash and exact Git commit when available in deployment history. Let the author preview and restore an earlier R2 version without changing the notebook, current URL or access policy. Pause automatic updates after rollback until the author resumes them.

## 7. Release checks

- Verify all three modes with local saves, auto-commits, incoming changes, failed pushes, conflicting inputs and unchanged syncs. Check that edits made during sync stay out of that deployment. Restore a previous version and verify that the next sync leaves it in place.

- Exercise every dropdown option on default and custom hosts. Check direct asset requests, expired sessions, rotated links, policy changes, cached responses and attempts through alternate hosts. Verify ZIP export stays independent.
- Connect two notes to one domain and a third to its own subdomain. Check path collisions, DNS conflicts, failed certificate setup and changing one URL without affecting the others.

- Compare extracted ZIP paths and file hashes with the upload manifest. Check appearance, interactions, reload persistence, mobile layout and offline asset availability after loading.
- Use a fixture containing unrelated private notes, hidden properties and mock credentials. Verify their absence from files, preview and outgoing requests. Exercise missing assets, untrusted components and unsupported SDK calls.
- Mock authentication failures, naming conflicts, interrupted uploads and retries. With an authorized disposable Cloudflare target, publish two notes through the same Worker. Update one and verify its URL stays stable, removed files disappear from the active version and the other note’s files and visitor state remain unchanged. Check concurrent updates and cross-note storage isolation.

Ship the portable preview and ZIP first, then connect Cloudflare to the verified builder. Both paths are complete when a visitor can use the same reviewed interactive note from either host.
