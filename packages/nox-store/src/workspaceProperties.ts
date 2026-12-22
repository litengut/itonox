import { noteTab } from "@nox/core/spaces";
import type { PropertyContribution } from "@nox/core/properties";
import type { SpacesService } from "@nox/core/spaces";

/**
 * `essential` and `pinned-in`: where a note sits in the spaces. Derived, so
 * they never change the note.
 */
export function workspaceProperties(
  spaces: Pick<SpacesService, "state">,
): PropertyContribution[] {
  // Spaces are replaced on change. Build the reverse lookup once per snapshot.
  const membership = new WeakMap<ReturnType<SpacesService["state"]>, Map<string, Set<string>>>();
  function pinnedIn(id: string) {
    const state = spaces.state();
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
      read: (note) => spaces.state().essentials.includes(noteTab(note.id)),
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
