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
import { z } from "zod";
import type { PropertyOption } from "@itonox/core/properties";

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

export const tagPalette: TagColor[] = tagHues.flatMap((hue) =>
  tagShades.map((shade): TagColor => `${hue}-${shade}`),
);

/** Tailwind background class of a tag color, e.g. `bg-sky-500`. */
export function tagColorClass(color: TagColor) {
  return `bg-${color}`;
}

export function tagColorName(color: TagColor) {
  const [hue = "", shade = ""] = color.split("-");
  return `${hue.charAt(0).toUpperCase()}${hue.slice(1)} ${shade}`;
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
/** The palette icon with this name, or undefined (a property's icon is free text). */
export function findTagIcon(value: string | undefined): TagIcon | undefined {
  return iconPalette.find((icon) => icon === value);
}
export function loadTagIcon(value: unknown): TagIcon {
  return iconPalette.find((icon) => icon === value) ?? "Tag";
}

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
  for (const character of tag.toLowerCase()) {
    hash = (Math.imul(hash, 31) + (character.codePointAt(0) ?? 0)) >>> 0;
  }
  return `${accentHues[hash % accentHues.length] ?? "sky"}-500`;
}

/** Text color that stays readable on a tag color's background. */
export function tagForeground(color: TagColor) {
  const [hue = "", value = ""] = color.split("-");
  const shade = Number(value);
  if (shade < 500) return "text-black";
  if (shade > 500) return "text-white";
  return neutralHues.has(hue) ? "text-white" : "text-black";
}

/** CSS color value of a tag color, for inline styles. */
export function tagColorValue(color: TagColor) {
  return `var(--color-${color})`;
}

/** What an option's `look` holds for select and multi-select properties. */
export const lookSchema = z.object({
  color: z.custom<TagColor>((value) => loadTagColor(value) === value).optional(),
  icon: z.custom<TagIcon>((value) => iconPalette.some((icon) => icon === value)).optional(),
});
export type OptionLook = z.infer<typeof lookSchema>;

/** The valid part of an option's look; anything else reads as no look. */
export function readLook(option: Pick<PropertyOption, "look">): OptionLook {
  const parsed = lookSchema.safeParse(option.look);
  return parsed.success ? parsed.data : {};
}

/** A `look` value to store: only set fields, undefined when nothing is set. */
export function lookValue(look: OptionLook): OptionLook | undefined {
  const next: OptionLook = {
    ...(look.color && { color: look.color }),
    ...(look.icon && { icon: look.icon }),
  };
  return next.color || next.icon ? next : undefined;
}

/** An option as shown: its look with the deterministic default color and icon filled in. */
export function shownLook(option: Pick<PropertyOption, "name" | "look">): {
  color: TagColor;
  icon: TagIcon;
} {
  const look = readLook(option);
  return {
    color: look.color ?? defaultTagColor(option.name),
    icon: look.icon ?? "Tag",
  };
}
