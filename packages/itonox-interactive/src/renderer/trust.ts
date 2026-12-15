import { createSignal } from "solid-js";
import { z } from "zod";
import { readPreference, writePreference } from "@itonox/core/preferences";
import type { InteractivePermission } from "@itonox/interactive/types";

/**
 * Which interactive note code (and permissions) this device has approved to run.
 *
 * Interactive note code an assistant writes in this app, and the starter code
 * of new notes, is trusted automatically. `solid` blocks in Markdown notes are
 * approved only when the user writes them or runs them after review (see
 * blocks/approvals). Code or permissions that arrive any other way (Git
 * sync, another device, a file edited on disk) wait for the user to review
 * them. Approvals live in this device's preferences, never in the synced
 * library, so a sync can't approve its own code.
 *
 * Saved approvals are SHA-256 digests (`crypto.subtle`, which is async).
 * `isTrusted` stays synchronous: approvals made this session match the
 * source itself, and a saved approval's digest is computed in the background
 * the first time it is asked about (`isTrusted` is false until then and
 * re-runs in reactive scopes once the digest is ready).
 */

const key = "interactiveTrust";
const limit = 2000;
const encoder = new TextEncoder();

function normalizePermissions(permissions?: readonly InteractivePermission[]) {
  if (!permissions?.length) return "";
  return [...new Set(permissions)].sort().join(",");
}

const approvalText = (
  source: string,
  permissions?: readonly InteractivePermission[],
) => `v2\0${normalizePermissions(permissions)}\0${source}`;

const sha256 = async (text: string) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", encoder.encode(text)),
    ),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");

/** SHA-256 digest binding a note's source and its effective permissions. */
export const sourceHash = (
  source: string,
  permissions?: readonly InteractivePermission[],
) => sha256(approvalText(source, permissions));

const approvedSchema = z.record(z.string(), z.string());

const [approved, setApproved] = createSignal<Record<string, string>>(
  approvedSchema.catch({}).parse(readPreference(key)),
);

/**
 * Every approval of this session, not only the latest per note, keyed by the
 * approved text. A `solid` block keeps running its previous code while the
 * user types new code (which replaces the saved approval) until they run it.
 */
const [sessionApproved, setSessionApproved] = createSignal<ReadonlySet<string>>(
  new Set(),
);

/** Digests computed for saved approvals, by approved text. */
const digests = new Map<string, string>();
const pending = new Set<string>();
const [digested, setDigested] = createSignal(0);

async function digest(text: string) {
  const known = digests.get(text);
  if (known !== undefined) return known;
  const hash = await sha256(text);
  if (digests.size > limit) digests.clear();
  digests.set(text, hash);
  pending.delete(text);
  setDigested((count) => count + 1);
  return hash;
}

function digestOf(text: string) {
  const known = digests.get(text);
  if (known === undefined && !pending.has(text)) {
    pending.add(text);
    void digest(text);
  }
  return known;
}

const sessionKey = (noteId: string, text: string) => noteId + "\0" + text;

export function isTrusted(
  noteId: string,
  source: string,
  permissions?: readonly InteractivePermission[],
) {
  digested();
  const text = approvalText(source, permissions);
  if (sessionApproved().has(sessionKey(noteId, text))) return true;
  const saved = approved()[noteId];
  return !!saved && saved === digestOf(text);
}

/**
 * Whether an approval saved by an earlier session is still being checked
 * against `source` (its digest is being computed). Until then `isTrusted` is
 * false, so views should neither run the code nor ask for approval yet.
 */
export function trustPending(
  noteId: string,
  source: string,
  permissions?: readonly InteractivePermission[],
) {
  digested();
  const text = approvalText(source, permissions);
  return (
    !sessionApproved().has(sessionKey(noteId, text)) &&
    noteId in approved() &&
    digestOf(text) === undefined
  );
}

/**
 * Like `isTrusted`, for code that needs the answer for approvals saved by an
 * earlier session at once: waits for the digest.
 */
export async function isTrustedNow(
  noteId: string,
  source: string,
  permissions?: readonly InteractivePermission[],
) {
  const text = approvalText(source, permissions);
  if (sessionApproved().has(sessionKey(noteId, text))) return true;
  const saved = approved()[noteId];
  return !!saved && saved === (await digest(text));
}

/** Whether an approval saved by an earlier session exists for `noteId`. */
export const hasSavedApproval = (noteId: string) => noteId in approved();

let saving: Promise<unknown> = Promise.resolve();

export function trustSource(
  noteId: string,
  source: string,
  permissions?: readonly InteractivePermission[],
) {
  const text = approvalText(source, permissions);
  const session = sessionKey(noteId, text);
  if (!sessionApproved().has(session))
    setSessionApproved((set) => new Set(set).add(session));
  // Saved in order, once the digest is ready.
  saving = saving.then(async () => {
    const hash = await sourceHash(source, permissions);
    if (approved()[noteId] === hash) return;
    const entries = Object.entries({ ...approved(), [noteId]: hash });
    // Oldest approvals go first once there are many notes.
    const next = Object.fromEntries(entries.slice(-limit));
    setApproved(next);
    writePreference(key, next);
  });
  return saving;
}
