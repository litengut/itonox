/**
 * Recursive tag queries: turn the flat result list of a tag query into a tree
 * that is inferred from the flat tags alone.
 *
 * Tags carry no hierarchy, so the tree is reconstructed from how tags overlap
 * on the notes the query returns:
 *
 * - Only the query's *own* tags become branches: tags that never appear on a
 *   note outside the results. Tags that cut across the whole collection (dates,
 *   general topics) stay out of the tree.
 * - At each level the branches are chosen so that they don't share notes. In a
 *   real hierarchy any two tags are either nested or disjoint; a tag that only
 *   partially overlaps others (e.g. a "willkommen" section that exists in every
 *   notebook) is cross-cutting and is pushed down a level, where it is nested
 *   inside one branch.
 * - Bigger tags come first, so a tag that contains another becomes its parent.
 *   Tags with identical note sets are ordered by where they sit in each note's
 *   tag list (earlier = more general), then by name.
 * - Notes no branch covers are listed at that level.
 *
 * Each branch is itself the query `parent & tag`, so the tree is the query
 * applied recursively.
 */

export type TagTreeEntry<T> = {
  item: T;
  /** Normalized tags in the note's own order (earlier = more general). */
  tags: readonly string[];
};

export type TagTreeNode<T> = {
  /** Stable id: the tags on the path from the root, joined with "/". */
  key: string;
  /** The branch's plain tag; empty for a property group's branch. */
  tag: string;
  /** The tags from the root down to and including this node. */
  path: readonly string[];
  children: TagTreeNode<T>[];
  /** Notes at this level that no child branch covers. */
  items: T[];
  /** Every note in this branch, including its children. */
  all: T[];
};

export type TagTree<T> = {
  children: TagTreeNode<T>[];
  items: T[];
};

type Candidate = {
  tag: string;
  members: Set<number>;
  position: number;
};

/**
 * Tags that can become branches: most of the notes that carry them are query
 * results, and the query doesn't name them itself. A tag that is mostly used
 * elsewhere (dates, general topics) stays out of the tree; a few stray uses
 * outside, e.g. from AI tagging, are tolerated.
 */
export function ownedTags(
  all: readonly { tags: Iterable<string> }[],
  isResult: (index: number) => boolean,
  exclude: ReadonlySet<string> = new Set(),
  share = OWNED_SHARE,
): Set<string> {
  const inside = new Map<string, number>();
  const outside = new Map<string, number>();
  all.forEach((entry, index) => {
    const target = isResult(index) ? inside : outside;
    for (const tag of new Set(entry.tags)) {
      target.set(tag, (target.get(tag) ?? 0) + 1);
    }
  });
  const owned = new Set<string>();
  for (const [tag, count] of inside) {
    if (exclude.has(tag)) continue;
    if (count >= share * (count + (outside.get(tag) ?? 0))) owned.add(tag);
  }
  return owned;
}

/** Share of a tag's notes that must be query results for it to branch. */
export const OWNED_SHARE = 0.5;

export function buildTagTree<T>(
  entries: readonly TagTreeEntry<T>[],
  facets: ReadonlySet<string>,
): TagTree<T> {
  const level = buildLevel(
    entries.map((_, index) => index),
    entries,
    facets,
    [],
  );
  return level;
}

function buildLevel<T>(
  members: readonly number[],
  entries: readonly TagTreeEntry<T>[],
  facets: ReadonlySet<string>,
  path: readonly string[],
): TagTree<T> {
  const used = new Set(path);
  const chosen: Candidate[] = [];
  const covered = new Set<number>();
  let remaining = members;

  // Choose disjoint branches; repeat on what is left so a cross-cutting tag
  // can still group notes that no other branch claimed.
  while (remaining.length) {
    const picked = pickBranches(remaining, entries, facets, used);
    if (!picked.length) break;
    for (const candidate of picked) {
      chosen.push(candidate);
      used.add(candidate.tag);
      for (const index of candidate.members) covered.add(index);
    }
    remaining = remaining.filter((index) => !covered.has(index));
  }

  const children = chosen
    .map((candidate) => {
      const childPath = [...path, candidate.tag];
      const childMembers = members.filter((index) =>
        candidate.members.has(index),
      );
      const sub = buildLevel(childMembers, entries, facets, childPath);
      return {
        key: childPath.join("/"),
        tag: candidate.tag,
        path: childPath,
        children: sub.children,
        items: sub.items,
        all: childMembers.map((index) => entries[index]!.item),
      };
    })
    .sort((a, b) =>
      a.tag.localeCompare(b.tag, undefined, { sensitivity: "base" }),
    );

  return {
    children,
    items: members
      .filter((index) => !covered.has(index))
      .map((index) => entries[index]!.item),
  };
}

/**
 * Choose this level's branches: the set of tags that don't share notes and
 * together cover the most notes, where every branch costs BRANCH_COST notes.
 * Notes a stray collision leaves out are picked up in the next round.
 *
 * A real level of a hierarchy splits the notes cleanly (every page is in
 * exactly one notebook). A cross-cutting tag such as a "willkommen" section
 * that exists in every notebook would block all of those notebooks, so a cover
 * built around it reaches fewer notes or needs more branches and loses.
 */
/** How many notes a branch must cover to be worth adding a level entry. */
const BRANCH_COST = 0.5;

function pickBranches<T>(
  members: readonly number[],
  entries: readonly TagTreeEntry<T>[],
  facets: ReadonlySet<string>,
  used: ReadonlySet<string>,
): Candidate[] {
  const candidates = new Map<string, Candidate>();
  const overlaps = new Map<Candidate, Set<Candidate>>();
  for (const index of members) {
    const local: Candidate[] = [];
    entries[index]!.tags.forEach((tag, position) => {
      if (!facets.has(tag) || used.has(tag)) return;
      let candidate = candidates.get(tag);
      if (!candidate) {
        candidate = { tag, members: new Set(), position: 0 };
        candidates.set(tag, candidate);
        overlaps.set(candidate, new Set());
      }
      if (candidate.members.has(index)) return;
      candidate.members.add(index);
      candidate.position += position;
      local.push(candidate);
    });
    for (const a of local) {
      for (const b of local) if (a !== b) overlaps.get(a)!.add(b);
    }
  }

  // Bigger first, so a tag that contains another becomes its parent. Tags
  // with the same notes go by where they sit in each note's tag list.
  const ordered = [...candidates.values()].sort(
    (a, b) =>
      b.members.size - a.members.size ||
      a.position / a.members.size - b.position / b.members.size ||
      a.tag.localeCompare(b.tag),
  );

  let best: { picked: Candidate[]; score: number } | null = null;
  const seen = new Set<string>();
  for (const seed of ordered) {
    const picked = [seed];
    const blocked = new Set(overlaps.get(seed));
    let covered = seed.members.size;
    for (const candidate of ordered) {
      if (candidate === seed || blocked.has(candidate)) continue;
      picked.push(candidate);
      covered += candidate.members.size;
      for (const other of overlaps.get(candidate)!) blocked.add(other);
    }
    const id = picked
      .map(({ tag }) => tag)
      .sort()
      .join("\u0000");
    if (seen.has(id)) continue;
    seen.add(id);
    const score = covered - BRANCH_COST * picked.length;
    if (
      !best ||
      score > best.score ||
      (score === best.score && picked.length < best.picked.length)
    ) {
      best = { picked, score };
    }
  }
  return best?.picked ?? [];
}

export function walkTagTree<T>(
  nodes: readonly TagTreeNode<T>[],
  visit: (node: TagTreeNode<T>) => void,
) {
  for (const node of nodes) {
    visit(node);
    walkTagTree(node.children, visit);
  }
}
