import { BrowserWindow, session, shell } from "electron";
import { isRecord } from "@itonox/core/guards";
import {
  normalizeInstagramUrl,
  parseInstagramApiItem,
  shortcodeToMediaId,
} from "../parse";
import type {
  InstagramCollection,
  InstagramComment,
  InstagramSavedPost,
  ResolvedInstagramMedia,
} from "../types";

export const INSTAGRAM_PARTITION = "persist:ext-instagram";
const IG_APP_ID = "936619743392459";
const IG_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function igSession() {
  return session.fromPartition(INSTAGRAM_PARTITION);
}

export async function getInstagramSessionInfo(): Promise<{
  connected: boolean;
  userId?: string;
  csrfToken?: string;
}> {
  const cookies = await igSession().cookies.get({ domain: "instagram.com" });
  const byName = new Map(cookies.map((c) => [c.name, c.value]));
  const sessionId = byName.get("sessionid");
  const userId = byName.get("ds_user_id");
  const csrfToken = byName.get("csrftoken");
  return {
    connected: Boolean(sessionId && userId),
    userId,
    csrfToken,
  };
}

export async function disconnectInstagram(): Promise<void> {
  await igSession().clearStorageData();
}

/** Open Instagram's login page in the user's default system browser. */
export async function openInstagramInBrowser(): Promise<void> {
  await shell.openExternal("https://www.instagram.com/accounts/login/");
}

/** Parse either a raw `sessionid` value or a full `Cookie:` header string. */
function parseCookieInput(raw: string): {
  sessionId: string;
  userId: string;
  csrfToken?: string;
} {
  const trimmed = raw.trim().replace(/^cookie:\s*/i, "");
  let sessionId = "";
  let userId = "";
  let csrfToken: string | undefined;

  if (trimmed.includes("=")) {
    for (const part of trimmed.split(";")) {
      const eq = part.indexOf("=");
      if (eq === -1) continue;
      const key = part.slice(0, eq).trim().toLowerCase();
      const val = part.slice(eq + 1).trim();
      if (key === "sessionid" && val) sessionId = val;
      else if (key === "ds_user_id" && val) userId = val;
      else if (key === "csrftoken" && val) csrfToken = val;
    }
  } else {
    sessionId = trimmed;
  }

  if (!sessionId) {
    throw new Error("Could not find a valid Instagram sessionid cookie.");
  }

  if (!userId) {
    let decoded = sessionId;
    try {
      decoded = decodeURIComponent(sessionId);
    } catch {
      // Keep raw value if not URI-encoded.
    }
    const prefix = decoded.split(":")[0]?.trim() ?? "";
    if (/^\d+$/.test(prefix)) userId = prefix;
  }

  if (!userId) {
    throw new Error(
      "Could not determine Instagram user ID from sessionid. Paste the full sessionid value.",
    );
  }

  return { sessionId, userId, csrfToken };
}

/** Connect using a `sessionid` cookie copied from the user's browser. */
export async function connectWithSessionCookie(
  rawCookie: string,
): Promise<{ connected: boolean; userId: string }> {
  const { sessionId, userId, csrfToken } = parseCookieInput(rawCookie);
  const ses = igSession();
  const expirationDate = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 90;

  await ses.cookies.set({
    url: "https://www.instagram.com",
    name: "sessionid",
    value: sessionId,
    domain: ".instagram.com",
    path: "/",
    secure: true,
    httpOnly: true,
    expirationDate,
  });
  await ses.cookies.set({
    url: "https://www.instagram.com",
    name: "ds_user_id",
    value: userId,
    domain: ".instagram.com",
    path: "/",
    secure: true,
    expirationDate,
  });
  if (csrfToken) {
    await ses.cookies.set({
      url: "https://www.instagram.com",
      name: "csrftoken",
      value: csrfToken,
      domain: ".instagram.com",
      path: "/",
      secure: true,
      expirationDate,
    });
  } else {
    // Hit Instagram homepage once so Chromium stores a fresh csrftoken cookie.
    await ses
      .fetch("https://www.instagram.com/", {
        headers: { "User-Agent": IG_USER_AGENT },
        credentials: "include",
      })
      .catch(() => {});
  }

  return { connected: true, userId };
}

/** Open an Electron BrowserWindow for interactive Instagram login (handles 2FA natively). */
export async function openInstagramLoginWindow(
  parent?: BrowserWindow | null,
): Promise<{ connected: boolean; userId?: string }> {
  const existing = await getInstagramSessionInfo();
  if (existing.connected) {
    return { connected: true, userId: existing.userId };
  }

  return new Promise((resolve) => {
    const win = new BrowserWindow({
      width: 460,
      height: 700,
      parent: parent ?? undefined,
      title: "Sign in to Instagram",
      webPreferences: {
        partition: INSTAGRAM_PARTITION,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    });
    win.setMenuBarVisibility(false);

    let done = false;
    const finish = (result: { connected: boolean; userId?: string }) => {
      if (done) return;
      done = true;
      clearInterval(poller);
      if (!win.isDestroyed()) win.close();
      resolve(result);
    };

    const checkLogin = async () => {
      const info = await getInstagramSessionInfo();
      if (info.connected) {
        finish({ connected: true, userId: info.userId });
      }
    };

    const poller = setInterval(() => void checkLogin(), 1000);
    win.webContents.on("did-navigate", () => void checkLogin());
    win.webContents.on("did-navigate-in-page", () => void checkLogin());
    win.on("closed", () => {
      if (!done) {
        done = true;
        clearInterval(poller);
        void getInstagramSessionInfo().then((info) =>
          resolve({ connected: info.connected, userId: info.userId }),
        );
      }
    });

    void win.loadURL("https://www.instagram.com/accounts/login/");
  });
}

/** Authenticated fetch using the isolated Instagram Electron session. */
export async function igFetch(
  url: string,
  extraHeaders: Record<string, string> = {},
): Promise<Response> {
  const info = await getInstagramSessionInfo();
  const headers: Record<string, string> = {
    "User-Agent": IG_USER_AGENT,
    "Accept-Language": "en-US,en;q=0.9",
    "X-IG-App-ID": IG_APP_ID,
    "X-ASBD-ID": "129477",
    "X-IG-WWW-Claim": "0",
    "X-Requested-With": "XMLHttpRequest",
    Origin: "https://www.instagram.com",
    Referer: "https://www.instagram.com/",
    ...(info.csrfToken && { "X-CSRFToken": info.csrfToken }),
    ...extraHeaders,
  };
  return igSession().fetch(url, { headers, credentials: "include" });
}

/**
 * Fetch a signed Instagram CDN video or image URL directly via Node `fetch`
 * (avoids Chromium's cross-origin CORS preflight on `cdninstagram.com`).
 */
export async function igMediaFetch(url: string): Promise<Response> {
  return fetch(url, {
    headers: {
      "User-Agent": IG_USER_AGENT,
      Referer: "https://www.instagram.com/",
    },
  });
}

async function igFetchJson(url: string): Promise<Record<string, unknown>> {
  const response = await igFetch(url, { Accept: "application/json" });
  if (response.status === 401 || response.status === 403) {
    throw new Error("Instagram session expired. Please reconnect in Settings.");
  }
  if (response.status === 429) {
    throw new Error("Instagram rate-limited the request. Wait a few minutes and try again.");
  }
  if (!response.ok) {
    throw new Error(`Instagram returned HTTP ${response.status}.`);
  }
  const data: unknown = await response.json();
  if (!isRecord(data)) {
    throw new Error("Instagram returned an unexpected response.");
  }
  return data;
}

export async function fetchLoggedInUsername(): Promise<string | undefined> {
  try {
    const info = await getInstagramSessionInfo();
    if (!info.connected || !info.userId) return undefined;
    const data = await igFetchJson(
      `https://www.instagram.com/api/v1/users/${encodeURIComponent(info.userId)}/info/`,
    );
    const user = isRecord(data.user) ? data.user : undefined;
    return typeof user?.username === "string" ? user.username : undefined;
  } catch {
    return undefined;
  }
}

export async function fetchCollections(): Promise<InstagramCollection[]> {
  const endpoints = [
    "https://www.instagram.com/api/v1/collections/list/?collection_types=%5B%22ALL_MEDIA_AUTO_COLLECTION%22%2C%22MEDIA%22%2C%22AUDIO_AUTO_COLLECTION%22%5D&include_public_only=0&get_cover_media_lists=true",
    "https://i.instagram.com/api/v1/collections/list/?collection_types=%5B%22ALL_MEDIA_AUTO_COLLECTION%22%2C%22MEDIA%22%5D",
    "https://www.instagram.com/api/v1/collections/list/",
  ];

  let data: Record<string, unknown> | null = null;
  let lastError: unknown;
  for (const endpoint of endpoints) {
    try {
      data = await igFetchJson(endpoint);
      break;
    } catch (error) {
      lastError = error;
    }
  }
  if (!data) {
    // Some accounts or web endpoints return 404 for collections; "All saved posts" still works.
    if (lastError instanceof Error && lastError.message.includes("HTTP 404")) {
      return [];
    }
    throw lastError instanceof Error
      ? lastError
      : new Error("Could not load Instagram collections.");
  }

  const items = Array.isArray(data.items) ? data.items : [];
  const collections: InstagramCollection[] = [];
  for (const item of items) {
    if (!isRecord(item)) continue;
    const id = typeof item.collection_id === "string" ? item.collection_id : "";
    const name = typeof item.collection_name === "string" ? item.collection_name : "";
    if (!id || !name || id === "ALL_MEDIA_AUTO_COLLECTION") continue;
    const count =
      typeof item.collection_media_count === "number"
        ? item.collection_media_count
        : undefined;
    collections.push({ id, name, count });
  }
  return collections;
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error("Canceled."));
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new Error("Canceled."));
      },
      { once: true },
    );
  });
}

async function fetchSavedPostsPage(
  collectionId: string | undefined,
  maxId: string | undefined,
): Promise<Record<string, unknown>> {
  const qs = maxId ? `?max_id=${encodeURIComponent(maxId)}` : "";
  const endpoints = collectionId
    ? [
        `https://www.instagram.com/api/v1/feed/collection/${encodeURIComponent(collectionId)}/posts/${qs}`,
        `https://i.instagram.com/api/v1/feed/collection/${encodeURIComponent(collectionId)}/posts/${qs}`,
      ]
    : [
        `https://www.instagram.com/api/v1/feed/saved/posts/${qs}`,
        `https://www.instagram.com/api/v1/feed/saved/${qs}`,
        `https://i.instagram.com/api/v1/feed/saved/posts/${qs}`,
        `https://i.instagram.com/api/v1/feed/saved/${qs}`,
      ];

  let lastError: unknown;
  for (const url of endpoints) {
    try {
      return await igFetchJson(url);
    } catch (error) {
      lastError = error;
      if (error instanceof Error && !error.message.includes("HTTP 404")) {
        throw error;
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("Could not fetch saved posts from Instagram.");
}

/**
 * Fetch saved posts (all or from a specific collection).
 * When `limit <= 0`, fetches every page until Instagram has no more saves.
 * Calls `onBatch` after each page so items enter the queue immediately.
 */
export async function fetchSavedPosts(options: {
  collectionId?: string;
  collectionName?: string;
  limit: number;
  existingShortcodes: ReadonlySet<string>;
  signal: AbortSignal;
  onBatch?: (batch: InstagramSavedPost[], skippedDelta: number) => void;
}): Promise<{ posts: InstagramSavedPost[]; skipped: number }> {
  const posts: InstagramSavedPost[] = [];
  let skipped = 0;
  let maxId: string | undefined;
  let page = 0;
  const unlimited = options.limit <= 0;
  const maxPages = unlimited ? 250 : 50;

  while ((unlimited || posts.length < options.limit) && page < maxPages) {
    if (options.signal.aborted) break;
    const data = await fetchSavedPostsPage(options.collectionId, maxId);
    const items = Array.isArray(data.items) ? data.items : [];
    if (!items.length) break;

    const batch: InstagramSavedPost[] = [];
    let batchSkipped = 0;
    for (const raw of items) {
      const parsed = parseInstagramApiItem(raw, options.collectionName);
      if (!parsed) continue;
      if (options.existingShortcodes.has(parsed.shortcode)) {
        skipped++;
        batchSkipped++;
        continue;
      }
      posts.push(parsed);
      batch.push(parsed);
      if (!unlimited && posts.length >= options.limit) break;
    }

    if (batch.length || batchSkipped) {
      options.onBatch?.(batch, batchSkipped);
    }

    const more = data.more_available === true;
    const nextMaxId = typeof data.next_max_id === "string" ? data.next_max_id : undefined;
    if (!more || !nextMaxId) break;
    maxId = nextMaxId;
    page++;
    // Polite jitter between pages to avoid triggering Instagram rate limits.
    await delay(1100 + Math.floor(Math.random() * 900), options.signal);
  }

  return { posts, skipped };
}

/** Fetch a single post or Reel by its permanent Instagram URL. */
export async function fetchPostByUrl(rawUrl: string): Promise<InstagramSavedPost> {
  const normalized = normalizeInstagramUrl(rawUrl);
  if (!normalized) {
    throw new Error("Please enter a valid Instagram post or Reel URL.");
  }

  // Primary: Instagram's media info endpoint using the shortcode-derived numeric media ID.
  const mediaId = shortcodeToMediaId(normalized.shortcode);
  if (mediaId) {
    try {
      const data = await igFetchJson(
        `https://www.instagram.com/api/v1/media/${encodeURIComponent(mediaId)}/info/`,
      );
      const items = Array.isArray(data.items) ? data.items : [];
      if (items.length) {
        const parsed = parseInstagramApiItem(items[0]);
        if (parsed) return parsed;
      }
    } catch {
      // Fall through to web ?__a=1&__d=dis endpoint.
    }
  }

  // Secondary: web JSON endpoint for the permalink.
  const webData = await igFetchJson(`${normalized.url}?__a=1&__d=dis`);
  const items = Array.isArray(webData.items) ? webData.items : [];
  if (items.length) {
    const parsed = parseInstagramApiItem(items[0]);
    if (parsed) return parsed;
  }
  const graphql = isRecord(webData.graphql) ? webData.graphql : undefined;
  const media = graphql && isRecord(graphql.shortcode_media) ? graphql.shortcode_media : undefined;
  if (media) {
    const parsed = parseInstagramApiItem(media);
    if (parsed) return parsed;
  }

  throw new Error(
    "Could not load this Instagram post. Make sure you are signed in to Instagram in Settings.",
  );
}

/** Fetch the top comments for an Instagram post/Reel (best-effort; returns [] on error). */
export async function fetchTopComments(
  mediaId: string,
  limit = 10,
): Promise<InstagramComment[]> {
  if (!mediaId) return [];
  const encoded = encodeURIComponent(mediaId);
  const endpoints = [
    `https://www.instagram.com/api/v1/media/${encoded}/comments/?can_support_threading=true&permalink_enabled=false`,
    `https://i.instagram.com/api/v1/media/${encoded}/comments/?can_support_threading=true`,
  ];

  let data: Record<string, unknown> | null = null;
  for (const url of endpoints) {
    try {
      data = await igFetchJson(url);
      break;
    } catch {
      // Try next endpoint.
    }
  }
  if (!data) return [];

  const rawComments = Array.isArray(data.comments) ? data.comments : [];
  const parsed: InstagramComment[] = [];
  for (const entry of rawComments) {
    if (!isRecord(entry)) continue;
    const text = typeof entry.text === "string" ? entry.text.trim() : "";
    if (!text) continue;
    const user = isRecord(entry.user) ? entry.user : undefined;
    const author =
      typeof user?.username === "string" && user.username.trim()
        ? user.username.trim()
        : "user";
    const likes =
      typeof entry.comment_like_count === "number" && Number.isFinite(entry.comment_like_count)
        ? entry.comment_like_count
        : undefined;
    parsed.push({ author, text, ...(likes !== undefined && { likes }) });
  }

  return parsed
    .sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0))
    .slice(0, limit);
}

/** Resolve a fresh ephemeral playback URL on demand (zero MP4 saved on disk). */
export async function resolveMediaForPlayback(
  rawUrl: string,
): Promise<ResolvedInstagramMedia> {
  const normalized = normalizeInstagramUrl(rawUrl);
  if (!normalized) {
    return { embedUrl: rawUrl, error: "Invalid Instagram URL." };
  }
  const embedUrl = `https://www.instagram.com/${normalized.kind}/${normalized.shortcode}/embed/`;
  try {
    const post = await fetchPostByUrl(normalized.url);
    return {
      videoUrl: post.videoUrl,
      imageUrl: post.imageUrls[0],
      embedUrl,
    };
  } catch (error) {
    return {
      embedUrl,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
