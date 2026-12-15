import type { SavedQuery } from "./savedQueries";

declare module "@itonox/core/spaces/types" {
  interface SpaceData {
    query: { folders: SavedQuery[] };
  }
}
