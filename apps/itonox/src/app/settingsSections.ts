import {
  Cloud,
  Folder,
  GitBranch,
  MessageSquare,
  PanelLeft,
  SlidersHorizontal,
  Sun,
} from "lucide";
import type { IconNode } from "../ui/Icon";
import type { SettingsSection } from "./types";

export type SettingsSectionInfo = {
  id: SettingsSection;
  label: string;
  /** Short line under the label in the Library's settings list. */
  hint: string;
  /** Longer line under the title at the top of the settings page. */
  description: string;
  icon: IconNode;
};

/** Settings sections, in the order the Library's settings sidebar lists them. */
export const settingsSections: readonly SettingsSectionInfo[] = [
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
    id: "onenote",
    label: "OneNote sync",
    hint: "Notebooks & account",
    description: "Sign in, pick notebooks and keep them in sync with OneNote.",
    icon: Cloud,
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
];

export const defaultSettingsSection: SettingsSection = "appearance";

export function settingsSectionInfo(id: SettingsSection): SettingsSectionInfo {
  return settingsSections.find((s) => s.id === id) ?? settingsSections[0]!;
}
