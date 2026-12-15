import { isKind, type Note } from "@itonox/core/notes";
import { prop } from "@itonox/core/properties";
import {
  hasSavedApproval,
  isTrusted,
  isTrustedNow,
  trustSource,
} from "../renderer/trust";
import { blockScope, blocksToApprove, findSolidFences } from "./fence";

/**
 * Code approved to run in `from` stays approved in `to`, a copy of it (a
 * note created from a template). Code that wasn't approved stays unapproved.
 */
export async function copyApprovals(from: Note, to: Note) {
  if (
    isKind(from, "interactive") &&
    isKind(to, "interactive") &&
    (await isTrustedNow(
      from.id,
      from.source,
      prop(from, "interactive:permissions"),
    ))
  )
    trustSource(to.id, to.source, prop(to, "interactive:permissions"));
  if (isKind(to, "markdown")) {
    for (const fence of findSolidFences(to.text))
      if (await isTrustedNow(blockScope(from.id, fence.key), fence.source))
        trustSource(blockScope(to.id, fence.key), fence.source);
  }
}

/**
 * Block code this session saw without an approval (synced, written by the
 * assistant, or typed into such code). A local edit never approves it, so
 * undoing a deletion or pasting a cut block can't make it run.
 */
const untrustedSeen = new Set<string>();

/** Remembers every unapproved block of a note's Markdown. */
export function rememberUntrustedBlocks(noteId: string, markdown: string) {
  for (const fence of findSolidFences(markdown)) {
    const scope = blockScope(noteId, fence.key);
    if (!fence.source.trim() || isTrusted(scope, fence.source)) continue;
    // An approval saved by an earlier session may match once its digest is
    // computed; only then is the block known to be unapproved.
    if (hasSavedApproval(scope))
      void isTrustedNow(scope, fence.source).then((trusted) => {
        if (!trusted) untrustedSeen.add(fence.source);
      });
    else untrustedSeen.add(fence.source);
  }
}

/** The user approved this code after reviewing it. */
export function approveBlock(noteId: string, key: string, source: string) {
  untrustedSeen.delete(source);
  trustSource(blockScope(noteId, key), source);
}

/**
 * Approves the blocks the user wrote in a local edit from `before` to
 * `after` (see blocksToApprove), then remembers the ones left unapproved.
 */
export function approveLocalEdit(
  noteId: string,
  before: string,
  after: string,
) {
  for (const fence of blocksToApprove(before, after, {
    trusted: (fence) => isTrusted(blockScope(noteId, fence.key), fence.source),
    seenUntrusted: (source) => {
      for (const seen of untrustedSeen) if (source.includes(seen)) return true;
      return false;
    },
  }))
    trustSource(blockScope(noteId, fence.key), fence.source);
  rememberUntrustedBlocks(noteId, after);
}
