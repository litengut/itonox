/**
 * Typed builders for tests. Excalidraw brands file ids and data URLs as
 * `string & { _brand }`, which only a cast can produce from a plain string;
 * these two functions are the only place that cast lives.
 */
import type { ExcalidrawElement, FileId } from "@excalidraw/element/types";
import type { BinaryFileData, DataURL } from "@excalidraw/excalidraw/types";

export const fileId = (id: string): FileId => id as FileId;

export function binaryFile(
  id: string,
  dataURL = "data:,",
  mimeType: BinaryFileData["mimeType"] = "image/png",
  created = 0,
): BinaryFileData {
  return { id: fileId(id), dataURL: dataURL as DataURL, mimeType, created };
}

/**
 * A scene element with only the fields a test cares about. Real elements carry
 * ~25 fields the code under test never reads; the single cast here (checked by
 * TS as overlapping) lets fixtures omit them.
 */
export function fixtureElement(
  fields: { id: string; type: string } & Record<string, unknown>,
): ExcalidrawElement {
  return fields as ExcalidrawElement;
}
