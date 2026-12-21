import type { SavedQuery } from "./savedQueries";

declare module "@nox/core/spaces/types" {
  interface SpaceData {
    query: { folders: SavedQuery[] };
  }
}
