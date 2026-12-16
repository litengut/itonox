import { promises as fs } from "node:fs";
import path from "node:path";
import type {
  SemanticDownloadProgress,
  SemanticEmbedItem,
  SemanticHit,
  SemanticPlanEntry,
  SemanticSearchOptions,
  SemanticStatus,
} from "@itonox/query/semantic";
import {
  createLlamaRuntime,
  defaultEmbeddingModel,
  type SemanticRuntime,
} from "./llamaRuntime";

export { defaultEmbeddingModel } from "./llamaRuntime";

/**
 * Local semantic search index: EmbeddingGemma 2 (BF16 text + vision) vectors
 * kept in `<userData>/semantic/` outside the synced library.
 *
 * - Caches phrase query embeddings by `(model, text)` so changing sort/group
 *   or re-running a query avoids redundant embedding requests.
 * - Filters by `eligibleIds` BEFORE selecting top matches so a relevant note
 *   inside a tag/property filter survives even when stronger matches exist
 *   outside the filter.
 */

const queryPrefix = "task: search result | query: ";
const maxTextChars = 6000;
const indexVersion = 1;
const maxCachedQueryVectors = 128;

type Entry = {
  key: string;
  kind: "text" | "image";
  elementId?: string;
  vector: Float32Array;
};
type StoredEntry = Omit<Entry, "vector">;
type StoredIndex = {
  version: number;
  model: string;
  dimensions: number;
  notes: Record<string, StoredEntry[]>;
};

function normalize(values: number[]) {
  const vector = Float32Array.from(values);
  let sum = 0;
  for (const value of vector) {
    if (!Number.isFinite(value))
      throw new Error("Embedding model returned an invalid (NaN) vector.");
    sum += value * value;
  }
  const norm = Math.sqrt(sum) || 1;
  for (let i = 0; i < vector.length; i++) vector[i] /= norm;
  return vector;
}

export function createSemanticIndex(
  userData: string,
  options: {
    model?: string;
    runtime?: SemanticRuntime;
  } = {},
) {
  const model = options.model ?? defaultEmbeddingModel;
  const runtime = options.runtime ?? createLlamaRuntime(userData, { model });
  const directory = path.join(
    userData,
    "semantic",
    model.replace(/[^\w.-]+/g, "_"),
  );
  const indexFile = path.join(directory, "index.json");
  const vectorsFile = path.join(directory, "vectors.bin");
  const notes = new Map<string, Entry[]>();
  const queryVectorCache = new Map<string, Float32Array>();
  let dimensions = 0;
  let loaded: Promise<void> | undefined;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;
  let saving = Promise.resolve();

  function load() {
    loaded ??= (async () => {
      try {
        const index = JSON.parse(
          await fs.readFile(indexFile, "utf8"),
        ) as StoredIndex;
        if (index.version !== indexVersion || index.model !== model) return;
        const bytes = await fs.readFile(vectorsFile);
        const all = new Float32Array(
          bytes.buffer,
          bytes.byteOffset,
          bytes.byteLength / 4,
        );
        dimensions = index.dimensions;
        let offset = 0;
        for (const [id, entries] of Object.entries(index.notes)) {
          notes.set(
            id,
            entries.map((entry) => {
              const vector = all.slice(offset, offset + dimensions);
              offset += dimensions;
              return { ...entry, vector };
            }),
          );
        }
        if (offset !== all.length) throw new Error("Index size mismatch.");
      } catch (error) {
        notes.clear();
        dimensions = 0;
        if ((error as NodeJS.ErrnoException).code !== "ENOENT")
          console.warn("[semantic] discarding index:", error);
      }
    })();
    return loaded;
  }

  function scheduleSave() {
    dirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = undefined;
      saving = saving.then(save, save);
    }, 1500);
  }

  async function save() {
    dirty = false;
    const stored: StoredIndex = {
      version: indexVersion,
      model,
      dimensions,
      notes: {},
    };
    let count = 0;
    for (const entries of notes.values()) count += entries.length;
    const all = new Float32Array(count * dimensions);
    let offset = 0;
    for (const [id, entries] of notes) {
      stored.notes[id] = entries.map(({ vector, ...entry }) => {
        all.set(vector, offset);
        offset += dimensions;
        return entry;
      });
    }
    try {
      await fs.mkdir(directory, { recursive: true });
      await fs.writeFile(vectorsFile + ".tmp", Buffer.from(all.buffer));
      await fs.writeFile(indexFile + ".tmp", JSON.stringify(stored));
      await fs.rename(vectorsFile + ".tmp", vectorsFile);
      await fs.rename(indexFile + ".tmp", indexFile);
    } catch (error) {
      console.error("[semantic] save failed:", error);
    }
  }

  async function postEmbeddings(
    url: string,
    input: (string | { prompt_string: string; multimodal_data: string[] })[],
    timeout = 120_000,
  ) {
    let response: Response;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      response = await Promise.race([
        fetch(`${url}/v1/embeddings`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ input }),
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("Embedding server took too long to answer.")),
            timeout,
          );
        }),
      ]);
    } catch (error) {
      if (/too long/.test((error as Error).message)) throw error;
      throw new Error(
        `Embedded semantic search server failed to respond: ${(error as Error).message}`,
      );
    } finally {
      clearTimeout(timer);
    }
    const json = (await response.json().catch(() => ({}))) as {
      data?: { index: number; embedding: number[] }[];
      error?: { message?: string } | string;
    };
    if (!response.ok) {
      const detail =
        typeof json.error === "string"
          ? json.error
          : json.error?.message || response.statusText;
      throw new Error(`Embedding server error: ${detail}`);
    }
    const ordered = [...(json.data ?? [])].sort((a, b) => a.index - b.index);
    if (ordered.length !== input.length)
      throw new Error("Embedding server returned the wrong number of vectors.");
    return ordered.map((item) => normalize(item.embedding));
  }

  async function embed(inputs: SemanticEmbedItem["input"][]) {
    const { url, mediaMarker } = await runtime.ensureRunning();
    const payload = inputs.map((item) =>
      typeof item === "string"
        ? item.slice(0, maxTextChars)
        : { prompt_string: mediaMarker, multimodal_data: [item.image] },
    );
    return postEmbeddings(url, payload);
  }

  async function queryVector(text: string): Promise<Float32Array | undefined> {
    const cacheKey = `${model}\0${text}`;
    const cached = queryVectorCache.get(cacheKey);
    if (cached) {
      // Refresh LRU position
      queryVectorCache.delete(cacheKey);
      queryVectorCache.set(cacheKey, cached);
      return cached;
    }
    const [vector] = await embed([queryPrefix + text]);
    if (!vector) return undefined;
    queryVectorCache.set(cacheKey, vector);
    if (queryVectorCache.size > maxCachedQueryVectors) {
      const oldest = queryVectorCache.keys().next().value;
      if (oldest !== undefined) queryVectorCache.delete(oldest);
    }
    return vector;
  }

  return {
    model,

    async status(): Promise<SemanticStatus> {
      await load();
      let chunks = 0;
      let indexed = 0;
      for (const entries of notes.values()) {
        chunks += entries.length;
        if (entries.length) indexed++;
      }
      const installed = await runtime.isInstalled();
      if (installed) return { model, ready: true, notes: indexed, chunks };
      return {
        model,
        ready: false,
        notes: indexed,
        chunks,
        error:
          "Semantic search model isn't downloaded yet. Run “Download semantic search model”.",
      };
    },

    async plan(entries: SemanticPlanEntry[]) {
      await load();
      const wanted = new Map(entries.map((entry) => [entry.id, entry.keys]));
      let changed = false;
      for (const id of notes.keys())
        if (!wanted.has(id)) {
          notes.delete(id);
          changed = true;
        }
      const missing: SemanticPlanEntry[] = [];
      for (const [id, keys] of wanted) {
        const keep = new Set(keys);
        const current = notes.get(id) ?? [];
        const kept = current.filter((entry) => keep.has(entry.key));
        if (kept.length !== current.length || !notes.has(id)) {
          notes.set(id, kept);
          changed = true;
        }
        const have = new Set(kept.map((entry) => entry.key));
        const need = keys.filter((key) => !have.has(key));
        if (need.length) missing.push({ id, keys: need });
      }
      if (changed) scheduleSave();
      return { missing, changed };
    },

    async embed(items: SemanticEmbedItem[]) {
      await load();
      if (!items.length) return;
      const vectors = await embed(items.map((item) => item.input));
      if (dimensions && vectors[0]!.length !== dimensions) {
        notes.clear();
        queryVectorCache.clear();
      }
      dimensions = vectors[0]!.length;
      items.forEach((item, index) => {
        const entries = notes.get(item.noteId);
        if (!entries) return;
        const next: Entry = {
          key: item.key,
          kind: typeof item.input === "string" ? "text" : "image",
          elementId: item.elementId,
          vector: vectors[index]!,
        };
        const at = entries.findIndex((entry) => entry.key === item.key);
        if (at >= 0) entries[at] = next;
        else entries.push(next);
      });
      scheduleSave();
    },

    /**
     * Best-matching chunk per note, most similar first.
     * When `options.eligibleIds` is supplied, only those notes are scored,
     * before `limit` is applied.
     */
    async search(
      query: string,
      options: SemanticSearchOptions = {},
    ): Promise<SemanticHit[]> {
      await load();
      const text = query.trim();
      const limit = options.limit ?? 50;
      if (!text || !dimensions || !notes.size) return [];
      const eligible = options.eligibleIds ? new Set(options.eligibleIds) : undefined;
      if (eligible && eligible.size === 0) return [];
      const q = await queryVector(text);
      if (!q || q.length !== dimensions) return [];
      const hits: SemanticHit[] = [];
      for (const [noteId, entries] of notes) {
        if (eligible && !eligible.has(noteId)) continue;
        let best: SemanticHit | undefined;
        for (const entry of entries) {
          const v = entry.vector;
          let score = 0;
          for (let i = 0; i < dimensions; i++) score += v[i]! * q[i]!;
          if (!best || score > best.score)
            best = {
              noteId,
              score,
              kind: entry.kind,
              elementId: entry.elementId,
            };
        }
        if (best) hits.push(best);
      }
      return hits.sort((a, b) => b.score - a.score).slice(0, limit);
    },

    async pull(onProgress?: (progress: SemanticDownloadProgress) => void) {
      await runtime.install(onProgress);
    },

    async clear() {
      await load();
      notes.clear();
      queryVectorCache.clear();
      dimensions = 0;
      scheduleSave();
    },

    async dispose() {
      clearTimeout(saveTimer);
      saveTimer = undefined;
      if (dirty) saving = saving.then(save, save);
      await saving;
      await runtime.stop();
    },
  };
}
