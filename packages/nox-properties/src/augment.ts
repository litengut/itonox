import type { TagState } from "./tagState";

/**
 * The library's tags: their options and looks, adding, renaming and deleting
 * them, tagging notes, and the tags hidden on Overview cards.
 */
export type TagService = Omit<TagState, "loadHidden" | "publishHidden">;

declare module "@nox/core/extensions/services" {
  interface Services {
    tags: TagService;
  }
  interface AppProvidedServices {
    tags: true;
  }
}
