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
import { normalizeTag } from "@itonox/properties/tagQuery";
import { readTags } from "@itonox/properties/model";
import type { PropertyOption } from "./types";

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

/** A tag as listed in the UI: its saved option, with the default look filled in. */
export type SidebarTag = PropertyOption & { color: TagColor; icon: TagIcon };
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

/** The look of a tag: its option's color and icon, else the deterministic default. */
export function tagLook(tag: string, options: readonly PropertyOption[]): SidebarTag {
  const key = normalizeTag(tag);
  const option = options.find((item) => normalizeTag(item.name) === key);
  return {
    id: option?.id ?? tag,
    name: option?.name ?? tag,
    color: option?.color ?? defaultTagColor(tag),
    icon: option?.icon ?? "Tag",
  };
}

/** Every tag of the library: the tags property's options plus the tags notes use. */
export function sidebarTags(notes: Note[], options: readonly PropertyOption[]): SidebarTag[] {
  const tags = new Map<string, SidebarTag>();
  for (const option of options) tags.set(normalizeTag(option.name), tagLook(option.name, options));
  for (const note of notes) {
    for (const tag of readTags(note)) {
      const key = normalizeTag(tag);
      if (!tags.has(key)) tags.set(key, tagLook(tag, options));
    }
  }
  return [...tags.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Tags whose badges are hidden on note cards in the All notes view. */
export const hiddenOverviewTagsKey = "itonox-hidden-overview-tags";
export function parseHiddenOverviewTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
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
    if (raw === null) return [];
    return parseHiddenOverviewTags(JSON.parse(raw));
  } catch {
    return [];
  }
}


/** A change to a tag's color and/or icon. */
export type TagAppearance = Partial<Pick<SidebarTag, "color" | "icon">>;
