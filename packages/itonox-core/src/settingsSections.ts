import {
  Blocks,
  Folder,
  GitBranch,
  MessageSquare,
  PanelLeft,
  SlidersHorizontal,
  Sun,
} from "lucide";
import type { IconNode } from "@itonox/ui/Icon";
import { extensionSettingsSections } from "./extensions";

/** A built-in section id, or the id of a section an extension registered. */
export type SettingsSection = string;

export type SettingsSectionInfo = {
  id: SettingsSection;
  label: string;
  /** Short line under the label in the Library's settings list. */
  hint: string;
  /** Longer line under the title at the top of the settings page. */
  description: string;
  icon: IconNode;
};

/** The app's own settings sections. */
export const builtinSettingsSections: readonly SettingsSectionInfo[] = [
  {
    id: "appearance",
    label: "Appearance",
    hint: "Light or dark",
    description: "Choose how the workspace looks.",
    icon: Sun,
  },
  {
    id: "sidebar",
    label: "Sidebar",
    hint: "Rail & compact mode",
    description: "Decide how the sidebar behaves when it is collapsed.",
    icon: PanelLeft,
  },
  {
    id: "claude",
    label: "Claude & AI",
    hint: "Indexing & tagging",
    description: "Let Claude describe and tag your notes in the background.",
    icon: MessageSquare,
  },
  {
    id: "git",
    label: "Git sync",
    hint: "Remote backup",
    description: "Back up note files and conversations to a Git remote.",
    icon: GitBranch,
  },
  {
    id: "storage",
    label: "Notes folder",
    hint: "Where notes are saved",
    description: "Where your notes live on disk, and the app's logs.",
    icon: Folder,
  },
  {
    // Kept as "tags" so saved sessions and the command palette still land here.
    id: "tags",
    label: "Properties",
    hint: "Tags, fields & options",
    description:
      "Manage tags, property types, options, colors and visibility on note cards.",
    icon: SlidersHorizontal,
  },
  {
    id: "extensions",
    label: "Extensions",
    hint: "Built-in features",
    description: "Turn built-in extensions on or off.",
    icon: Blocks,
  },
];

/**
 * Settings sections, in the order the Library's settings sidebar lists them:
 * the extensions' sections go before the notes folder.
 */
export function settingsSections(): readonly SettingsSectionInfo[] {
  const extra = extensionSettingsSections().map(
    ({ id, label, hint, description, icon }): SettingsSectionInfo => ({
      id,
      label,
      hint,
      description,
      icon,
    }),
  );
  const storage = builtinSettingsSections.findIndex((s) => s.id === "storage");
  const at = storage < 0 ? builtinSettingsSections.length : storage;
  return [
    ...builtinSettingsSections.slice(0, at),
    ...extra,
    ...builtinSettingsSections.slice(at),
  ];
}

export const defaultSettingsSection: SettingsSection = "appearance";

export function settingsSectionInfo(id: SettingsSection): SettingsSectionInfo {
  const sections = settingsSections();
  return sections.find((s) => s.id === id) ?? sections[0]!;
}
