import { points } from "./extensions/points";
import type { SettingsSectionInfo } from "./extensions/contributions";

/** The id of a settings section (built in or contributed). */
export type SettingsSection = string;

/** Settings sections in sidebar order (lowest `order` first). */
export function settingsSections(): readonly SettingsSectionInfo[] {
  return [...points.settingsSections.items()]
    .sort((a, b) => a.order - b.order)
    .map(({ id, label, hint, description, icon, order }) => ({
      id,
      label,
      hint,
      description,
      icon,
      order,
    }));
}

export const defaultSettingsSection: SettingsSection = "appearance";

/** The section with this id, or the first when it is gone (its extension was turned off). */
export function settingsSectionInfo(id: SettingsSection): SettingsSectionInfo {
  const sections = settingsSections();
  return sections.find((s) => s.id === id) ?? sections[0]!;
}
