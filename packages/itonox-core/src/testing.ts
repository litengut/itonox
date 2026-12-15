/**
 * Typed builders for tests. Excalidraw brands file ids and data URLs as
 * `string & { _brand }`, which only a cast can produce from a plain string;
 * `fileId` and `binaryFile` are the only places that cast lives.
 */
import type { ExcalidrawElement, FileId } from "@excalidraw/element/types";
import type { BinaryFileData, DataURL } from "@excalidraw/excalidraw/types";
import { assembleNote } from "./notes/note";
import type { Note } from "./notes/types";
import type { PropertyValues } from "./properties/types";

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

/**
 * A note for tests: the shared stored properties (`title`, `kind`, `created`,
 * `modified`) plus more `properties`, and the kind's data fields.
 */
export function testNote(
  id: string,
  fields: {
    kind: string;
    title?: string;
    created?: number;
    modified?: number;
    properties?: PropertyValues;
  },
  data: object = {},
): Note {
  const { kind, title = id, created = 0, modified = 0, properties } = fields;
  return assembleNote(
    id,
    { title, kind, created, modified, ...properties },
    data,
  );
}
