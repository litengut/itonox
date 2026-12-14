import type { SpacesState } from "@itonox/core/spaces";
import { registerDerivedProperty } from "@itonox/tags/properties/model";
import type { PropertyDefinition } from "@itonox/tags/properties/types";
import type { AppStore } from "./types";

/**
 * Virtual properties derived from the workspace (spaces) preferences:
 * "Essentials" (`essential:true`) and "Pinned in" (`pinned-in:Work`).
 * Values are read from `app.spacesState()`, so they track pin/essential
 * changes live. Nothing is written to notes; pinning stays with the
 * existing pin and essential actions.
 */
export const essentialProperty: PropertyDefinition = {
  id: "essential",
  key: "essential",
  name: "Essentials",
  type: "checkbox",
  icon: "Star",
  builtIn: true,
  source: "virtual",
  showOnCard: false,
  hideWhenEmpty: true,
};

export const pinnedInProperty: PropertyDefinition = {
  id: "pinned-in",
  key: "pinned-in",
  name: "Pinned in",
  type: "array",
  itemType: "text",
  icon: "Flag",
  builtIn: true,
  source: "virtual",
  showOnCard: false,
  hideWhenEmpty: true,
};

type Membership = { essentials: Set<string>; pinnedIn: Map<string, string[]> };

/** Note id -> names of the spaces it is pinned in, in sidebar space order. */
export function workspaceMembership(state: SpacesState): Membership {
  const pinnedIn = new Map<string, string[]>();
  for (const space of state.spaces) {
    for (const id of new Set(space.pinned)) {
      const names = pinnedIn.get(id);
      if (!names) pinnedIn.set(id, [space.name]);
      else if (!names.includes(space.name)) names.push(space.name);
    }
  }
  return { essentials: new Set(state.essentials), pinnedIn };
}

export function registerWorkspaceProperties(app: AppStore): () => void {
  // Spaces state is replaced on every change, so cache per snapshot.
  const cache = new WeakMap<SpacesState, Membership>();
  const membership = () => {
    // Reading the accessor tracks it, so derived values update live.
    const state = app.spacesState();
    let value = cache.get(state);
    if (!value) cache.set(state, (value = workspaceMembership(state)));
    return value;
  };
  const disposers = [
    registerDerivedProperty(essentialProperty, (note) =>
      membership().essentials.has(note.id),
    ),
    registerDerivedProperty(pinnedInProperty, (note) => {
      const names = membership().pinnedIn.get(note.id);
      return names?.length ? [...names] : undefined;
    }),
  ];
  return () => {
    for (const dispose of disposers.splice(0)) dispose();
  };
}
