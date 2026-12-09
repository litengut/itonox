import {
  BookOpen,
  Bookmark,
  Briefcase,
  Camera,
  Code,
  Folder,
  FlaskConical,
  Globe,
  GraduationCap,
  Heart,
  House,
  Leaf,
  Lightbulb,
  Mountain,
  Music,
  PenTool,
  Rocket,
  Sparkles,
} from "lucide";
import type { IconNode } from "../ui/Icon";
import type { OneNoteSectionTarget } from "../../onenote/types";
import { oneNoteLevels } from "../../onenote/tags";
import type { Note } from "../notes";
import { isCreatedTag, normalizeTag, parseTagQuery } from "../tagQuery";
import { isTimeTag } from "../timeTags";
import {
  buildTagTree,
  ownedTags,
  walkTagTree,
  type TagTree,
} from "../tagTree";
import type { SpaceIcon } from "../app/spaces";

export type IndexedNote = {
  item: Note;
  /** Normalized tags in the note's own order. */
  order: readonly string[];
  /** Tags that may form tree branches, in the note's order (structuralTags). */
  structure: readonly string[];
  tags: ReadonlySet<string>;
};

/** Tags the user set to always or never be folders (the Folder tag option). */
export type FolderOverrides = {
  always: ReadonlySet<string>;
  never: ReadonlySet<string>;
};
export const noOverrides: FolderOverrides = {
  always: new Set(),
  never: new Set(),
};

/** Lucide icons a space can use, by the names in `spaceIcons`. */
export const spaceIconNodes: Record<SpaceIcon, IconNode> = {
  Sparkles,
  Briefcase,
  BookOpen,
  GraduationCap,
  FlaskConical,
  Code,
  PenTool,
  Lightbulb,
  Heart,
  Home: House,
  Globe,
  Music,
  Camera,
  Leaf,
  Mountain,
  Rocket,
};

/**
 * Tags the AI indexer suggested are topics, not structure: a tag the AI put
 * on most of the notes that carry it doesn't form tree branches. A tag that is
 * mostly applied by hand or by sync still counts on every note, even where
 * the AI suggested it too.
 */
export function structuralTags(notes: readonly Note[]) {
  const lower = (tags?: readonly string[]) =>
    new Set((tags ?? []).map(normalizeTag));
  const byHand = new Map<string, number>();
  const byAI = new Map<string, number>();
  const suggested = notes.map((note) => lower(note.ai?.tags));
  notes.forEach((note, index) => {
    for (const tag of lower(note.tags)) {
      const count = suggested[index]!.has(tag) ? byAI : byHand;
      count.set(tag, (count.get(tag) ?? 0) + 1);
    }
  });
  return (index: number, tags: readonly string[]) =>
    tags.filter(
      (tag) =>
        !suggested[index]!.has(tag) ||
        (byHand.get(tag) ?? 0) >= (byAI.get(tag) ?? 0),
    );
}

export const emptyTree: TagTree<Note> = { children: [], items: [] };

/**
 * Run a tag query and arrange its results as a tree of its own tags. Tags set
 * to "always" or "never" be folders override what the tree would infer.
 */
export function queryTree(
  indexed: readonly IndexedNote[],
  expression: string,
  folders: FolderOverrides = noOverrides,
) {
  const { match, terms } = parseTagQuery(expression);
  if (!match) return { results: [] as IndexedNote[], tree: emptyTree };
  const matched = indexed.map(({ tags }) => match(tags));
  const facets = ownedTags(indexed, (index) => matched[index]!, terms);
  // Automatic tags (creation date, modified:…, opened:…) filter notes but
  // never become folders in the tree.
  for (const tag of facets)
    if (isCreatedTag(tag) || isTimeTag(tag)) facets.delete(tag);
  for (const tag of folders.never) facets.delete(tag);
  for (const tag of folders.always) if (!terms.has(tag)) facets.add(tag);
  const results = indexed.filter((_, index) => matched[index]);
  const tree = buildTagTree(
    results.map(({ item, order, structure }) => ({
      item,
      tags: folders.always.size
        ? order.filter(
            (tag) => structure.includes(tag) || folders.always.has(tag),
          )
        : structure,
    })),
    facets,
  );
  return { results, tree };
}

/** How a tag tree branch looks and what can be dropped on it. */
export type BranchLook = {
  label: string;
  icon: IconNode;
  /** Dropping a note here uploads it to this OneNote section. */
  section?: OneNoteSectionTarget;
};

const oneNoteIcons = {
  notebook: BookOpen,
  group: Folder,
  section: Bookmark,
} satisfies Record<string, IconNode>;

/**
 * The OneNote query's special code: name, icon and upload target of a branch
 * come from the synced pages in it. The tree itself is plain tags.
 */
export function oneNoteLooks(tree: TagTree<Note>) {
  const looks = new Map<string, BranchLook>();
  walkTagTree(tree.children, (node) => {
    for (const item of node.all) {
      if (!item.oneNote) continue;
      const level = oneNoteLevels(item.oneNote).get(node.tag);
      if (!level) continue;
      const link = item.oneNote;
      looks.set(node.key, {
        label: level.name,
        icon: oneNoteIcons[level.kind],
        section:
          level.kind === "section"
            ? {
                siteUrl: link.siteUrl,
                notebookId: link.notebookId,
                notebookName: link.notebookName,
                sectionPath: link.sectionPath,
                sectionName: link.sectionName,
                groupPath: link.groupPath,
              }
            : undefined,
      });
      return;
    }
  });
  return looks;
}

export const treeOpenStorageKey = "itonox-query-tree-open";
/** Open state key of the OneNote heading itself. */
export const oneNoteRootKey = "onenote";

export function loadTreeOpen(): Set<string> {
  try {
    const raw = window.localStorage.getItem(treeOpenStorageKey);
    if (!raw) return new Set([oneNoteRootKey]);
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? new Set(parsed.filter((v): v is string => typeof v === "string"))
      : new Set([oneNoteRootKey]);
  } catch {
    return new Set([oneNoteRootKey]);
  }
}

export function saveTreeOpen(open: ReadonlySet<string>) {
  try {
    window.localStorage.setItem(treeOpenStorageKey, JSON.stringify([...open]));
  } catch {}
}

/** Whether a note's tags include `tag`, ignoring case. */
export function hasTag(note: Note | undefined, tag: string) {
  return !!note?.tags?.some((item) => item.toLowerCase() === tag.toLowerCase());
}
