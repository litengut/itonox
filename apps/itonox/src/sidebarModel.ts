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
import type { Note } from "./notes";
import { creationDateTag, normalizeTag, noteTags } from "./tagQuery";

export const tagColors = {
  Sky: "bg-sky-500",
  Emerald: "bg-emerald-500",
  Violet: "bg-violet-500",
  Amber: "bg-amber-500",
  Rose: "bg-rose-500",
  Teal: "bg-teal-500",
  Orange: "bg-orange-500",
  Blue: "bg-blue-500",
  Fuchsia: "bg-fuchsia-500",
  Lime: "bg-lime-500",
  Red: "bg-red-500",
  Slate: "bg-slate-500",
};

export type TagColor = keyof typeof tagColors;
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
export const tagPalette = Object.keys(tagColors) as TagColor[];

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
        color: "Slate",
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
