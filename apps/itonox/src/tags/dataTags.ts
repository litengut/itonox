/**
 * Data tags are `name:value` tags, such as `project:alpha` or `status:done`.
 * Their display and folder behavior are set once per name (the key) and apply
 * to every value.
 */

/** How a data tag's text is shown: `project:alpha`, `alpha`, or a key/value pill. */
export type DataTagDisplay = "full" | "value" | "pair";
export const dataTagDisplays: readonly DataTagDisplay[] = ["full", "value", "pair"];

export type DataTagSetting = {
  /** Lowercase name before the colon. */
  key: string;
  display?: DataTagDisplay;
  /**
   * Whether each value can group notes into a folder in tree queries. Unset
   * means automatic. A value's own Show as setting wins over this.
   */
  folder?: boolean;
};

/** Splits `name:value`; null for plain tags and for an empty name or value. */
export function splitDataTag(tag: string): { key: string; value: string } | null {
  const index = tag.indexOf(":");
  if (index <= 0 || index === tag.length - 1) return null;
  return { key: tag.slice(0, index).toLowerCase(), value: tag.slice(index + 1) };
}

export function parseDataTagSettings(value: unknown): DataTagSetting[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((entry) => {
    if (typeof entry?.key !== "string") return [];
    const key = entry.key.trim().toLowerCase();
    if (!key || seen.has(key)) return [];
    seen.add(key);
    return {
      key,
      ...(dataTagDisplays.includes(entry.display) && {
        display: entry.display as DataTagDisplay,
      }),
      ...(typeof entry.folder === "boolean" && { folder: entry.folder }),
    };
  });
}

/** Plain text of a tag as its key's display setting shows it (pairs read `name: value`). */
export function dataTagText(
  tag: string,
  settings: ReadonlyMap<string, DataTagSetting>,
) {
  const parts = splitDataTag(tag);
  if (!parts) return tag;
  const display = settings.get(parts.key)?.display ?? "full";
  if (display === "value") return parts.value;
  if (display === "pair") return `${parts.key}: ${parts.value}`;
  return tag;
}
