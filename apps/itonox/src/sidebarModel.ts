import {
  BookOpen,
  Briefcase,
  CalendarDays,
  CodeXml,
  Flag,
  Folder,
  Heart,
  Lightbulb,
  Search,
  Star,
  Tag,
} from "lucide-react";
import type { OneNoteSectionTarget } from "../onenote/types";
import type { Note } from "./notes";
import { creationDateTag, normalizeTag, noteTags } from "./tagQuery";

/** Every Tailwind CSS color, in the order of https://tailwindcss.com/docs/colors. */
export const tagHues = [
  "red",
  "orange",
  "amber",
  "yellow",
  "lime",
  "green",
  "emerald",
  "teal",
  "cyan",
  "sky",
  "blue",
  "indigo",
  "violet",
  "purple",
  "fuchsia",
  "pink",
  "rose",
  "slate",
  "gray",
  "zinc",
  "neutral",
  "stone",
  "mauve",
  "olive",
  "mist",
  "taupe",
] as const;
/** Every shade of each Tailwind color. theme.css safelists `bg-{hue}-{shade}`. */
export const tagShades = [
  50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950,
] as const;
export type TagHue = (typeof tagHues)[number];
export type TagShade = (typeof tagShades)[number];
export type TagColor = `${TagHue}-${TagShade}`;

/** Tailwind background class of a tag color, e.g. `bg-sky-500`. */
export function tagColorClass(color: TagColor) {
  return `bg-${color}`;
}

export function tagColorName(color: TagColor) {
  const [hue, shade] = color.split("-");
  return `${hue[0].toUpperCase()}${hue.slice(1)} ${shade}`;
}
export const tagIcons = {
  Tag,
  Folder,
  Book: BookOpen,
  Work: Briefcase,
  Calendar: CalendarDays,
  Code: CodeXml,
  Flag,
  Heart,
  Idea: Lightbulb,
  Search,
  Star,
};
export type TagIcon = keyof typeof tagIcons;
export const iconPalette = Object.keys(tagIcons) as TagIcon[];
export function loadTagIcon(value: unknown): TagIcon {
  return iconPalette.find((icon) => icon === value) ?? "Tag";
}

export type Category = {
  tag: string;
  color: TagColor;
  icon: TagIcon;
  automatic?: boolean;
};
export const tagPalette: TagColor[] = tagHues.flatMap((hue) =>
  tagShades.map((shade): TagColor => `${hue}-${shade}`),
);
const neutralHues = new Set<string>([
  "slate",
  "gray",
  "zinc",
  "neutral",
  "stone",
  "mauve",
  "olive",
  "mist",
  "taupe",
]);
const accentHues = tagHues.filter((hue) => !neutralHues.has(hue));

/**
 * Read a saved color. Older versions stored a bare hue name ("Sky"), which
 * maps to its 500 shade.
 */
export function loadTagColor(value: unknown): TagColor | undefined {
  if (typeof value !== "string") return undefined;
  const color = value.toLowerCase();
  const legacy = `${color}-500`;
  return (
    tagPalette.find((item) => item === color) ??
    tagPalette.find((item) => item === legacy)
  );
}

/** A stable accent color for a tag that has not been given one yet. */
export function defaultTagColor(tag: string): TagColor {
  let hash = 0;
  for (const character of normalizeTag(tag)) {
    hash = (Math.imul(hash, 31) + character.codePointAt(0)!) >>> 0;
  }
  return `${accentHues[hash % accentHues.length]}-500`;
}

/** Text color that stays readable on a tag color's background. */
export function tagForeground(color: TagColor) {
  const [hue, value] = color.split("-");
  const shade = Number(value);
  if (shade < 500) return "text-black";
  if (shade > 500) return "text-white";
  return neutralHues.has(hue) ? "text-white" : "text-black";
}

/** CSS color value of a tag color, for inline styles. */
export function tagColorValue(color: TagColor) {
  return `var(--color-${color})`;
}

export function sidebarTags(notes: Note[], saved: Category[]): Category[] {
  const tags = new Map<string, Category>();
  const dates = new Set(notes.map(creationDateTag));
  const appearance = new Map(
    saved.map((item) => [normalizeTag(item.tag), item]),
  );
  for (const [key, item] of appearance) {
    if (key !== "/dates" && key === item.tag.toLowerCase() && !dates.has(key)) {
      tags.set(key, item);
    }
  }
  for (const note of notes) {
    for (const tag of noteTags(note)) {
      const key = normalizeTag(tag);
      if (tags.has(key)) continue;
      const automatic = dates.has(key);
      tags.set(key, {
        color: automatic ? "slate-500" : defaultTagColor(tag),
        icon: automatic ? "Calendar" : "Tag",
        ...appearance.get(key),
        tag: automatic ? key : tag,
        automatic,
      });
    }
  }
  return [...tags.values()].sort((a, b) => {
    if (!!a.automatic !== !!b.automatic)
      return Number(!!a.automatic) - Number(!!b.automatic);
    return a.automatic
      ? b.tag.localeCompare(a.tag)
      : a.tag.localeCompare(b.tag);
  });
}

export type OneNoteTreeNode = {
  key: string;
  name: string;
  kind: "notebook" | "group" | "section";
  children: OneNoteTreeNode[];
  notes: Note[];
  section?: OneNoteSectionTarget;
};

export function buildOneNoteTree(notes: readonly Note[]): OneNoteTreeNode[] {
  const roots = new Map<string, OneNoteTreeNode>();
  const slugKey = (value: string) =>
    value
      .trim()
      .toLowerCase()
      .replace(/[\s/]+/g, "-")
      .replace(/-+/g, "-");

  function getOrCreate(
    map: Map<string, OneNoteTreeNode>,
    parentChildren: OneNoteTreeNode[],
    key: string,
    name: string,
    kind: OneNoteTreeNode["kind"],
    preferName: boolean,
  ): OneNoteTreeNode {
    let node = map.get(key);
    if (!node) {
      node = { key, name, kind, children: [], notes: [] };
      map.set(key, node);
      parentChildren.push(node);
    } else if (preferName) {
      node.name = name;
    }
    return node;
  }

  const rootList: OneNoteTreeNode[] = [];
  const childMaps = new WeakMap<
    OneNoteTreeNode,
    Map<string, OneNoteTreeNode>
  >();
  const mapFor = (node: OneNoteTreeNode) => {
    let m = childMaps.get(node);
    if (!m) {
      m = new Map();
      childMaps.set(node, m);
    }
    return m;
  };

  for (const item of notes) {
    let notebookName: string | undefined;
    let groupPath: string[] = [];
    let sectionName: string | undefined;
    const fromMeta = !!item.oneNote;

    if (item.oneNote) {
      notebookName = item.oneNote.notebookName || "OneNote";
      groupPath = item.oneNote.groupPath ?? [];
      sectionName = item.oneNote.sectionName || "Section";
    } else {
      const tag = item.tags?.find((t) =>
        t.toLowerCase().startsWith("onenote/"),
      );
      if (!tag) continue;
      const parts = tag.split("/").slice(1).filter(Boolean);
      if (!parts.length) continue;
      notebookName = parts[0]!;
      sectionName = parts.length > 1 ? parts[parts.length - 1]! : "General";
      groupPath = parts.slice(1, -1);
    }

    let current = getOrCreate(
      roots,
      rootList,
      `nb:${slugKey(notebookName)}`,
      notebookName,
      "notebook",
      fromMeta,
    );
    for (const group of groupPath) {
      current = getOrCreate(
        mapFor(current),
        current.children,
        `${current.key}/g:${slugKey(group)}`,
        group,
        "group",
        fromMeta,
      );
    }
    const section = getOrCreate(
      mapFor(current),
      current.children,
      `${current.key}/s:${slugKey(sectionName)}`,
      sectionName,
      "section",
      fromMeta,
    );
    if (item.oneNote && !section.section) {
      section.section = {
        siteUrl: item.oneNote.siteUrl,
        notebookId: item.oneNote.notebookId,
        notebookName: item.oneNote.notebookName,
        sectionPath: item.oneNote.sectionPath,
        sectionName: item.oneNote.sectionName,
        groupPath: item.oneNote.groupPath,
      };
    }
    section.notes.push(item);
  }

  const sortNodes = (list: OneNoteTreeNode[]) => {
    list.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
    );
    for (const node of list) {
      sortNodes(node.children);
    }
  };
  sortNodes(rootList);
  return rootList;
}

/** Tags whose badges are hidden on note cards in the All notes view. */
export const hiddenOverviewTagsKey = "itonox-hidden-overview-tags";
export const defaultHiddenOverviewTags = ["onenote"];

export function loadHiddenOverviewTags(): string[] {
  try {
    const raw = localStorage.getItem(hiddenOverviewTagsKey);
    if (raw === null) return [...defaultHiddenOverviewTags];
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [...defaultHiddenOverviewTags];
    return [
      ...new Set(
        value
          .filter((tag): tag is string => typeof tag === "string")
          .map((tag) => normalizeTag(tag.trim()))
          .filter(Boolean),
      ),
    ];
  } catch {
    return [...defaultHiddenOverviewTags];
  }
}

export function saveHiddenOverviewTags(tags: readonly string[]) {
  try {
    localStorage.setItem(hiddenOverviewTagsKey, JSON.stringify(tags));
  } catch {}
}
