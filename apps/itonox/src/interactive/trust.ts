import { createSignal } from "solid-js";
import { readPreference, writePreference } from "../app/preferences";

/**
 * Which interactive note code this device has approved to run.
 *
 * Code Claude writes in this app, and the starter code of new notes, is
 * trusted automatically. Code that arrives any other way (Git sync, another
 * device, a file edited on disk) waits for the user to review it. Approvals
 * live in this device's preferences, never in the synced library, so a sync
 * can't approve its own code.
 */

const key = "interactiveTrust";
const limit = 500;

/** FNV-1a of the source; enough to notice that code changed. */
export function sourceHash(source: string) {
  let hash = 2166136261;
  for (let index = 0; index < source.length; index++)
    hash = Math.imul(hash ^ source.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(36) + ":" + source.length.toString(36);
}

const [approved, setApproved] = createSignal<Record<string, string>>(
  readPreference<Record<string, string>>(key) ?? {},
);

export function isTrusted(noteId: string, source: string) {
  return approved()[noteId] === sourceHash(source);
}

export function trustSource(noteId: string, source: string) {
  const hash = sourceHash(source);
  if (approved()[noteId] === hash) return;
  const entries = Object.entries({ ...approved(), [noteId]: hash });
  // Oldest approvals go first once there are many notes.
  const next = Object.fromEntries(entries.slice(-limit));
  setApproved(next);
  writePreference(key, next);
}
