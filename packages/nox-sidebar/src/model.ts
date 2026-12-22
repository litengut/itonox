import {
  BookOpen,
  Briefcase,
  Camera,
  Code,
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
import type { IconNode } from "@nox/ui/Icon";
import type { Note } from "@nox/core/notes";
import { queryPoints } from "@nox/query/points";
export type { BranchLook } from "@nox/query/treeDecorators";
import { resolveSpaceIcon, type SpaceIcon } from "./themes";
import { readPreference, writePreference } from "@nox/core/preferences";
import { prop } from "@nox/core/properties";
import type { QueryTree } from "@nox/query/customQueries";
export type { IndexedNote, QueryTree, QueryTreeNode, QueryView } from "@nox/query/customQueries";

/** Key of the branch for the folder `segments` of the Path property. */
export const pathBranchKey = (segments: readonly string[]) => "path:" + segments.join("/");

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

/** Resolve any space icon name (falling back to Sparkles for unknown names). */
export const spaceIconNode = (name: string): IconNode =>
  spaceIconNodes[resolveSpaceIcon(name)];

export const emptyTree: QueryTree<Note> = { children: [], items: [] };

/**
 * A folder's notes in the order they were dragged into (the `order`
 * property, lowest first), then the notes never arranged, as they came.
 */
export function manualOrder<T>(items: readonly T[], note: (item: T) => Note): T[] {
  const arranged = items.filter((item) => prop(note(item), "order") !== undefined);
  if (!arranged.length) return [...items];
  const rest = items.filter((item) => prop(note(item), "order") === undefined);
  return [...arranged.sort((a, b) => prop(note(a), "order")! - prop(note(b), "order")!), ...rest];
}

/**
 * A folder's note ids, as listed, after `noteId` is put before or after
 * `targetId` (taken out of its old place first if it was there).
 */
export function arrangedIds(
  ids: readonly string[],
  noteId: string,
  targetId: string,
  before: boolean,
): string[] {
  const next = ids.filter((id) => id !== noteId);
  const at = next.indexOf(targetId);
  if (at < 0) return [...next, noteId];
  next.splice(before ? at : at + 1, 0, noteId);
  return next;
}

const treeOpenStorageKey = "queryTreeOpen";

/** Open state key of a saved query; its branches add `:<branch key>`. */
export const queryOpenKey = (expression: string) => `query:${expression}`;

export function loadTreeOpen(): Set<string> {
  const saved = readPreference(treeOpenStorageKey);
  return new Set(
    Array.isArray(saved)
      ? saved.filter((v): v is string => typeof v === "string")
      : queryPoints.customQueries.items().map(({ folder }) => queryOpenKey(folder.expression)),
  );
}

export function saveTreeOpen(open: ReadonlySet<string>) {
  writePreference(treeOpenStorageKey, [...open]);
}

