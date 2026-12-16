import { createSignal } from "solid-js";
import { isKind, noteTitle, type Note } from "@itonox/core/notes";
import {
  semanticChunks,
  type SemanticBridge,
  type SemanticChunk,
  type SemanticEmbedItem,
} from "./semantic";

const imageSize = 1024;
const textBatch = 16;
const imageBatch = 4;

export type SemanticProgress = { done: number; total: number };

const [semanticVersion, setSemanticVersion] = createSignal(0);
const [semanticProgress, setSemanticProgress] = createSignal<SemanticProgress | null>(null);

/** Bumps whenever the local semantic index adds, updates, or prunes vectors. */
export const semanticVersionSignal = semanticVersion;
export const semanticProgressSignal = semanticProgress;
export const bumpSemanticVersion = () => setSemanticVersion((v) => v + 1);

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** Downscale a raster image data URL to JPEG on white (at most `imageSize` on long side). */
async function imageToJpeg(dataURL: string): Promise<string> {
  const bitmap = await createImageBitmap(await (await fetch(dataURL)).blob());
  const scale = Math.min(1, imageSize / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return blobToBase64(
    await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 }),
  );
}

async function chunkToInput(
  note: Note,
  chunk: SemanticChunk,
): Promise<SemanticEmbedItem["input"] | undefined> {
  if ("text" in chunk) return chunk.text;
  if ("fileId" in chunk && isKind(note, "canvas")) {
    const file = note.files?.[chunk.fileId];
    if (!file) return undefined;
    return { image: await imageToJpeg(file.dataURL) };
  }
  // Ink rendering requires canvas export; skip gracefully when unavailable.
  return undefined;
}

const chunkCache = new WeakMap<Note, SemanticChunk[]>();
function chunksOf(note: Note): SemanticChunk[] {
  let chunks = chunkCache.get(note);
  if (!chunks) {
    chunks = semanticChunks(note);
    chunkCache.set(note, chunks);
  }
  return chunks;
}

/**
 * Incrementally bring the local semantic index up to date with `notes`:
 * - Drops deleted/changed chunks via `semantic.plan`
 * - Embeds text chunks first, then images, in bounded batches
 * - Stops cleanly when `signal` aborts and bumps `semanticVersionSignal` when updated
 */
export async function syncSemanticIndex(
  notes: readonly Note[],
  semantic: SemanticBridge,
  options: {
    signal?: AbortSignal;
    onProgress?: (progress: SemanticProgress) => void;
  } = {},
): Promise<SemanticProgress> {
  const { signal, onProgress } = options;
  const byId = new Map(
    notes.map((note) => [note.id, { note, chunks: chunksOf(note) }]),
  );
  const { missing, changed } = await semantic.plan(
    [...byId.values()].map(({ note, chunks }) => ({
      id: note.id,
      keys: chunks.map((chunk) => chunk.key),
    })),
  );
  const work = missing.flatMap(({ id, keys }) => {
    const entry = byId.get(id);
    if (!entry) return [];
    const wanted = new Set(keys);
    return entry.chunks
      .filter((chunk) => wanted.has(chunk.key))
      .map((chunk) => ({ note: entry.note, chunk }));
  });

  const texts = work.filter(({ chunk }) => "text" in chunk);
  const images = work.filter(({ chunk }) => !("text" in chunk));
  const total = work.length;
  let done = 0;

  if (!total) {
    setSemanticProgress(null);
    if (changed) bumpSemanticVersion();
    return { done: 0, total: 0 };
  }

  const report = () => {
    const p = { done, total };
    setSemanticProgress(done < total ? p : null);
    onProgress?.(p);
  };
  report();

  let embeddedAny = false;
  try {
    for (const [list, size] of [
      [texts, textBatch],
      [images, imageBatch],
    ] as const) {
      for (let i = 0; i < list.length; i += size) {
        if (signal?.aborted) return { done, total };
        const batch = list.slice(i, i + size);
        const items: SemanticEmbedItem[] = [];
        for (const { note, chunk } of batch) {
          try {
            const input = await chunkToInput(note, chunk);
            if (!input) continue;
            items.push({
              noteId: note.id,
              key: chunk.key,
              elementId: "elementId" in chunk ? chunk.elementId : undefined,
              input,
            });
          } catch (error) {
            console.warn("[semantic] skipped", noteTitle(note), chunk.key, error);
          }
        }
        if (items.length) {
          await semantic.embed(items);
          embeddedAny = true;
        }
        done += batch.length;
        report();
      }
    }
  } finally {
    setSemanticProgress(null);
    if (changed || embeddedAny) bumpSemanticVersion();
  }
  return { done, total };
}
