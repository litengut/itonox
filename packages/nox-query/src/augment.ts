import type { Accessor } from "solid-js";
import type { SavedQuery } from "./savedQueries";

declare module "@nox/core/spaces/types" {
  interface SpaceData {
    query: { folders: SavedQuery[] };
  }
}

/** The saved queries (folders) of the shown space. */
export type SavedQueriesService = {
  all: Accessor<readonly SavedQuery[]>;
  /** Replaces the shown space's saved queries with what `change` returns. */
  update: (change: (queries: SavedQuery[]) => SavedQuery[]) => void;
};

declare module "@nox/core/extensions/services" {
  interface Services {
    savedQueries: SavedQueriesService;
  }
  interface AppProvidedServices {
    savedQueries: true;
  }
}
