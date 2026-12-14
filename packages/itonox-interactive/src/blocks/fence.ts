/**
 * `solid` blocks in Markdown notes: fenced code whose info string starts with
 * `solid`, optionally with a stable id:
 *
 *   ```solid id="budget"
 *   <ProgressBar value={properties.progress} />
 *   ```
 *
 * Only top-level fences count (not inside lists or quotes), so the editor,
 * the preview and the state/trust bookkeeping all agree on which blocks a
 * note has. A plain `jsx` fence stays display-only code.
 */

export type SolidFence = {
  /** A single library component embedded in a line of Markdown. */
  inline?: boolean;
  /**
   * Stable identity: the `id` attribute, or `@<n>` (the n-th solid block)
   * for blocks without one. Duplicate ids get `<id>@<n>`. Ids containing `@`
   * are ignored, so an id can never collide with a generated key.
   */
  key: string;
  /** The `id` attribute as written, if any (and usable: no `@`). */
  id?: string;
  /** Position among the note's solid blocks, from 0. */
  index: number;
  /** The whole info string, e.g. `solid id="budget"`. */
  info: string;
  /** The code between the fences, with "\n" line ends. */
  source: string;
  /** Start of the opening fence line and end of the closing fence line. */
  from: number;
  to: number;
  /** The code: from the line after the opening fence to the end of the last code line. */
  codeFrom: number;
  codeTo: number;
  /** 1-based line number of the opening fence. */
  line: number;
  /** False when the note ends before the closing fence. */
  closed: boolean;
};

export type FenceInfo = {
  lang: string;
  id?: string;
  attrs: Record<string, string>;
};

const openFence = /^( {0,3})(`{3,}|~{3,})([^\n]*)$/;
const attr = /([A-Za-z_][\w-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`]+))/g;

/** Splits an info string into its language and `name="value"` attributes. */
export function parseFenceInfo(info: string): FenceInfo {
  const trimmed = info.trim();
  const lang = /^[^\s{]*/.exec(trimmed)![0].toLowerCase();
  const attrs: Record<string, string> = {};
  for (const match of trimmed.slice(lang.length).matchAll(attr))
    attrs[match[1]] = match[2] ?? match[3] ?? match[4] ?? "";
  const id = attrs.id?.trim();
  return { lang, attrs, ...(id && { id }) };
}

export const isSolidInfo = (info: string) =>
  parseFenceInfo(info).lang === "solid";

/** Keep the JSX and identity together when copying plain Markdown. */
export function inlineComponent(source: string, id = newBlockId()) {
  return `{{solid:${id} ${source}}}`;
}

// Match a self-closing component, skipping code spans and escaped markers.
const inlineToken =
  /(`+).*?\1|\\.|\{\{solid:([\w-]+) (<[A-Z][\w$]*\b(?:(?!\{\{solid:).)*?\/>)\}\}/g;

/** Top-level fences and inline components in document order. */
export function findSolidFences(text: string): SolidFence[] {
  const fences: SolidFence[] = [];
  const seen = new Set<string>();
  function keyFor(id: string | undefined, index: number) {
    if (!id) return `@${index}`;
    if (seen.has(id)) return `${id}@${index}`;
    seen.add(id);
    return id;
  }
  let offset = 0;
  let lineNumber = 1;
  // An open fence: its marker, and the fields known so far.
  let open: {
    marker: string;
    indent: number;
    info: string;
    from: number;
    codeFrom: number;
    line: number;
    solid: boolean;
  } | null = null;
  let codeTo = 0;
  // Lazy-continuation contexts (lists, quotes) hide fences from the top level.
  let inContainer = false;
  let previousBlank = true;

  const finish = (to: number, closed: boolean, end: number) => {
    if (!open) return;
    if (open.solid) {
      const parsed = parseFenceInfo(open.info);
      // Generated keys always contain "@" and ids never do, and generated keys
      // are unique by index, so keys can't collide.
      const id = parsed.id?.includes("@") ? undefined : parsed.id;
      const index = fences.length;
      const key = keyFor(id, index);
      const source = text
        .slice(open.codeFrom, Math.max(open.codeFrom, end))
        .replace(/\r\n?/g, "\n");
      fences.push({
        key,
        ...(id && { id }),
        index,
        info: open.info.trim(),
        source: stripIndent(source, open.indent),
        from: open.from,
        to,
        codeFrom: open.codeFrom,
        codeTo: Math.max(open.codeFrom, end),
        line: open.line,
        closed,
      });
    }
    open = null;
  };

  while (offset <= text.length) {
    const newline = text.indexOf("\n", offset);
    const lineEnd = newline < 0 ? text.length : newline;
    const raw = text.slice(offset, lineEnd);
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    const contentEnd = offset + line.length;
    if (open) {
      const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
      if (
        close &&
        close[1][0] === open.marker[0] &&
        close[1].length >= open.marker.length
      ) {
        finish(contentEnd, true, codeTo);
      } else {
        codeTo = contentEnd;
      }
    } else {
      const blank = !line.trim();
      if (blank) inContainer = false;
      else if (previousBlank || !inContainer)
        inContainer = /^\s*(?:[-+*]|\d{1,9}[.)])\s|^\s*>|^ {4,}|^\t/.test(line);
      const match = inContainer ? null : openFence.exec(line);
      // Backtick fences can't have backticks in their info string.
      if (match && !(match[2][0] === "`" && match[3].includes("`"))) {
        open = {
          marker: match[2],
          indent: match[1].length,
          info: match[3],
          from: offset,
          codeFrom: Math.min(text.length, lineEnd + 1),
          line: lineNumber,
          solid: isSolidInfo(match[3]),
        };
        codeTo = open.codeFrom;
      } else if (line.includes("{{solid:") && !/^(?: {4}|\t)/.test(line)) {
        for (const token of line.matchAll(inlineToken)) {
          const [, , id, source] = token;
          if (!id) continue;
          const index = fences.length;
          const from = offset + token.index!;
          const to = from + token[0].length;
          fences.push({
            inline: true,
            id,
            key: keyFor(id, index),
            index,
            info: `solid id="${id}"`,
            source,
            from,
            to,
            codeFrom: to - 2 - source.length,
            codeTo: to - 2,
            line: lineNumber,
            closed: true,
          });
        }
      }
      previousBlank = blank;
    }
    if (newline < 0) break;
    offset = newline + 1;
    lineNumber++;
  }
  if (open) finish(text.length, false, text.length);
  return fences;
}

/** Removes up to `indent` leading spaces from each line, like CommonMark does. */
function stripIndent(source: string, indent: number) {
  if (!indent) return source;
  const pattern = new RegExp(`^ {0,${indent}}`, "gm");
  return source.replace(pattern, "");
}

/** Short random id for a new block, unique among `taken`. */
export function newBlockId(taken: Iterable<string> = []) {
  const used = new Set(taken);
  for (;;) {
    const id = "b" + Math.random().toString(36).slice(2, 8);
    if (!used.has(id)) return id;
  }
}

/** A complete solid fence, ready to insert. */
export function solidFence(source = "", id = newBlockId()) {
  return (
    '```solid id="' +
    id +
    '"\n' +
    source +
    (source && !source.endsWith("\n") ? "\n" : "") +
    "```"
  );
}

/**
 * The part of `before` that an edit producing `after` replaced. An edit can
 * often be explained more than one way (inserting "ab" into "a|b" equals
 * inserting "ba" after it); `prefer: "end"` slides it as far right as
 * possible, `"start"` as far left.
 */
export function editedRange(
  before: string,
  after: string,
  prefer: "start" | "end" = "end",
) {
  const max = Math.min(before.length, after.length);
  const prefix = (limit: number) => {
    let n = 0;
    while (n < limit && before[n] === after[n]) n++;
    return n;
  };
  const suffix = (limit: number) => {
    let n = 0;
    while (
      n < limit &&
      before[before.length - 1 - n] === after[after.length - 1 - n]
    )
      n++;
    return n;
  };
  if (prefer === "end") {
    const from = prefix(max);
    return { from, to: before.length - suffix(max - from) };
  }
  const common = suffix(max);
  return { from: prefix(max - common), to: before.length - common };
}

/**
 * Blocks of `after` that a local edit of `before` wrote, and that may be
 * approved to run because the user typed them. Conservative by design: a
 * block is approved only when its code
 * - is new to the note (moving, duplicating or deleting blocks approves nothing),
 * - was never seen unapproved (undoing a deletion or pasting a cut block
 *   doesn't approve it),
 * - doesn't contain the code of an unapproved block (typing a fence around it),
 * - came from an edit that touched no unapproved block (typing into code
 *   that synced from elsewhere doesn't approve it), and
 * - is a closed fence (an unclosed one runs to the end of the note and would
 *   swallow whatever text follows).
 * Blocks are matched by code, not by key, since keys of blocks without an id
 * shift when blocks are inserted above them.
 */
export function blocksToApprove(
  before: string,
  after: string,
  check: {
    trusted: (fence: SolidFence) => boolean;
    /** Whether `source` is, or contains, code seen without an approval. */
    seenUntrusted: (source: string) => boolean;
  },
) {
  const old = findSolidFences(before);
  const untrusted = old.filter(
    (fence) => fence.source.trim() && !check.trusted(fence),
  );
  const touchesUntrusted = ({ from, to }: { from: number; to: number }) =>
    untrusted.some((fence) =>
      to > from
        ? from < fence.to && to > fence.from
        : from > fence.from && from < fence.to,
    );
  if (
    touchesUntrusted(editedRange(before, after, "end")) &&
    touchesUntrusted(editedRange(before, after, "start"))
  )
    return [];
  const sources = new Set(old.map((fence) => fence.source));
  return findSolidFences(after).filter(
    (fence) =>
      fence.closed &&
      !!fence.source.trim() &&
      !sources.has(fence.source) &&
      !check.seenUntrusted(fence.source) &&
      !untrusted.some((item) => fence.source.includes(item.source)),
  );
}

/** The id used for trust, diagnostics and local state of one block. */
export const blockScope = (noteId: string, key: string) => `${noteId}#${key}`;

/** The block at a document position (inside its fences), if any. */
export function fenceAt(fences: readonly SolidFence[], pos: number) {
  return fences.find((fence) => pos >= fence.from && pos <= fence.to);
}
