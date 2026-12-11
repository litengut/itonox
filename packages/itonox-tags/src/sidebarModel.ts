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
} from "lucide";
import type { Note } from "@itonox/notes";
import { normalizeTag } from "@itonox/tags/tagQuery";
import { creationDateTag, noteTags } from "./noteTags";
import { isTimeTag } from "./timeTags";
import { managedTagGroups } from "./tagGroups";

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
  /**
   * Whether the tag can group notes into a folder in tree queries. Unset means
   * automatic: the tree decides from how the tag overlaps with others.
   */
  folder?: boolean;
  /**
   * Tags this one nests under in tree queries, most likely first. A note
   * with the tag sits under whichever of them it also carries.
   */
  parents?: string[];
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
    if (
      key !== "/dates" &&
      key === item.tag.toLowerCase() &&
      !dates.has(key) &&
      !isTimeTag(key)
    ) {
      tags.set(key, item);
    }
  }
  for (const note of notes) {
    for (const tag of noteTags(note)) {
      const key = normalizeTag(tag);
      if (tags.has(key)) continue;
      const automatic = dates.has(key) || isTimeTag(key);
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

/** Tags whose badges are hidden on note cards in the All notes view. */
export const hiddenOverviewTagsKey = "itonox-hidden-overview-tags";
/** The managed tag groups' tags hidden on cards until the user changes the setting. */
export function defaultHiddenOverviewTags() {
  return managedTagGroups().flatMap((group) => group.hiddenOnCards ?? []);
}

export function parseHiddenOverviewTags(value: unknown): string[] {
  if (!Array.isArray(value)) return defaultHiddenOverviewTags();
  return [
    ...new Set(
      value
        .filter((tag): tag is string => typeof tag === "string")
        .map((tag) => normalizeTag(tag.trim()))
        .filter(Boolean),
    ),
  ];
}

export function loadHiddenOverviewTags(): string[] {
  try {
    const raw = localStorage.getItem(hiddenOverviewTagsKey);
    if (raw === null) return defaultHiddenOverviewTags();
    return parseHiddenOverviewTags(JSON.parse(raw));
  } catch {
    return defaultHiddenOverviewTags();
  }
}

export function saveHiddenOverviewTags(tags: readonly string[]) {
  try {
    localStorage.setItem(hiddenOverviewTagsKey, JSON.stringify(tags));
  } catch {}
}
