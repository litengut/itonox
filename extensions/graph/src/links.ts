import { noteTitle, type Note } from "@itonox/core/notes";

/** A `[[Title]]` or `[[Title|alias]]` link inside a note's Markdown text. */
export type WikiLink = {
  title: string;
  alias?: string;
  /** Offsets of the whole `[[…]]` in the text. */
  from: number;
  to: number;
};

// Same grammar as the Markdown editor (workspace/markdown/syntax.ts).
const wikiPattern = /\[\[([^\[\]\n|]+)(?:\|([^\[\]\n]+))?\]\]/g;
const fenceOpen = /^ {0,3}(`{3,}|~{3,})/;

/**
 * Blanks out code (fenced blocks and inline code spans) with spaces, keeping
 * every offset, so links written inside code are not counted — the editor
 * doesn't treat them as links either.
 */
export function maskCode(text: string): string {
  const out: string[] = [];
  let fence: string | undefined;
  for (const line of text.split("\n")) {
    if (fence) {
      const close = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}\\s*$`);
      if (close.test(line)) fence = undefined;
      out.push(" ".repeat(line.length));
      continue;
    }
    const open = fenceOpen.exec(line);
    if (open) {
      fence = open[1];
      out.push(" ".repeat(line.length));
      continue;
    }
    out.push(line);
  }
  // Inline code: a run of N backticks up to the next run of exactly N.
  return out
    .join("\n")
    .replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (match) =>
      " ".repeat(match.length),
    );
}

/** Every wiki link in `text`, in order, ignoring code. */
export function extractWikiLinks(text: string): WikiLink[] {
  if (!text.includes("[[")) return [];
  const masked = maskCode(text);
  const links: WikiLink[] = [];
  for (const match of masked.matchAll(wikiPattern)) {
    const title = match[1]!.trim();
    if (!title) continue;
    links.push({
      title,
      alias: match[2]?.trim() || undefined,
      from: match.index!,
      to: match.index! + match[0].length,
    });
  }
  return links;
}

/** The lookup key for a title: links resolve case-insensitively, trimmed. */
export const titleKey = (title: string) => title.trim().toLowerCase();

/** The Markdown text of a note, or undefined when it has none. */
export function noteText(note: Note): string | undefined {
  const text = (note as Note & { text?: unknown }).text;
  return note.properties.kind === "markdown" && typeof text === "string"
    ? text
    : undefined;
}

export type LinkIndex = {
  /** Lower-cased title → the note a link with that title opens. */
  byTitle: Map<string, string>;
  /** Note id → the ids of the notes it links to (not itself). */
  outgoing: Map<string, Set<string>>;
  /** Note id → the ids of the notes that link to it (not itself). */
  incoming: Map<string, Set<string>>;
  /** Note id → titles it links to that match no note. */
  unresolved: Map<string, Set<string>>;
  /** Note id → its parsed links. */
  links: Map<string, WikiLink[]>;
};

// Parsing is the costly part: reuse a note's links while its text is the same.
const parsed = new Map<string, { text: string; links: WikiLink[] }>();
let lastNotes: readonly Note[] | undefined;
let lastIndex: LinkIndex | undefined;

function linksOf(note: Note): WikiLink[] {
  const text = noteText(note);
  if (text === undefined) return [];
  const cached = parsed.get(note.id);
  if (cached?.text === text) return cached.links;
  const links = extractWikiLinks(text);
  parsed.set(note.id, { text, links });
  return links;
}

const add = (map: Map<string, Set<string>>, key: string, value: string) => {
  let set = map.get(key);
  if (!set) map.set(key, (set = new Set()));
  set.add(value);
};

/**
 * Who links to whom. A title opens the first note with that title, the same
 * rule the editor follows on ⌘-click. Memoized on the `notes` array.
 */
export function buildLinkIndex(notes: readonly Note[]): LinkIndex {
  if (notes === lastNotes && lastIndex) return lastIndex;
  const byTitle = new Map<string, string>();
  for (const note of notes) {
    const key = titleKey(noteTitle(note));
    if (key && !byTitle.has(key)) byTitle.set(key, note.id);
  }
  const index: LinkIndex = {
    byTitle,
    outgoing: new Map(),
    incoming: new Map(),
    unresolved: new Map(),
    links: new Map(),
  };
  const live = new Set<string>();
  for (const note of notes) {
    live.add(note.id);
    const links = linksOf(note);
    if (!links.length) continue;
    index.links.set(note.id, links);
    for (const link of links) {
      const target = byTitle.get(titleKey(link.title));
      if (!target) add(index.unresolved, note.id, link.title);
      else if (target !== note.id) {
        add(index.outgoing, note.id, target);
        add(index.incoming, target, note.id);
      }
    }
  }
  for (const id of parsed.keys()) if (!live.has(id)) parsed.delete(id);
  lastNotes = notes;
  lastIndex = index;
  return index;
}

/** One line of a note that links to another: the text around the link and the link's label. */
export type Mention = {
  /** 1-based line number in the source note. */
  line: number;
  before: string;
  label: string;
  after: string;
};

export type Backlink = { source: Note; mentions: Mention[] };

const contextChars = 80;

function mentionAt(text: string, link: WikiLink): Mention {
  const lineStart = text.lastIndexOf("\n", link.from - 1) + 1;
  const lineEnd = text.indexOf("\n", link.to);
  let before = text.slice(lineStart, link.from).trimStart();
  let after = text.slice(link.to, lineEnd < 0 ? text.length : lineEnd).trimEnd();
  if (before.length > contextChars) before = "…" + before.slice(-contextChars);
  if (after.length > contextChars) after = after.slice(0, contextChars) + "…";
  return {
    line: text.slice(0, lineStart).split("\n").length,
    before,
    label: link.alias ?? link.title,
    after,
  };
}

/** The notes that link to `id`, each with the lines that mention it, most recently changed first. */
export function backlinksOf(notes: readonly Note[], id: string): Backlink[] {
  const index = buildLinkIndex(notes);
  const sources = index.incoming.get(id);
  if (!sources?.size) return [];
  const result: Backlink[] = [];
  for (const note of notes) {
    if (!sources.has(note.id)) continue;
    const text = noteText(note) ?? "";
    const mentions: Mention[] = [];
    for (const link of index.links.get(note.id) ?? []) {
      if (index.byTitle.get(titleKey(link.title)) !== id) continue;
      const mention = mentionAt(text, link);
      // Several links on one line show as that line once.
      if (mentions.at(-1)?.line !== mention.line) mentions.push(mention);
    }
    result.push({ source: note, mentions });
  }
  const modified = (note: Note) => Number(note.properties.modified ?? 0);
  return result.sort((a, b) => modified(b.source) - modified(a.source));
}
