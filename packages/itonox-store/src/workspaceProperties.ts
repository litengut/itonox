import { noteTab } from "@itonox/core/spaces";
import type { PropertyContribution } from "@itonox/core/properties";
import type { AppStore } from "./types";

/**
 * `essential` and `pinned-in`: where a note sits in the spaces. Derived, so
 * they never change the note.
 */
export function workspaceProperties(
  app: Pick<AppStore, "spacesState">,
): PropertyContribution[] {
  // Spaces are replaced on change. Build the reverse lookup once per snapshot.
  const membership = new WeakMap<ReturnType<AppStore["spacesState"]>, Map<string, Set<string>>>();
  function pinnedIn(id: string) {
    const state = app.spacesState();
    let index = membership.get(state);
    if (!index) {
      index = new Map();
      for (const space of state.spaces) {
        for (const pinned of space.pinned) {
          const names = index.get(pinned) ?? new Set<string>();
          names.add(space.name);
          index.set(pinned, names);
        }
      }
      membership.set(state, index);
    }
    const names = index.get(noteTab(id));
    return names && [...names];
  }
  return [
    {
      property: {
        id: "essential",
        key: "essential",
        name: "Essentials",
        type: { id: "checkbox" },
        hideWhenEmpty: true,
      },
      read: (note) => app.spacesState().essentials.includes(noteTab(note.id)),
    },
    {
      property: {
        id: "pinned-in",
        key: "pinned-in",
        name: "Pinned in",
        type: { id: "list", item: "text" },
        hideWhenEmpty: true,
      },
      read: (note) => pinnedIn(note.id),
    },
  ];
}
