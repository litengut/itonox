import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { TextEdit } from "./writer";

export type NewTextBox = {
  id: string;
  text: string;
  x: number;
  y: number;
  width: number;
  fontSize?: number;
  markdown?: boolean;
};

export type SceneWritePlan = {
  textEdits: TextEdit[];
  newTextBoxes: NewTextBox[];
  fallbackElementIds: string[];
  unsupportedCount: number;
};

function readElementText(element: ExcalidrawElement): string | null {
  if (element.type !== "text") return null;
  const raw = "rawText" in element ? element.rawText : undefined;
  const orig = "originalText" in element ? element.originalText : undefined;
  return (typeof raw === "string" && raw) || (typeof orig === "string" ? orig : "");
}

function isSingleNonEmptyLine(text: string): boolean {
  return text.trim().length > 0 && !/[\r\n]/.test(text);
}

/** Stable visual signature for an Excalidraw element so we detect local edits after OneNote sync. */
export function elementSyncSignature(element: ExcalidrawElement): string {
  const pts =
    "points" in element && Array.isArray(element.points)
      ? element.points.map((p) => `${Math.round(p[0])},${Math.round(p[1])}`).join(";")
      : "";
  const text =
    element.type === "text" ? readElementText(element) ?? "" : "";
  const fontSize =
    "fontSize" in element && typeof element.fontSize === "number"
      ? element.fontSize
      : 0;
  return [
    element.type,
    element.subtype ?? "",
    Math.round(element.x),
    Math.round(element.y),
    Math.round(element.width),
    Math.round(element.height),
    Math.round((element.angle ?? 0) * 100),
    element.strokeColor ?? "",
    element.backgroundColor ?? "",
    fontSize,
    text,
    pts,
  ].join("|");
}

/**
 * Diff an Excalidraw scene against its imported OneNote baseline (objectId -> original text).
 * - Edited single-line mapped paragraphs -> native TextEdit
 * - New standalone plain text elements -> native NewTextBox
 * - Other new/unmapped elements (drawings, shapes, arrows) -> fallbackElementIds for exportToBlob()
 */
export function diffSceneForOneNote(
  pageId: string,
  elements: readonly ExcalidrawElement[],
  baselineText: Readonly<Record<string, string>>,
): SceneWritePlan {
  const textEdits: TextEdit[] = [];
  const newTextBoxes: NewTextBox[] = [];
  const fallbackElementIds: string[] = [];
  let unsupportedCount = 0;
  const seenMappedObjects = new Set<string>();

  for (const element of elements) {
    if (element.isDeleted) continue;
    const data = element.customData as
      | {
          oneNotePageHeader?: string;
          oneNote?: {
            pageId?: string;
            objectId?: string;
            objectIds?: string[];
            syncedSig?: string;
          };
        }
      | undefined;

    if (data?.oneNotePageHeader) continue;

    const mapped = data?.oneNote;
    if (mapped && mapped.pageId === pageId) {
      // Existing mapped OneNote object
      const objectIds = mapped.objectIds;
      if (objectIds) {
        for (const id of objectIds) seenMappedObjects.add(id);
      }
      if (mapped.objectId && mapped.syncedSig) {
        // Excalidraw drawing/math previously synced as a OneNote PNG:
        // only re-render if edited locally since last sync.
        if (elementSyncSignature(element) !== mapped.syncedSig) {
          fallbackElementIds.push(element.id);
        }
        continue;
      }
      if (element.type === "text" && objectIds?.length === 1) {
        const objectId = objectIds[0]!;
        const current = readElementText(element);
        const expected = baselineText[objectId];
        if (current !== null && expected !== undefined && current !== expected) {
          if (isSingleNonEmptyLine(current) && isSingleNonEmptyLine(expected)) {
            textEdits.push({
              pageId,
              objectId,
              expectedText: expected,
              text: current,
            });
          } else {
            unsupportedCount++;
          }
        }
      }
      continue;
    }

    // New element created in Itonox
    if (
      element.type === "text" &&
      !element.containerId &&
      (!element.subtype || element.subtype === "markdown")
    ) {
      const text = readElementText(element);
      if (text && text.trim().length > 0) {
        newTextBoxes.push({
          id: element.id,
          text,
          x: Math.round(element.x),
          y: Math.round(element.y),
          width: Math.max(80, Math.round(element.width)),
          ...(Number.isFinite(element.fontSize) && element.fontSize > 0
            ? { fontSize: element.fontSize }
            : {}),
          ...(element.subtype === "markdown" ? { markdown: true } : {}),
        });
        continue;
      }
    }

    // Unmapped drawing/shape/bound text -> rasterize via exportToBlob()
    fallbackElementIds.push(element.id);
  }

  for (const objectId of Object.keys(baselineText)) {
    if (!seenMappedObjects.has(objectId)) unsupportedCount++;
  }

  return { textEdits, newTextBoxes, fallbackElementIds, unsupportedCount };
}

/** Extract baseline objectId -> text map from freshly imported OneNote canvas elements. */
export function extractOneNoteBaseline(
  elements: readonly ExcalidrawElement[],
): Record<string, string> {
  const baseline: Record<string, string> = {};
  for (const element of elements) {
    if (element.isDeleted || element.type !== "text") continue;
    const mapped = (
      element.customData as { oneNote?: { objectIds?: string[] } } | undefined
    )?.oneNote;
    if (mapped?.objectIds?.length === 1) {
      const text = readElementText(element);
      if (text !== null) baseline[mapped.objectIds[0]!] = text;
    }
  }
  return baseline;
}
