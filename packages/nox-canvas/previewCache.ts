/**
 * Drawing thumbnails, generated ahead of time and kept.
 *
 * - In memory: a thumbnail made once is shown instantly when its card mounts
 *   again (another space, a filter, a reload of the notes).
 * - On disk (IndexedDB): thumbnails survive restarts, so All notes opens with
 *   its previews already there instead of exporting every drawing again.
 * - Scheduling: exports run one at a time. Cards near the viewport go first;
 *   the rest are generated while the app is idle, so they're ready before
 *   you scroll to them.
 *
 * Keys are a hash of everything a thumbnail shows (see `DrawingPreview`), so
 * an edited drawing gets a new thumbnail and an unchanged one never re-exports.
 */

type Job = {
  hash: string;
  render: () => Promise<Blob>;
  urgent: boolean;
  resolve: (blob: Blob) => void;
  reject: (error: unknown) => void;
};

/** Object URLs by hash, least recently used first; capped so edits don't leak. */
const memory = new Map<string, string>();
const MEMORY_LIMIT = 48;
const jobs = new Map<string, Job>();
const loading = new Map<string, Promise<string>>();
/** Hashes whose card is near the viewport, even before their job exists. */
const wanted = new Set<string>();

/** A short, stable id for a long key (cyrb53). */
export function previewHash(key: string) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36);
}

/** The thumbnail for `hash` if it is already in memory. */
export function cachedPreview(hash: string) {
  return touch(hash);
}

/** Look up `hash` and mark it as most recently used. */
function touch(hash: string) {
  const url = memory.get(hash);
  if (url) {
    memory.delete(hash);
    memory.set(hash, url);
  }
  return url;
}

/**
 * The thumbnail for `hash`: from memory, from disk, or exported with `render`.
 * `urgent` puts it ahead of the idle preloading.
 */
export function loadPreview(
  hash: string,
  render: () => Promise<Blob>,
  urgent: boolean,
): Promise<string> {
  const known = touch(hash);
  if (known) return Promise.resolve(known);
  if (urgent) prioritize(hash);
  const running = loading.get(hash);
  if (running) return running;
  const promise = (async () => {
    const stored = await readStored(hash);
    if (stored) return remember(hash, stored);
    const blob = await new Promise<Blob>((resolve, reject) => {
      jobs.set(hash, {
        hash,
        render,
        urgent: urgent || wanted.has(hash),
        resolve,
        reject,
      });
      schedule();
    });
    void writeStored(hash, blob);
    return remember(hash, blob);
  })();
  loading.set(hash, promise);
  void promise.finally(() => loading.delete(hash)).catch(() => {});
  return promise;
}

/** Move a waiting export to the front (its card is about to be seen). */
export function prioritize(hash: string) {
  wanted.add(hash);
  const job = jobs.get(hash);
  if (job && !job.urgent) {
    job.urgent = true;
    schedule();
  }
}

function remember(hash: string, blob: Blob) {
  const existing = touch(hash);
  if (existing) return existing;
  const url = URL.createObjectURL(blob);
  memory.set(hash, url);
  wanted.delete(hash);
  while (memory.size > MEMORY_LIMIT) {
    const [oldest, oldUrl] = memory.entries().next().value!;
    memory.delete(oldest);
    URL.revokeObjectURL(oldUrl);
  }
  return url;
}

let running = false;
let idleHandle = 0;
let pausedUntil = 0;
let resumeTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Pause idle background thumbnail exports briefly while the user is actively
 * drawing or switching workspaces so main-thread `exportToBlob` never stutters.
 */
export function pausePreviews(ms = 1200) {
  pausedUntil = Math.max(pausedUntil, Date.now() + ms);
  if (idleHandle) {
    window.cancelIdleCallback?.(idleHandle);
    idleHandle = 0;
  }
  clearTimeout(resumeTimer);
  resumeTimer = setTimeout(() => {
    resumeTimer = undefined;
    schedule();
  }, pausedUntil - Date.now());
}

function schedule() {
  if (running) return;
  const urgent = [...jobs.values()].find((job) => job.urgent);
  if (urgent) {
    window.cancelIdleCallback?.(idleHandle);
    idleHandle = 0;
    void run(urgent);
    return;
  }
  if (!jobs.size || idleHandle) return;
  const remaining = pausedUntil - Date.now();
  if (remaining > 0) {
    if (!resumeTimer) {
      resumeTimer = setTimeout(() => {
        resumeTimer = undefined;
        schedule();
      }, remaining);
    }
    return;
  }
  idleHandle = window.requestIdleCallback(
    () => {
      idleHandle = 0;
      if (Date.now() < pausedUntil) {
        schedule();
        return;
      }
      const next = jobs.values().next().value;
      if (next && !running) void run(next);
    },
    { timeout: 4000 },
  );
}

async function run(job: Job) {
  running = true;
  jobs.delete(job.hash);
  try {
    const blob = await job.render();
    job.resolve(blob);
  } catch (error) {
    job.reject(error);
  } finally {
    running = false;
    schedule();
  }
}

// ------------------------------------------------------------ IndexedDB

const dbName = "nox-previews";
// The cache before Nox was renamed; thumbnails are rebuilt, so just drop it.
const legacyDbName = "itonox-previews";
const storeName = "thumbnails";
const keepAtMost = 3000;
let database: Promise<IDBDatabase | undefined> | undefined;

function openDatabase() {
  database ??= new Promise<IDBDatabase | undefined>((resolve) => {
    try {
      indexedDB.deleteDatabase(legacyDbName);
      const request = indexedDB.open(dbName, 1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore(storeName);
        store.createIndex("at", "at");
      };
      request.onsuccess = () => {
        resolve(request.result);
        prune(request.result);
      };
      request.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
  return database;
}

async function readStored(hash: string): Promise<Blob | undefined> {
  const db = await openDatabase();
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const request = db
        .transaction(storeName, "readonly")
        .objectStore(storeName)
        .get(hash);
      request.onsuccess = () =>
        resolve((request.result as { blob?: Blob } | undefined)?.blob);
      request.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

async function writeStored(hash: string, blob: Blob) {
  const db = await openDatabase();
  if (!db) return;
  try {
    db.transaction(storeName, "readwrite")
      .objectStore(storeName)
      .put({ blob, at: Date.now() }, hash);
  } catch {
    // A full or unavailable store only costs the cache.
  }
}

/** Drop the oldest thumbnails (from drawings that changed since) past the cap. */
function prune(db: IDBDatabase) {
  try {
    const store = db.transaction(storeName, "readwrite").objectStore(storeName);
    const count = store.count();
    count.onsuccess = () => {
      let extra = count.result - keepAtMost;
      if (extra <= 0) return;
      const cursor = store.index("at").openKeyCursor();
      cursor.onsuccess = () => {
        const current = cursor.result;
        if (!current || extra-- <= 0) return;
        store.delete(current.primaryKey);
        current.continue();
      };
    };
  } catch {
    // Pruning is best effort.
  }
}
