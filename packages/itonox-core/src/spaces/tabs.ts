import type { NoteId } from "../notes/types";
import type { PageId, TabKey, TabRef } from "./types";

/** `note:<id>` / `page:<id>`. State of page refs is not part of the key. */
export const tabKey = (ref: TabRef): TabKey => `${ref.type}:${ref.id}`;

export function parseTabKey(key: string | null | undefined): TabRef | undefined {
  if (!key) return undefined;
  const colon = key.indexOf(":");
  if (colon < 0) return undefined;
  const type = key.slice(0, colon);
  const id = key.slice(colon + 1);
  if (!id) return undefined;
  if (type === "note") return { type: "note", id };
  if (type === "page") return { type: "page", id };
  return undefined;
}

export const noteTab = (id: NoteId): TabKey => `note:${id}`;
export const pageTab = (id: PageId): TabKey => `page:${id}`;

/** The raw note ID used by editor pools and note maps. Pages have none. */
export function noteIdFromTab(key: TabKey | null | undefined): NoteId | undefined {
  const ref = parseTabKey(key);
  return ref?.type === "note" ? ref.id : undefined;
}
