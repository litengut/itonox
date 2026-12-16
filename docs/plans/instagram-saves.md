# Instagram Saves Extension — Implementation Plan

An optional built-in Nox extension (`@itonox/ext-instagram`, `extensions/instagram`) that pulls your saved Instagram posts and Reels, transcribes their audio locally on this Mac, analyzes them with AI (using the built-in web search in Claude Code, Antigravity, or Codex) to extract locations with Google Maps links and look up products, and creates a tagged Markdown note for each save with the embedded video — **without storing `.mp4` video files on disk**.

---

## 1. Architecture & Integration Points

Follows the same dual-process architecture as `extensions/onenote` and `extensions/git`:

- **Extension package**: `extensions/instagram` (`@itonox/ext-instagram`)
  - **Main process** (`src/main/service.ts` → registered in `apps/nox/electron/extensions.ts` as `instagramMainExtension`):
    - Instagram authentication via isolated Electron `BrowserWindow` session (`persist:ext-instagram`)
    - Fetching saved posts & collections
    - Ephemeral media download to `os.tmpdir()` for frame extraction + local audio transcription, with immediate cleanup (zero `.mp4` persistence)
    - On-demand ephemeral video stream URL resolution for in-note playback when needed
    - Running AI analysis + product/location web search via `@itonox/agent/runner` (`runParsed`)
    - Persisting sync state (cursors, imported IDs, settings) in `userData`
  - **Renderer** (`src/extension.tsx` → registered in `apps/nox/src/extensions.ts` as `instagramExtension`):
    - Settings section (`Settings → Instagram saves`)
    - Command palette actions (`Sync Instagram saves`, `Import Instagram URL`, `Re-analyze Instagram save`, `Instagram saves settings`)
    - Managed properties (`instagram:author`, `instagram:collection`, `instagram:url`, `instagram:category`, `instagram:location`, `instagram:maps-url`, `instagram:saved-at`, plus hidden `instagram:link`)
    - Progress/status UI & sync provider integration
- **Small core additions (reusable across Nox)**:
  - **Built-in web search toggle in `@itonox/agent`** (`packages/itonox-agent/src/runner.ts`, `claude.ts`, `antigravity.ts`, `codex.ts`): add `webSearch?: boolean` to `ParsedAgentRequest` so one-off analysis runs can use the active provider's native web search without third-party search API keys.
  - **Inline Instagram video embed widget in Markdown notes** (`packages/itonox-workspace/markdown/`, `packages/itonox-ui/src/Markdown.tsx`): renders embedded Instagram Reels/posts inline in both Live and Preview modes without storing video files on disk.

---

## 2. Pulling Instagram Saves

Instagram has no official public API for personal saved posts. We support two ingestion methods:

### Primary: In-app Electron Login + Web API
1. **Sign-in flow**: Clicking **Connect Instagram** opens an Electron `BrowserWindow` with partition `persist:ext-instagram` at `https://www.instagram.com/accounts/login/`.
   - Handles 2FA, passkeys, and verification challenges natively.
   - Nox never sees or stores the user's password; cookies stay inside Chromium's isolated session.
   - Detect successful sign-in when `sessionid` and `ds_user_id` cookies exist, then close the window.
2. **Fetching saves & collections**:
   - Use `session.fromPartition("persist:ext-instagram").fetch(...)` against Instagram's web endpoints:
     - Collections: `GET /api/v1/collections/list/`
     - Saved posts (all or per collection): `GET /api/v1/feed/saved/posts/` and `GET /api/v1/feed/collection/{id}/posts/`
   - Include required headers (`x-ig-app-id`, `x-csrftoken` from cookie, standard browser User-Agent).
   - Paginate with `max_id`, rate-limited with randomized delays (1–2.5s between pages) and a configurable batch limit (default: 20 newest saves per sync, or "Sync all").
   - Graceful handling of session expiry (`401`/`403`/login redirect → prompt user to reconnect) and rate limits (`429` → pause & resume later).

### Secondary / Fallbacks
- **Single URL import** (`Import Instagram URL` command): paste a Reel/Post URL to fetch, analyze, and create a note for one item.
- **Official Instagram Export JSON**: import `saved_posts.json` / `saved_collections.json` from Instagram's "Download Your Information" archive.

---

## 3. Video Embedding Without Storing `.mp4` on Disk

No `.mp4` files are ever written to the Nox library or persisted on disk.

### Ephemeral Processing Only
- During analysis, the Reel video is downloaded to a temporary file in `os.tmpdir()` (`nox-ig-<uuid>.mp4`).
- `ffmpeg` extracts keyframes and audio from that temp file.
- A `finally` block immediately deletes the temp `.mp4`, `.wav`, and keyframe files as soon as extraction finishes (even on error or cancel).

### Inline Playback Inside Notes
- Each note embeds the Instagram post/Reel using a clean Markdown embed marker (e.g. a dedicated ` ```instagram ` fenced block or `![Instagram Reel](https://www.instagram.com/reel/<shortcode>/)`).
- **Live mode** (`packages/itonox-workspace/markdown/live.ts`) & **Preview mode** (`syntax.ts`):
  - Render an inline player card with two playback paths:
    1. **On-demand authenticated streaming (primary)**: displays the post's preview/play button; clicking Play calls the main process (`ext:instagram:resolve-media`) to fetch a fresh ephemeral CDN video URL via `persist:ext-instagram` and plays it directly in a clean native `<video controls playsinline>` element — fast, no Instagram chrome clutter, works for private/logged-in saves, and **zero bytes stored on disk**.
    2. **Instagram `/embed/` iframe fallback**: if the user is signed out or streaming fails, falls back to `https://www.instagram.com/reel/<shortcode>/embed/` (or a direct "Open on Instagram" link).

---

## 4. Local Audio Transcription (On This Machine)

`/opt/homebrew/bin/ffmpeg`, `/opt/homebrew/bin/uv`, and `/usr/bin/swift` are already installed on this Mac.

### Pipeline
1. **Extract audio**: `ffmpeg -y -i <tmp.mp4> -vn -ac 1 -ar 16000 -f wav <tmp.wav>` (skips silently for photo/carousel posts with no audio stream).
2. **Transcribe locally** (auto-detected priority chain, configurable in Settings):
   1. **`whisper-cli` / `whisper-cpp`** or **`mlx_whisper`** if installed on `PATH` (fastest on Apple Silicon, handles background music, accents, brand names, and automatic language detection).
   2. **`uvx --from mlx-whisper mlx_whisper`** (uses the already-installed `/opt/homebrew/bin/uv` on Apple Silicon with a fast multilingual model like `mlx-community/whisper-base-mlx` or `whisper-small-mlx`, zero manual Python env setup).
   3. **macOS native `SFSpeechRecognizer`** (tiny Swift helper fallback using Apple's built-in Speech framework if Whisper isn't available).
3. **Cleanup**: delete `<tmp.wav>` immediately after reading the transcript text.

---

## 5. AI Analysis & Built-in Web Search (Claude Code / Antigravity / Codex)

### Enabling Built-in Web Search in `@itonox/agent`
Add an optional `webSearch?: boolean` field to `ParsedAgentRequest` in `packages/itonox-agent/src/runner.ts`:
- **Claude Code (`claude.ts`)**: when `parsed.webSearch` is `true`, enable `tools: ["WebSearch", "WebFetch"]` and include them in `allowedTools` (still no file/shell access).
- **Antigravity (`antigravity.ts`)**: when `parsed.webSearch` is `true`, allow Antigravity's built-in web search/read tools in the ACP permission handler (still blocking file/shell tools).
- **Codex (`codex.ts`)**: when `parsed.webSearch` is `true`, pass `--search` (or `-c web_search="live"`) to `codex exec` while keeping `sandbox_mode="read-only"`.

### Single-Pass Multimodal Analysis + Research
For each unsynced save, call `runParsed` with `webSearch: true`, reusing the user's configured Nox AI provider/model:
- **Inputs**:
  - Post metadata: caption, author `@handle`, posted date, collection name, hashtags, and Instagram's native `location` object (name, address, city, `lat`/`lng` if tagged)
  - Local audio transcript (from Section 4)
  - 4–6 evenly spaced video keyframes as `binaryAttachments` (`image/jpeg`, extracted via `ffmpeg` and deleted immediately) — or carousel images for photo posts
  - Existing Nox tag vocabulary (up to 200 tags, matching `packages/itonox-agent/src/indexing.ts`)
- **AI instructions**:
  - Understand what the post/Reel is about using caption + transcript + keyframes together.
  - **If any location/restaurant/place/attraction is mentioned or shown**: identify the place name, city/country, and use built-in web search if needed to verify the exact place name, address, and build a verified Google Maps link (`https://www.google.com/maps/search/?api=1&query=...`).
  - **If any product/gear/book/software/item is mentioned or shown**: use built-in web search to look it up and return its official/retailer URLs, approximate price, and a short description.
  - Generate a concise title, summary, key takeaways, category, and 2–5 tags reusing existing library vocabulary.
- **Strict JSON output** (validated with `zod`):
```ts
{
  title: string;                // 2–6 words
  summary: string;              // 2–4 sentences
  category: "place" | "product" | "recipe" | "tutorial" | "inspiration" | "event" | "other";
  keyPoints: string[];
  locations: Array<{
    name: string;
    city?: string;
    country?: string;
    address?: string;
    lat?: number;
    lng?: number;
    mapsUrl: string;            // verified Google Maps link (normalized/validated in code)
    notes?: string;
  }>;
  products: Array<{
    name: string;
    brand?: string;
    category?: string;
    price?: string;
    description?: string;
    links: Array<{ label: string; url: string }>;
  }>;
  tags: string[];               // 2–5 lowercase tags reusing existing vocabulary
}
```
- **Safety/normalization in code**: validate all returned URLs (`https://` only), auto-construct a clean Google Maps URL (`https://www.google.com/maps/search/?api=1&query=...`) if the model omits or malforms one, and sanitize tags.

---

## 6. Note Format, Properties & Deduplication

Each imported save creates one **Markdown note** (`kind: "markdown"`):

### Properties
- `properties.title`: AI-generated title
- `properties.tags`: `["instagram", ...collectionTag, ...aiTags]` (deduplicated)
- `properties["instagram:link"]` (hidden internal JSON): `{ mediaId, shortcode, url, author, collection, savedAt, mediaType, analyzedAt }` — guarantees **deduplication** on future syncs.
- Derived read-only properties via `points.properties` (`hideWhenEmpty: true`):
  - `instagram:author` (`text`)
  - `instagram:collection` (`text`)
  - `instagram:url` (`url`)
  - `instagram:category` (`text`)
  - `instagram:location` (`text` — primary location name)
  - `instagram:maps-url` (`url` — primary Google Maps link)
  - `instagram:saved-at` (`date`)

### Generated Markdown Template
```markdown
```instagram
url: https://www.instagram.com/reel/<shortcode>/
author: @handle
```

> Saved from **[@handle](https://www.instagram.com/reel/<shortcode>/)** · Collection: *Food & Travel*

## Summary
<AI summary>

## Key Takeaways
- <point 1>
- <point 2>

## Locations
- **Café Example** — Tokyo, Japan  
  [Open in Google Maps](https://www.google.com/maps/search/?api=1&query=...)  
  *1-2-3 Shibuya · Known for hand-drip coffee and matcha tart.*

## Products
- **Sony ZV-E10 II** (Sony) — ~$999  
  Compact APS-C vlogging camera mentioned for travel Reels.  
  - [Sony Official](https://...) · [B&H Photo](https://...)

---
<details>
<summary>Original Caption & Transcript</summary>

**Caption:**
<original caption>

**Transcript:**
<local audio transcript>

</details>
```
*(Empty sections like `Locations`, `Products`, or `Transcript` are omitted automatically.)*

---

## 7. UI & User Experience

- **Settings → Instagram saves**:
  - **Account**: Connect / Disconnect button, logged-in username, session status.
  - **Collections**: Sync all saves or select specific collections.
  - **Sync controls**: Max items per sync (default 20), "Sync saves now" button with live progress (`3 / 15: Transcribing & analyzing Reel by @user...`) + Cancel button.
  - **AI & Transcription**:
    - Model selector (defaults to Nox's configured assistant model — Claude Code, Antigravity, or Codex)
    - Local tool status badges (`ffmpeg` ready, Whisper/`uvx mlx-whisper` status)
    - Transcription backend selector (`Auto`, `mlx-whisper (uvx)`, `whisper-cli`, `macOS Speech`, `Off`)
    - Web search toggle (enabled by default, uses the selected AI provider's built-in search)
  - **Import fallback**: "Import Instagram export JSON…" button.
- **Command Palette (`⌘K`)**:
  - `Sync Instagram saves`
  - `Import Instagram post or Reel by URL`
  - `Re-analyze Instagram save with AI` (shown when active note has `instagram:link`)
  - `Instagram saves settings`

---

## 8. Implementation Phases

1. **Phase 1 — Built-in Web Search in `@itonox/agent`**:
   - Add `webSearch?: boolean` to `ParsedAgentRequest` in `packages/itonox-agent/src/runner.ts`.
   - Wire up native web search in `claude.ts` (`WebSearch`, `WebFetch`), `antigravity.ts` (allow built-in web search/fetch tools), and `codex.ts` (`--search`).
2. **Phase 2 — Inline Instagram Video Embed in Markdown**:
   - Add ` ```instagram ` embed block rendering to `packages/itonox-workspace/markdown/` (Live mode CodeMirror widget + Preview mode HTML) with on-demand authenticated streaming playback and `/embed/` iframe fallback (zero `.mp4` files on disk).
3. **Phase 3 — Extension Scaffold, Instagram Auth & Ingestion**:
   - Create `extensions/instagram`, register in `apps/nox/src/extensions.ts` and `apps/nox/electron/extensions.ts`.
   - Implement Electron `BrowserWindow` login (`persist:ext-instagram`), collections/saves API client, single-URL importer, JSON export importer, and on-demand stream URL resolver.
4. **Phase 4 — Ephemeral Media Extraction, Local Audio Transcription & AI Pipeline**:
   - Implement temp-file download + `ffmpeg` keyframe/audio extraction with guaranteed cleanup.
   - Implement local audio transcription (`whisper-cli` / `uvx mlx-whisper` / macOS Speech fallback).
   - Implement structured AI analysis (`runParsed` with `webSearch: true`) + `zod` schema validation + Google Maps URL normalization.
5. **Phase 5 — Note Generation, Properties, UI & Verification**:
   - Implement Markdown note generator, deduplication via `instagram:link`, and managed properties.
   - Build Settings panel, Import URL dialog, Command Palette commands, and live progress/cancel UI.
   - Add unit tests for Instagram payload parsing, AI response validation, Google Maps URL formatting, Markdown generation, and deduplication; run `bun run test:typecheck` and `bun run lint:itonox`.
