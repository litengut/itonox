import { Cursor, requireValid } from "./binary";
import { readFsshttpb } from "./fsshttpb";
import { readRevisionStore } from "./revision-store";
import { projectSection } from "./projection";

/** Page coordinates at 96 units per inch. */
export interface OneNotePlacement {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

export interface OneNoteObject extends Omit<OneNotePlacement, "height"> {
  /** Native extended GUID, scoped to its page. */
  id: string;
  kind: "text";
  text: string;
  editable: boolean;
  fontSize?: number;
  /** First paragraph of a contiguous plain-text block. */
  textBlock?: string;
  markdown?: string;
  link?: string;
}

export interface OneNoteVisual extends OneNotePlacement {
  warning?: string;
  id: string;
  width: number;
  height: number;
  mimeType: string;
  dataURL: string;
  link?: string | null;
  /**
   * Key of the Excalidraw drawing this image was rendered from, when Itonox
   * uploaded it (the image's source path is `itonox:<key>`).
   */
  itonoxKey?: string;
  /** Paragraphs formerly imported as separate text elements. */
  textIds?: string[];
}

export interface OneNoteInkStroke {
  /** Pen positions in page pixels, relative to the ink's origin. */
  points: [number, number][];
  /** Pen diameter in pixels. */
  width: number;
  color: string;
  /** 0 (invisible) to 1 (opaque). */
  opacity: number;
  /** Rectangular pen tip, as used by the highlighter. */
  highlighter?: boolean;
}

export interface OneNoteInk extends Pick<OneNotePlacement, "x" | "y"> {
  id: string;
  strokes: OneNoteInkStroke[];
}

export interface PdfAttachmentInfo extends Pick<OneNotePlacement, "x" | "y"> {
  id: string;
  fileName: string;
  size: number | null;
  printoutPages: number;
  printoutLayout?: OneNotePlacement[];
}

export interface PageSnapshot {
  /** Native extended GUID of the page's object space. */
  id: string;
  title: string;
  titleEditable?: boolean;
  displayDate?: string;
  createdAt?: string;
  modifiedAt?: string;
  level: number;
  linkId?: string;
  readOnly?: boolean;
  objects: OneNoteObject[];
  pdfAttachments: PdfAttachmentInfo[];
  visuals?: OneNoteVisual[];
  inks?: OneNoteInk[];
  attachments?: { id: string; fileName: string; size: number }[];
}

export interface SectionSnapshot {
  format: "fsshttpb" | "revision-store";
  pages: PageSnapshot[];
}

export function parseSectionWithAttachments(
  bytes: Uint8Array,
  imported: ReadonlySet<string>,
) {
  if (!bytes.length) throw new Error("Cannot parse an empty OneNote section.");
  if (bytes.length > 512 * 1024 * 1024) {
    throw new Error(
      "OneNote section exceeds the parser's 512 MiB input limit.",
    );
  }
  const header = new Cursor(bytes);
  requireValid(header.guid() === "7b5c52e4-d88c-4da7-aeb1-5378d02996d3");
  header.take(32);
  const marker = header.guid();
  if (marker === "638de92f-a6d4-4bc1-9a36-b3fc2511a5b7") {
    return projectSection("fsshttpb", readFsshttpb(bytes), imported);
  }
  requireValid(marker === "109add3f-911b-49f5-a5d0-1791edc8aed8");
  return projectSection("revision-store", readRevisionStore(bytes), imported);
}
