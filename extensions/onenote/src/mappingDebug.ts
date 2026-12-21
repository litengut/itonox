/**
 * What each element of a OneNote-linked canvas maps to on its OneNote page,
 * for the OneNote mapping debug dialog. Pure, so it can be tested.
 */
import {
  diffSceneForOneNote,
  elementSyncSignature,
} from "./format/sync-diff";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import { isKind, type Note } from "@nox/core/notes";
import { prop } from "@nox/core/properties";

export type MappingStatus =
  /** Matches what OneNote has. */
  | "synced"
  /** Changed locally; the next sync uploads it. */
  | "pending"
  /** Changed locally in a way sync can't upload (e.g. multi-line text). */
  | "unsupported"
  /** An image the app uploaded, but no local drawing has its key any more. */
  | "orphan"
  /** In the baseline, but its element is gone locally. */
  | "missing";

export type MappingKind =
  /** OneNote text paragraph(s) shown as an Excalidraw text element. */
  | "text"
  /** Excalidraw drawing uploaded to OneNote as a PNG. */
  | "drawing"
  /** An image that came from OneNote. */
  | "image"
  /** Another OneNote object, e.g. an ink stroke; sync never uploads it. */
  | "onenote"
  /** The page title header. */
  | "header"
  /** Created locally, never uploaded. */
  | "new";

export type MappingRow = {
  kind: MappingKind;
  status: MappingStatus;
  /** Excalidraw element ids (several for a drawing uploaded as one image). */
  elementIds: string[];
  /** Excalidraw element type(s), e.g. "text" or "rectangle, arrow". */
  elementType: string;
  /** OneNote object id(s) on the page. */
  objectIds: string[];
  /** Drawing key written into the uploaded image (`nox:<key>`). */
  key?: string;
  /** Short text or note shown in the dialog. */
  detail: string;
};

type OneNoteMeta = {
  pageId?: string;
  objectId?: string;
  objectIds?: string[];
  unitKey?: string;
  noxKey?: string;
  /** `noxKey` on canvases saved before the rename. */
  itonoxKey?: string;
  syncedSig?: string;
};

function meta(element: ExcalidrawElement) {
  const data = element.customData as
    | { oneNote?: OneNoteMeta; oneNotePageHeader?: string }
    | undefined;
  return { oneNote: data?.oneNote, header: data?.oneNotePageHeader };
}

function textOf(element: ExcalidrawElement) {
  if (element.type !== "text") return "";
  const raw = "rawText" in element ? element.rawText : undefined;
  return (typeof raw === "string" && raw) || element.originalText || "";
}

const short = (text: string, max = 80) => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};

export function oneNoteMapping(
  note: Note,
  elements: readonly ExcalidrawElement[] = isKind(note, "canvas") ? note.elements : [],
): MappingRow[] {
  const link = prop(note, "onenote:link");
  if (!link) return [];
  const live = elements.filter((element) => !element.isDeleted);
  const plan = diffSceneForOneNote(link.pageId, live, link.baselineText);
  const edited = new Set(plan.textEdits.map((edit) => edit.objectId));
  const newText = new Set(plan.newTextBoxes.map((box) => box.id));
  const fallback = new Set(plan.fallbackElementIds);

  const localKeys = new Set<string>();
  for (const element of live) {
    const data = meta(element).oneNote;
    if (data?.unitKey) localKeys.add(data.unitKey);
    localKeys.add(`el-${element.id}`);
  }

  const rows: MappingRow[] = [];
  const drawings = new Map<string, MappingRow>();
  const seenObjects = new Set<string>();

  for (const element of live) {
    const { oneNote, header } = meta(element);
    if (header) {
      rows.push({
        kind: "header",
        status: "synced",
        elementIds: [element.id],
        elementType: element.type,
        objectIds: [],
        detail: short(textOf(element)) || "Page title",
      });
      continue;
    }
    const onPage = oneNote && (!oneNote.pageId || oneNote.pageId === link.pageId);

    // A drawing uploaded as a PNG: group the elements of one image together.
    if (onPage && oneNote.objectId && oneNote.syncedSig) {
      seenObjects.add(oneNote.objectId);
      const changed = elementSyncSignature(element) !== oneNote.syncedSig;
      const row = drawings.get(oneNote.objectId);
      if (row) {
        row.elementIds.push(element.id);
        if (!row.elementType.split(", ").includes(element.type))
          row.elementType += `, ${element.type}`;
        if (changed) row.status = "pending";
        continue;
      }
      const next: MappingRow = {
        kind: "drawing",
        status: changed ? "pending" : "synced",
        elementIds: [element.id],
        elementType: element.type,
        objectIds: [oneNote.objectId],
        key: oneNote.unitKey,
        detail: changed ? "Edited since the last upload" : "Uploaded as an image",
      };
      drawings.set(oneNote.objectId, next);
      rows.push(next);
      continue;
    }

    // An image that came from OneNote.
    if (onPage && element.type === "image" && oneNote.objectId) {
      seenObjects.add(oneNote.objectId);
      const key = oneNote.noxKey ?? oneNote.itonoxKey;
      const orphan = !!key && !localKeys.has(key);
      rows.push({
        kind: "image",
        status: orphan ? "orphan" : "synced",
        elementIds: [element.id],
        elementType: element.type,
        objectIds: [oneNote.objectId],
        key,
        detail: orphan
          ? "Uploaded by Nox, but no local drawing has this key: shown as a flat PNG"
          : key
            ? "Uploaded by Nox"
            : "Image from OneNote",
      });
      continue;
    }

    // Other OneNote objects (ink strokes): imported only, never uploaded.
    if (onPage && oneNote.objectId && !oneNote.objectIds?.length) {
      seenObjects.add(oneNote.objectId);
      rows.push({
        kind: "onenote",
        status: "synced",
        elementIds: [element.id],
        elementType: element.type,
        objectIds: [oneNote.objectId],
        detail:
          element.type === "freedraw"
            ? "Ink stroke from OneNote (edits stay local)"
            : "Object from OneNote (edits stay local)",
      });
      continue;
    }

    // OneNote text.
    if (onPage && oneNote.objectIds?.length) {
      for (const id of oneNote.objectIds) seenObjects.add(id);
      const single = oneNote.objectIds.length === 1 ? oneNote.objectIds[0]! : undefined;
      const current = textOf(element);
      const baseline = single ? link.baselineText[single] : undefined;
      const status: MappingStatus =
        single && edited.has(single)
          ? "pending"
          : baseline !== undefined && current !== baseline
            ? "unsupported"
            : "synced";
      rows.push({
        kind: "text",
        status,
        elementIds: [element.id],
        elementType: element.type,
        objectIds: oneNote.objectIds,
        detail:
          status === "unsupported"
            ? `Edited, but sync can't upload this edit: “${short(current, 60)}”`
            : short(current) || "(empty)",
      });
      continue;
    }

    // Anything else is local only, and uploads on the next sync.
    rows.push({
      kind: "new",
      status: newText.has(element.id) || fallback.has(element.id) ? "pending" : "synced",
      elementIds: [element.id],
      elementType: element.type,
      objectIds: oneNote?.objectId ? [oneNote.objectId] : [],
      detail: newText.has(element.id)
        ? `New text box: “${short(textOf(element), 60)}”`
        : fallback.has(element.id)
          ? "New drawing, uploads as an image"
          : "Not uploaded",
    });
  }

  for (const [objectId, text] of Object.entries(link.baselineText)) {
    if (seenObjects.has(objectId)) continue;
    rows.push({
      kind: "text",
      status: "missing",
      elementIds: [],
      elementType: "",
      objectIds: [objectId],
      detail: `Deleted locally (still in OneNote): “${short(text, 60)}”`,
    });
  }

  return rows;
}
