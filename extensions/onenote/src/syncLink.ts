import type { SyncLink } from "@nox/core/extensions";
import type { PropertyValue, PropertyValues } from "@nox/core/properties";

/** What shared UI needs to know about OneNote-linked notes (deleting, conflict resolution). */
export const oneNoteSyncLink: SyncLink = {
  source: "onenote",
  linkProperty: "onenote:link",
  returnsOnSync: (count) =>
    ` ${count} synced OneNote ${
      count === 1 ? "page returns" : "pages return"
    } on the next sync unless deleted in OneNote.`,
  conflictTitleSuffixes: ["OneNote conflict"],
  // The kept copy stays linked: its link counts as synced now; without one, the original's link stays.
  keepCopy: (copy, original, now): PropertyValues => {
    const copyLink = copy["onenote:link"];
    return copyLink && typeof copyLink === "object" && !Array.isArray(copyLink)
      ? { "onenote:link": { ...copyLink, lastSyncedAt: now } as PropertyValue }
      : original["onenote:link"] !== undefined
        ? { "onenote:link": original["onenote:link"] }
        : {};
  },
};
