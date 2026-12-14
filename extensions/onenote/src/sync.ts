import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import {
  diffSceneForOneNote,
  elementSyncSignature,
  extractOneNoteBaseline,
  syncOneNoteSection,
} from "./format";
import { noteDateKey, type Note } from "@itonox/notes";
import { readTags, withTags } from "@itonox/tags/properties/model";
import type {
  DownloadedSection,
  OneNotePushImage,
  OneNotePushRequest,
  OneNotePushResult,
} from "./types";
import { oneNoteTags } from "./tags";

export { oneNoteTags };

type OneNoteLocation = {
  notebookName: string;
  groupPath?: string[];
  sectionName: string;
};

/**
 * Replace the managed OneNote tags while preserving user-added tags. Tags from
 * the note's previous OneNote location are removed before the current
 * location's tags are added.
 */
export function replaceOneNoteTags(
  existingTags: readonly string[],
  managedTags: string[],
  previous?: OneNoteLocation,
): string[] {
  const stale = new Set(
    previous
      ? oneNoteTags(
          previous.notebookName,
          previous.groupPath ?? [],
          previous.sectionName,
        )
      : ["onenote"],
  );
  const kept = existingTags.filter((tag) => {
    const lower = tag.toLowerCase();
    return !stale.has(lower);
  });
  const have = new Set(kept.map((tag) => tag.toLowerCase()));
  for (const tag of managedTags) {
    if (!have.has(tag.toLowerCase())) {
      kept.push(tag);
      have.add(tag.toLowerCase());
    }
  }
  return kept;
}

/**
 * Give every note linked to OneNote its `onenote` tag back, e.g. after the tag
 * was removed or deleted. Unchanged notes keep their identity so callers can
 * detect which ones need saving.
 */
export function ensureOneNoteTag(notes: Note[]): Note[] {
  return notes.map((note) => {
    const tags = readTags(note);
    return !note.oneNote || tags.some((tag) => tag.toLowerCase() === "onenote")
      ? note
      : withTags(note, [...tags, "onenote"]);
  });
}

const unsyncedCache = new WeakMap<
  readonly unknown[],
  { baseline: unknown; pageId: string; count: number }
>();

/**
 * How many changes sync would upload for a synced canvas: the same diff a push
 * sends. Edits sync can't upload (tags, titles) don't count. Cached per scene
 * and baseline, so reading it for many notes stays cheap.
 */
export function unsyncedChangeCount(note: Note): number {
  const link = note.oneNote;
  if (!link || note.kind !== "canvas") return 0;
  const cached = unsyncedCache.get(note.elements);
  if (cached && cached.baseline === link.baselineText && cached.pageId === link.pageId)
    return cached.count;
  const diff = diffSceneForOneNote(link.pageId, note.elements, link.baselineText);
  const count = diff.textEdits.length + diff.newTextBoxes.length + diff.fallbackElementIds.length;
  unsyncedCache.set(note.elements, { baseline: link.baselineText, pageId: link.pageId, count });
  return count;
}

function hasLocalEdits(note: Note): boolean {
  if (!note.oneNote) return false;
  const plan = diffSceneForOneNote(
    note.oneNote.pageId,
    note.elements,
    note.oneNote.baselineText,
  );
  return (
    plan.textEdits.length > 0 ||
    plan.newTextBoxes.length > 0 ||
    plan.fallbackElementIds.length > 0 ||
    plan.unsupportedCount > 0
  );
}

/**
 * Reconcile a freshly pulled OneNote canvas against an existing local note:
 * whenever an incoming OneNote PNG matches a previously pushed Excalidraw element
 * (via `customData.oneNote.objectId`), keep the real editable Excalidraw element(s)
 * instead of replacing them with the flat PNG — and apply any (dx, dy) position shift
 * if the PNG was moved in OneNote.
 */
export function reconcilePulledCanvas(
  existingElements: readonly ExcalidrawElement[],
  existingFiles: BinaryFiles,
  pulledElements: readonly ExcalidrawElement[],
  pulledFiles: BinaryFiles,
): { elements: ExcalidrawElement[]; files: BinaryFiles } {
  const localByImageId = new Map<string, ExcalidrawElement[]>();
  for (const el of existingElements) {
    if (el.isDeleted) continue;
    const meta = (
      el.customData as
        | {
            oneNote?: {
              objectId?: string;
              syncedSig?: string;
              syncedImageX?: number;
              syncedImageY?: number;
            };
          }
        | undefined
    )?.oneNote;
    if (meta?.objectId && meta.syncedSig) {
      const bucket = localByImageId.get(meta.objectId);
      if (bucket) bucket.push(el);
      else localByImageId.set(meta.objectId, [el]);
    }
  }

  const localByKey = localDrawingsByKey(existingElements);
  if (!localByImageId.size && !localByKey.size) {
    return { elements: [...pulledElements], files: { ...pulledFiles } };
  }

  const nextElements: ExcalidrawElement[] = [];
  const nextFiles: BinaryFiles = { ...pulledFiles };
  const replacedIds = new Set<string>();
  const usedLocalIds = new Set<string>();

  for (const pulled of pulledElements) {
    const pulledMeta = (
      pulled.customData as
        | {
            oneNote?: {
              objectId?: string;
              pageId?: string;
              itonoxKey?: string;
            };
          }
        | undefined
    )?.oneNote;
    const imgObjId = pulled.type === "image" ? pulledMeta?.objectId : undefined;
    const key = pulled.type === "image" ? pulledMeta?.itonoxKey : undefined;
    // Stamped elements first; otherwise the drawing named by the image's
    // `itonox:<key>` source path, for drawings that lost their stamps.
    const locals = (
      (imgObjId && localByImageId.get(imgObjId)) ||
      (key && localByKey.get(key)) ||
      undefined
    )?.filter((el) => !usedLocalIds.has(el.id));

    if (locals?.length && imgObjId && !replacedIds.has(imgObjId)) {
      replacedIds.add(imgObjId);
      if ("fileId" in pulled && pulled.fileId) {
        delete nextFiles[pulled.fileId];
      }
      for (const local of locals) {
        usedLocalIds.add(local.id);
        const lm =
          (
            local.customData as
              | {
                  oneNote?: {
                    syncedImageX?: number;
                    syncedImageY?: number;
                    unitKey?: string;
                    [k: string]: unknown;
                  };
                }
              | undefined
          )?.oneNote ?? {};
        const dx =
          typeof lm.syncedImageX === "number"
            ? Math.round(pulled.x - lm.syncedImageX)
            : 0;
        const dy =
          typeof lm.syncedImageY === "number"
            ? Math.round(pulled.y - lm.syncedImageY)
            : 0;
        const moved = Math.abs(dx) > 1 || Math.abs(dy) > 1;
        const shifted = moved
          ? ({ ...local, x: local.x + dx, y: local.y + dy } as ExcalidrawElement)
          : local;
        const updated = {
          ...shifted,
          customData: {
            ...shifted.customData,
            oneNote: {
              ...lm,
              ...(pulledMeta?.pageId ? { pageId: pulledMeta.pageId } : {}),
              objectId: imgObjId,
              unitKey: lm.unitKey ?? key,
              syncedImageX: Math.round(pulled.x),
              syncedImageY: Math.round(pulled.y),
              syncedSig: elementSyncSignature(shifted),
            },
          },
        } as ExcalidrawElement;
        nextElements.push(updated);
        if (
          "fileId" in local &&
          local.fileId &&
          existingFiles[local.fileId]
        ) {
          nextFiles[local.fileId] = existingFiles[local.fileId]!;
        }
      }
      continue;
    }

    nextElements.push(pulled);
  }

  return { elements: nextElements, files: nextFiles };
}

/**
 * Local drawings by the keys Nox gives the images it uploads: `el-<first
 * element id>` for a new page, `el-<hash of the element ids>` (or the stamped
 * `unitKey`) for later pushes. Text and images that came from OneNote are left
 * out, since they were never uploaded as drawings.
 */
function localDrawingsByKey(elements: readonly ExcalidrawElement[]) {
  const drawings = elements.filter((el) => {
    if (el.isDeleted) return false;
    const meta = (
      el.customData as { oneNote?: { unitKey?: string } } | undefined
    )?.oneNote;
    return !meta || !!meta.unitKey;
  });
  const byKey = new Map<string, ExcalidrawElement[]>();
  for (const unit of groupFallbackElements(drawings)) {
    byKey.set(`el-${hashIds(unit.elements.map((el) => el.id))}`, unit.elements);
    for (const el of unit.elements) {
      byKey.set(`el-${el.id}`, unit.elements);
      const unitKey = (
        el.customData as { oneNote?: { unitKey?: string } } | undefined
      )?.oneNote?.unitKey;
      if (unitKey) byKey.set(unitKey, unit.elements);
    }
  }
  return byKey;
}

/**
 * Stamp deterministic OneNote objectIds and visual signatures onto local
 * Excalidraw elements right after pushing them to OneNote, so subsequent
 * pulls reconcile back to the real Excalidraw elements instead of PNGs.
 */
export function stampSyncedElements(
  elements: readonly ExcalidrawElement[],
  pageId: string,
  baselineText: Readonly<Record<string, string>>,
  result: OneNotePushResult,
  imageUnits: ReadonlyArray<{
    unitKey: string;
    elementIds: readonly string[];
    x: number;
    y: number;
  }>,
  editedTexts: ReadonlyArray<{ objectId: string; text: string }> = [],
): { elements: ExcalidrawElement[]; baselineText: Record<string, string> } {
  const nextBaseline: Record<string, string> = { ...baselineText };
  for (const edit of editedTexts) {
    nextBaseline[edit.objectId] = edit.text;
  }

  const imageByElementId = new Map<
    string,
    { objectId: string; unitKey: string; x: number; y: number }
  >();
  for (const unit of imageUnits) {
    const objectId = result.mappedImages?.[unit.unitKey];
    if (!objectId) continue;
    for (const elId of unit.elementIds) {
      imageByElementId.set(elId, {
        objectId,
        unitKey: unit.unitKey,
        x: unit.x,
        y: unit.y,
      });
    }
  }

  const nextElements = elements.map((el) => {
    if (el.isDeleted) return el;
    const textObjId = result.mappedTextBoxes?.[el.id];
    if (textObjId && el.type === "text") {
      const text =
        ("rawText" in el && typeof el.rawText === "string" && el.rawText) ||
        ("originalText" in el && typeof el.originalText === "string"
          ? el.originalText
          : "");
      if (text) nextBaseline[textObjId] = text;
      return {
        ...el,
        customData: {
          ...el.customData,
          oneNote: { pageId, objectIds: [textObjId] },
        },
      } as ExcalidrawElement;
    }

    const imgMap = imageByElementId.get(el.id);
    if (imgMap) {
      return {
        ...el,
        customData: {
          ...el.customData,
          oneNote: {
            pageId,
            objectId: imgMap.objectId,
            unitKey: imgMap.unitKey,
            syncedSig: elementSyncSignature(el),
            syncedImageX: imgMap.x,
            syncedImageY: imgMap.y,
          },
        },
      } as ExcalidrawElement;
    }

    return el;
  });

  return { elements: nextElements, baselineText: nextBaseline };
}

/** Merge a downloaded `.one` section into the existing note library without duplicating renamed sections or clobbering local edits. */
export async function mergeDownloadedSection(
  notes: Note[],
  section: DownloadedSection,
  syncFn: typeof syncOneNoteSection = syncOneNoteSection,
): Promise<{
  notes: Note[];
  imported: number;
  updated: number;
  unchanged: number;
  conflicts: number;
}> {
  const bySectionPage = new Map<string, Note>();
  const byNotebookPage = new Map<string, Note>();
  for (const note of notes) {
    if (!note.oneNote) continue;
    bySectionPage.set(
      `${note.oneNote.sectionPath}::${note.oneNote.pageId}`,
      note,
    );
    byNotebookPage.set(
      `${note.oneNote.notebookId}::${note.oneNote.pageId}`,
      note,
    );
  }

  const findExisting = (pageId: string) =>
    bySectionPage.get(`${section.sectionPath}::${pageId}`) ??
    byNotebookPage.get(`${section.notebookId}::${pageId}`);

  const bufferCopy = Uint8Array.from(section.bytes).buffer;
  const { canvases, outline } = await syncFn(
    bufferCopy,
    (pageId, revision) => findExisting(pageId)?.oneNote?.revision !== revision,
  );

  const managedTags = oneNoteTags(
    section.notebookName,
    section.groupPath,
    section.sectionName,
  );
  const canvasByPage = new Map(canvases.map((c) => [c.pageId, c]));
  const replacements = new Map<string, Note>();
  const additions: Note[] = [];
  let imported = 0;
  let updated = 0;
  let unchanged = 0;
  let conflicts = 0;

  for (const item of outline) {
    const pageTags = item.readOnly
      ? [...managedTags, "view-mode"]
      : managedTags;
    const existing = findExisting(item.id);
    const canvas = canvasByPage.get(item.id);
    const baseLink = {
      siteUrl: section.siteUrl,
      notebookId: section.notebookId,
      notebookName: section.notebookName,
      sectionPath: section.sectionPath,
      sectionName: section.sectionName,
      groupPath: section.groupPath,
      pageId: item.id,
    };

    if (!canvas) {
      if (existing?.oneNote) {
        unchanged++;
        const tags = readTags(existing);
        const nextTags = replaceOneNoteTags(tags, pageTags, existing.oneNote);
        const renamed =
          existing.oneNote.sectionPath !== section.sectionPath ||
          existing.oneNote.sectionName !== section.sectionName ||
          existing.oneNote.notebookName !== section.notebookName ||
          JSON.stringify(existing.oneNote.groupPath) !==
            JSON.stringify(section.groupPath) ||
          JSON.stringify(tags) !== JSON.stringify(nextTags);
        if (renamed) {
          replacements.set(existing.id, {
            ...withTags(existing, nextTags),
            oneNote: { ...existing.oneNote, ...baseLink },
          });
        }
      }
      continue;
    }

    const parsedCreated = Date.parse(canvas.createdAt ?? "");
    const creationDate = Number.isFinite(parsedCreated)
      ? noteDateKey(parsedCreated)
      : existing?.creationDate ?? noteDateKey(Date.now());

    const reconciled = existing
      ? reconcilePulledCanvas(
          existing.elements,
          existing.files,
          canvas.elements,
          canvas.files,
        )
      : { elements: canvas.elements, files: canvas.files };

    const merged: Note = withTags({
      id: existing?.id ?? crypto.randomUUID(),
      title: canvas.title || existing?.title || "Untitled OneNote page",
      kind: "canvas",
      updated: Date.now(),
      creationDate,
      markdown: existing?.markdown ?? "",
      properties: existing?.properties,
      elements: reconciled.elements,
      files: reconciled.files,
      conversation: existing?.conversation,
      oneNote: {
        ...baseLink,
        revision: canvas.revision,
        baselineText: extractOneNoteBaseline(reconciled.elements),
        lastSyncedAt: Date.now(),
      },
    }, replaceOneNoteTags(existing ? readTags(existing) : [], pageTags, existing?.oneNote));

    if (existing && hasLocalEdits(existing)) {
      conflicts++;
      const plan = diffSceneForOneNote(
        existing.oneNote!.pageId,
        existing.elements,
        existing.oneNote!.baselineText,
      );
      const parts = [
        plan.textEdits.length ? `${plan.textEdits.length} text edits` : "",
        plan.newTextBoxes.length ? `${plan.newTextBoxes.length} new boxes` : "",
        plan.fallbackElementIds.length
          ? `${plan.fallbackElementIds.length} drawings`
          : "",
        plan.unsupportedCount ? `${plan.unsupportedCount} other edits` : "",
      ].filter(Boolean);
      const conflictSummary = parts.length
        ? `OneNote changed while you had ${parts.join(", ")} locally.`
        : "This page changed in OneNote while you also had unsynced local edits.";

      replacements.set(existing.id, {
        ...withTags(
          existing,
          replaceOneNoteTags(readTags(existing), pageTags, existing.oneNote),
        ),
        oneNote: existing.oneNote
          ? { ...existing.oneNote, ...baseLink }
          : undefined,
      });

      const existingConflict = notes.find(
        (n) =>
          readTags(n).includes("onenote-conflict") &&
          (n.oneNote?.conflictOf === existing.id ||
            (n.oneNote?.pageId === baseLink.pageId && n.id !== existing.id)),
      );
      const conflictTags = replaceOneNoteTags(
        existingConflict ? readTags(existingConflict) : [],
        pageTags,
        existingConflict?.oneNote,
      );
      const conflictNote: Note = withTags({
        ...merged,
        id: existingConflict?.id ?? crypto.randomUUID(),
        title: `${merged.title} (OneNote conflict)`,
        properties: existingConflict?.properties,
        conversation: undefined,
        oneNote: {
          ...merged.oneNote!,
          conflictOf: existing.id,
          conflictSummary,
        },
      }, [...new Set([...conflictTags, "onenote-conflict"])]);
      if (existingConflict) {
        replacements.set(existingConflict.id, conflictNote);
      } else {
        additions.push(conflictNote);
      }
    } else if (existing) {
      updated++;
      replacements.set(existing.id, merged);
    } else {
      imported++;
      additions.push(merged);
    }
  }

  return {
    notes: [
      ...additions,
      ...notes.map((note) => replacements.get(note.id) ?? note),
    ],
    imported,
    updated,
    unchanged,
    conflicts,
  };
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Shift new content inside the OneNote page margins. */
export function oneNotePageOffset(
  ...groups: ReadonlyArray<readonly { x: number; y: number }[]>
) {
  let minX = Infinity;
  let minY = Infinity;
  for (const group of groups) {
    for (const point of group) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
    }
  }
  return {
    offsetX: Number.isFinite(minX) && minX < 48 ? 48 - minX : 0,
    offsetY: Number.isFinite(minY) && minY < 120 ? 120 - minY : 0,
  };
}

export type RenderedFallbackPng = {
  blob: Blob;
  /** Unscaled 1x CSS pixel width matching the PNG aspect ratio. */
  width: number;
  /** Unscaled 1x CSS pixel height matching the PNG aspect ratio. */
  height: number;
  /** Optional x/y shift (e.g. -exportPadding) so content stays aligned with element bounds. */
  offsetX?: number;
  offsetY?: number;
};

/**
 * Rasterize an Excalidraw-exported SVG (which synchronously renders MathJax,
 * Markdown subtypes, and inlined custom fonts) onto a High-DPI PNG canvas,
 * returning both the PNG blob and its exact 1x CSS dimensions to prevent stretching.
 */
export async function svgToHighDpiPng(
  svg: SVGSVGElement,
  exportPadding = 0,
  maxWidthOrHeight = 4096,
): Promise<RenderedFallbackPng> {
  const vb = svg.viewBox?.baseVal;
  const cssWidth = Math.max(
    1,
    vb && vb.width > 0 ? vb.width : Number(svg.getAttribute("width")) || 100,
  );
  const cssHeight = Math.max(
    1,
    vb && vb.height > 0 ? vb.height : Number(svg.getAttribute("height")) || 100,
  );
  let width = Math.ceil(Number(svg.getAttribute("width")) || cssWidth);
  let height = Math.ceil(Number(svg.getAttribute("height")) || cssHeight);
  const maxDim = Math.max(width, height);
  if (maxDim > maxWidthOrHeight) {
    const ratio = maxWidthOrHeight / maxDim;
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
    svg.setAttribute("width", String(width));
    svg.setAttribute("height", String(height));
  }
  const serialized = new XMLSerializer().serializeToString(svg);
  const svgBlob = new Blob([serialized], {
    type: "image/svg+xml;charset=utf-8",
  });
  const url = URL.createObjectURL(svgBlob);
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Failed to rasterize SVG to PNG"));
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas context unavailable");
    ctx.drawImage(img, 0, 0, width, height);
    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );
    if (!pngBlob) throw new Error("Failed to encode PNG blob");
    return {
      blob: pngBlob,
      width: Math.round(cssWidth),
      height: Math.round(cssHeight),
      offsetX: -exportPadding,
      offsetY: -exportPadding,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function hashIds(ids: string[]): string {
  let h = 2166136261;
  for (const ch of ids.join(",")) {
    h = Math.imul(h ^ ch.codePointAt(0)!, 16777619);
  }
  return (h >>> 0).toString(16);
}

type FallbackUnit = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  elements: ExcalidrawElement[];
};

/**
 * Group fallback elements ONLY by explicit Excalidraw bindings (containerId + groupIds)
 * so every unmapped element renders as its own individual PNG in OneNote.
 */
export function groupFallbackElements(
  elements: readonly ExcalidrawElement[],
): FallbackUnit[] {
  const byId = new Map(elements.map((el) => [el.id, el]));
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) && parent.get(root) !== root) {
      root = parent.get(root)!;
    }
    let cur = id;
    while (cur !== root) {
      const next = parent.get(cur)!;
      parent.set(cur, root);
      cur = next;
    }
    return root;
  };
  const unite = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };

  for (const el of elements) parent.set(el.id, el.id);
  const groupOwner = new Map<string, string>();
  for (const el of elements) {
    if ("containerId" in el && el.containerId && byId.has(el.containerId)) {
      unite(el.containerId, el.id);
    }
    for (const gid of el.groupIds ?? []) {
      const owner = groupOwner.get(gid);
      if (owner) unite(owner, el.id);
      else groupOwner.set(gid, el.id);
    }
  }

  const buckets = new Map<string, FallbackUnit>();
  for (const el of elements) {
    const root = find(el.id);
    const existing = buckets.get(root);
    if (existing) {
      existing.minX = Math.min(existing.minX, el.x);
      existing.minY = Math.min(existing.minY, el.y);
      existing.maxX = Math.max(existing.maxX, el.x + el.width);
      existing.maxY = Math.max(existing.maxY, el.y + el.height);
      existing.elements.push(el);
    } else {
      buckets.set(root, {
        minX: el.x,
        minY: el.y,
        maxX: el.x + el.width,
        maxY: el.y + el.height,
        elements: [el],
      });
    }
  }
  return [...buckets.values()];
}

/** Plan and push local canvas edits directly to the SharePoint `.one` section (overwriting in place). */
export async function pushNoteToOneNote(
  note: Note,
  elements: readonly ExcalidrawElement[],
  files: BinaryFiles,
  renderFallbackPng: (
    fallbackElements: readonly ExcalidrawElement[],
    files: BinaryFiles,
  ) => Promise<Blob | RenderedFallbackPng>,
  push: (request: OneNotePushRequest) => Promise<OneNotePushResult>,
): Promise<
  OneNotePushResult & {
    stampedElements: ExcalidrawElement[];
    nextBaselineText: Record<string, string>;
  }
> {
  const link = note.oneNote;
  if (!link) {
    throw new Error("This note is not linked to a OneNote page.");
  }
  const plan = diffSceneForOneNote(link.pageId, elements, link.baselineText);
  const images: OneNotePushImage[] = [];
  const imageUnits: Array<{
    unitKey: string;
    elementIds: string[];
    x: number;
    y: number;
  }> = [];

  if (plan.fallbackElementIds.length) {
    const idSet = new Set(plan.fallbackElementIds);
    const fallbackElements = elements.filter(
      (el) => !el.isDeleted && idSet.has(el.id),
    );
    for (const unit of groupFallbackElements(fallbackElements)) {
      const existingMeta = (
        unit.elements[0]?.customData as
          | { oneNote?: { unitKey?: string; objectId?: string } }
          | undefined
      )?.oneNote;
      const existingUnitKey = existingMeta?.unitKey;
      const existingObjectId = existingMeta?.objectId;
      const unitKey =
        existingUnitKey || `el-${hashIds(unit.elements.map((e) => e.id))}`;
      const rendered = await renderFallbackPng(unit.elements, files);
      const isRich = !(rendered instanceof Blob) && "blob" in rendered;
      const blob = isRich ? rendered.blob : rendered;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const imgWidth = isRich
        ? Math.max(4, rendered.width)
        : Math.max(12, Math.round(unit.maxX - unit.minX));
      const imgHeight = isRich
        ? Math.max(4, rendered.height)
        : Math.max(12, Math.round(unit.maxY - unit.minY));
      const x = Math.round(unit.minX + (isRich ? rendered.offsetX ?? 0 : 0));
      const y = Math.round(unit.minY + (isRich ? rendered.offsetY ?? 0 : 0));
      images.push({
        elementId: unitKey,
        ...(existingObjectId ? { objectId: existingObjectId } : {}),
        extension: "png",
        bytes: bytesToBase64(bytes),
        x,
        y,
        width: imgWidth,
        height: imgHeight,
      });
      imageUnits.push({
        unitKey,
        elementIds: unit.elements.map((e) => e.id),
        x,
        y,
      });
    }
  }

  if (!plan.textEdits.length && !plan.newTextBoxes.length && !images.length) {
    throw new Error("No local edits to publish.");
  }

  const { offsetX, offsetY } = Object.keys(link.baselineText).length
    ? { offsetX: 0, offsetY: 0 }
    : oneNotePageOffset(plan.newTextBoxes, images);

  const shiftedImages = images.map((img) => ({
    ...img,
    x: img.x + offsetX,
    y: img.y + offsetY,
  }));
  const res = await push({
    siteUrl: link.siteUrl,
    sectionPath: link.sectionPath,
    pageId: link.pageId,
    textEdits: plan.textEdits,
    newTextBoxes: plan.newTextBoxes.map((b) => ({
      ...b,
      x: b.x + offsetX,
      y: b.y + offsetY,
    })),
    images: shiftedImages,
  });

  const stamped = stampSyncedElements(
    elements,
    link.pageId,
    link.baselineText,
    res,
    imageUnits.map((u) => ({ ...u, x: u.x + offsetX, y: u.y + offsetY })),
    plan.textEdits.map((e) => ({ objectId: e.objectId, text: e.text })),
  );
  return {
    ...res,
    stampedElements: stamped.elements,
    nextBaselineText: stamped.baselineText,
  };
}
