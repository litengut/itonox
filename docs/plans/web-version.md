# Web version

**Proposed design.** Add `apps/web`: a small Node server that owns the notes library, and the existing Nox UI running in a normal browser tab. The server does what Electron's main process does today. The browser talks to it through the same `NoxBridge` interface, carried over a WebSocket instead of IPC.

The first release is for one person using their own server, on `localhost` or over a private network such as Tailscale. Accounts, collaboration, offline editing and a phone layout are not part of it.

## Why a server

| Option | What it takes | Verdict |
| --- | --- | --- |
| **Own server** (`apps/web`) | Replace Electron's IPC, windows and dialogs. The library, Git sync, note compiler, AI providers and semantic index already run in Node. | **Recommended** |
| Static site, notes in the browser | Rewrite `library.ts` for browser storage, replace the `git` command, and run the compiler in a worker. CLI-based AI and local semantic search have no equivalent. | Possible later behind the same bridge |
| Hosted service with accounts | Everything above plus tenancy, billing-grade isolation and a database | Not now |

## Where we start

`packages/nox` is already separate from `apps/electron`, and `noxViteConfig()` accepts an output folder, target and plugins from any host. The remaining desktop assumptions are:

| Assumption | Where | Change |
| --- | --- | --- |
| The bridge comes from the preload script | [`nox-core/src/bridge.ts`](../../packages/nox-core/src/bridge.ts) claims `window.noxClaim` when the module is evaluated | Install a web `noxClaim` before importing the app |
| ~~Handlers are inline `ipcMain` calls~~ | Were in `apps/electron/electron/main.ts` and `extensionHost.ts` | **Done (phase 1):** [`packages/nox-host`](../../packages/nox-host/src/host.ts) |
| ~~AI runs take a `WebContents`~~ | Were in [`nox-ai/src/runner.ts`](../../packages/nox-ai/src/runner.ts), its three providers, `generate.ts`, `main.ts`, and `nox-agent/src/indexing.ts` | **Done (phase 1):** they take a [`HostClient`](../../packages/nox-core/src/hostClient.ts) |
| Assets use `nox://` URLs | `sdk.ts` (`nox.asset`), Markdown images, the CSPs in `index.html` and `sandbox.html` | Resolve to HTTP when displayed |
| Extensions import `electron` | Git, Instagram, Map, OneNote, PDF and Publishing main halves, listed in [`electron/extensions.ts`](../../apps/electron/electron/extensions.ts) | The host takes the list of main halves as an argument, so a web server loads only the ones that work without Electron. Dialogs and native views go through `ext.nativeWindow(client)`, which only the desktop app supplies. The rest still need platform services, or to report the feature as unavailable |
| Preferences load synchronously | `loadPreferencesSync` | Fetch them before the app starts |

## Design

```text
browser tab                          Node server (apps/web)
packages/nox UI                      packages/nox-host
  └─ NoxBridge ── WebSocket ───────── handlers ── library, Git, AI, compiler
  └─ <img>, sandbox ── HTTP ───────── static files, note assets
```

### `packages/nox-host`

Holds the bridge handlers, input validation, write queue, agent runs, semantic index and extension activation. It never imports `electron`.

- [`channels.ts`](../../packages/nox-host/src/channels.ts) defines every fixed channel once: its name, kind (`invoke`, `send`, `sync` or `event`) and signature, taken from `NoxBridge`. It imports no runtime code, because the sandboxed Electron preload script bundles it.
- [`schemas.ts`](../../packages/nox-host/src/schemas.ts) holds the Zod argument schemas, one per request channel (the compiler checks none is missing). The host validates every call against them, whatever the transport.
- `createHost({ platform, extensions })` returns `invoke`, `send` and `sync` for the transport to call with the `HostClient` a call came from, plus `extensions.channels()` and `extensions.invoke()` for the dynamic `ext:<id>:<method>` channels, and `shutdown()`.
- Electron registers each channel from that table in [`ipc.ts`](../../apps/electron/electron/ipc.ts), and the preload script's calls get their names and types from it. A WebSocket transport does the same.

A client is whatever the host talks to: one window, or one browser session. `@nox/ai`, `@nox/agent` and the extensions see only this ([`hostClient.ts`](../../packages/nox-core/src/hostClient.ts)):

```ts
type HostClient = {
  id: string;
  send(channel: string, payload: unknown): void;
  isClosed(): boolean;
  /** Fires when the window closes, or a browser session ends for good. */
  onClose(listener: () => void): () => void;
};
```

Each app supplies a platform object (`HostPlatform`, in [`host.ts`](../../packages/nox-host/src/host.ts)):

```ts
type HostPlatform = {
  userData: string;
  profileDir: string; // semantic index, working folder of AI CLIs
  packaged: boolean;
  defaultLibraryFolder: string;
  logger: { scope(name: string): MainLogger };
  previewUrl(token: string): string;
  // Optional: a missing one makes that request fail with a clear error.
  nativeWindow?(client: HostClient): unknown;
  chooseFolder?(
    client: HostClient,
    options: FolderOptions,
  ): Promise<string | undefined>;
  openPath?(path: string): Promise<string>;
  capture?(client: HostClient, rect: Rect): Promise<string>;
  setWindowButtonsVisible?(client: HostClient, visible: boolean): void;
};
```

Still to add for the web: `secrets: SecretStore` and `saveFile`, once an extension that needs them runs there.

Electron keeps window state, traffic lights, native dialogs, screen capture, protocols, logging and its storage migration, split into `window.ts`, `protocol.ts`, `profile.ts`, `legacyStorage.ts`, `ipc.ts` and `hostClient.ts`.

### Capabilities

Add `capabilities` to `NoxBridge` so the UI asks what the host can do instead of checking for Electron. Examples are `chooseLibraryFolder`, `revealFiles`, `windowButtons`, `capture` and `nativeMap`. Hide controls that cannot work. A command that is called anyway returns a clear error.

### Transport

- Use one WebSocket for requests, replies and events. Each message has an ID, a channel and a payload. Accept only an explicit list of channels, and keep the existing Zod checks in the handlers.
- Encode `Uint8Array` as binary frames. Asset writes and file downloads depend on it.
- Send events for an AI run only to the browser that started it. Allow a short reconnect window before treating a dropped connection as closed, so a network blip does not cancel a run.
- Load the library over compressed HTTP. The desktop bridge returns every note with images inlined as base64, which is too heavy for a network. Return notes with asset references and fetch image bytes when a canvas or preview needs them.

### Assets

Keep `nox://assets/...` and `nox://node/...` in saved notes, so both apps read the same files. Add one `assetUrl()` function that returns the address to display.

Interactive notes run in an opaque-origin iframe, so its requests do not carry the login cookie. Serve note assets under an unguessable, session-scoped path such as `/a/<token>/node/<id>/assets/<name>`. Keep the iframe's `sandbox="allow-scripts"` and never add `allow-same-origin`. App JavaScript and fonts are public files with CORS enabled, because the iframe loads them too.

## Preventing data loss

These need solving before the web version opens a real library:

1. **A failed save can delete notes.** When `saveChanges` fails, `writePendingSaves` falls back to `nox.save(notesNow)`. That call removes every note missing from this tab's copy, including ones created in another tab. Retry the failed changes instead, and stop using full saves for recovery.
2. **The last writer wins.** `saveChanges` has no revision check. Give each note a revision, send the expected one with each save, and store the losing edit as a "(conflict copy)" note as Git sync already does. Give `spaces.json` and `properties.json` revisions too.
3. **Tabs do not hear about changes.** Broadcast changed note IDs after each save, sync or background job, and refresh the notes that have no local edits.
4. **Two processes can open one folder.** The write queue exists only inside one process. Add a lock that both apps check. Refuse to start the second one with a message naming the first.
5. **Closing a tab can drop the last edit.** `beforeunload` starts saves but cannot wait for them. Keep unsaved changes in IndexedDB until the server confirms them, then replay them on the next load. Show **Reconnecting…** while disconnected.

To use desktop and web on one library at the same time, give the server its own copy and connect both through Git sync. A later option is to run the host inside the desktop app and serve the browser from there, which leaves a single writer.

## Security

This server can read every note, push to Git and start AI CLIs, so treat access as access to the machine account it runs under.

- Listen on `127.0.0.1` by default. Refuse any other address unless a password or access token is configured.
- Sign in once for an `HttpOnly`, `SameSite=Strict` session cookie. Mark it `Secure` over HTTPS. Rate-limit attempts.
- Check `Host` and `Origin` on every request and WebSocket upgrade. This blocks other websites and DNS rebinding.
- Require HTTPS for remote use. Browsers also need it for `crypto.randomUUID` and the clipboard, which Nox uses. `localhost` is exempt.
- Move the CSP to response headers. Keep the interactive note sandbox at `connect-src 'none'`.
- Keep Git, AI and publishing credentials on the server. Never send them to the browser.

## What works in the browser

| Feature | First release | Notes |
| --- | --- | --- |
| Canvas, Markdown, properties, spaces, search, graph | Yes | Shared UI |
| Interactive notes | Yes | Compiled on the server |
| Git sync | Yes | GitHub's device sign-in opens in the user's browser |
| AI chat and indexing | Yes | Uses CLIs signed in on the server |
| Semantic search | If the server supports it | Needs llama.cpp and the model |
| PDF import | Yes | Already renders in the UI |
| PDF export | Yes, through the print dialog | Direct PDF files stay on desktop |
| OneNote | Later | Needs secret storage and link handling from the platform |
| Publishing | Later | Its sign-in expects a callback on the user's own machine |
| Instagram | Later | Its sign-in opens an Electron window. Existing imports stay readable |
| Notes Map | No | The view is a native macOS control. A web map is separate work |
| Screenshots of interactive notes for AI | No | Uses Electron's page capture. Canvas screenshots still work |

Browsers reserve some shortcuts, including Mod+T, Mod+N, Mod+W and Ctrl+Tab. Give the web version alternative defaults and show those in the palette and the Shortcuts panel. The other bindings stay the same.

## Phases

### 1. Separate the host from Electron (done)

**Done.**

- `packages/nox-host` holds the handlers that were in `main.ts` and `extensionHost.ts`, with one typed channel table shared with the preload script.
- `HostClient` replaces `WebContents` in `@nox/ai`, `@nox/agent` and the extension context. `app.getPath` and `app.isPackaged` became values the host passes in (`AgentRuntime`). A tool reply is accepted only from the client that started the run (`createToolReplies`).
- The host takes the extensions' main halves as a list. Electron's list is `apps/electron/electron/extensions.ts`.

Nothing in `nox-host`, `nox-ai` or `nox-agent` imports `electron`. Extension main halves that need a window (Instagram, Map, PDF, Publishing) still do, and reach the client's window through `ext.nativeWindow`.

### 2. Open Nox in a browser

- Add `apps/web` with the server, its Vite config, and `dev`, `build` and `start` scripts.
- Add the web bridge and entry point. It connects, loads preferences, installs `noxClaim`, then imports the renderer.
- Add capabilities, asset URLs and the sandbox headers.

**Done when** a browser on `localhost` can create, edit, reload and search all three kinds of note in a **copy** of a library.

### 3. Make it safe for real notes

- Fix the five data-loss cases above.
- Add sign-in, origin checks and the refusal to listen publicly without a password.
- Load images on demand.

**Done when** two tabs editing the same note lose nothing, killing the server during an edit loses nothing, and an unauthenticated request can reach only the sign-in page and public app files.

### 4. Bring over the extras

- Enable Git sync, AI chat, indexing and semantic search.
- Add browser downloads, printing to PDF and the alternative shortcuts.
- Hide extensions the server cannot run, with the reason shown in **Settings → Extensions**.

**Done when** each "Yes" row in the table works and no visible control leads to an Electron-only call.

### 5. Package it

- Produce one build that starts with `node server.js`, plus a Dockerfile with Git included.
- Document setup, HTTPS through Tailscale or a reverse proxy, backups and updates.

**Done when** a clean machine can run Nox from the guide.

Phases 1 and 2 give a usable local demo. Phase 3 is the minimum for daily use.

## Checks

- Typecheck both apps after every phase.
- Add focused tests for the transport, revision conflicts, the library lock, asset path traversal, and rejected origins.
- Run one shared set of bridge tests against both the IPC and WebSocket versions.
- Try the interactive note sandbox in Chrome, Safari and Firefox. It has only ever run in Chromium.
- Measure first load with a library of about 550 notes and 170 MB, over both `localhost` and a slow connection.

## Decisions to confirm

1. **Audience.** This plan assumes a private server for one person. Public sign-up would need a different storage and security design.
2. **Where it runs.** The plan supports your Mac or an always-on machine. On an always-on machine, AI CLIs must be signed in there.
3. **First-release extras.** OneNote, Publishing, Instagram and the map wait until after phase 5 unless one is essential.
