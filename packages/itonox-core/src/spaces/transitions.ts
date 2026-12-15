import type {
  Space,
  SpaceData,
  SpacesState,
  TabKey,
  TabRef,
} from "./types";
import { parseTabKey } from "./tabs";

/** The active space, falling back to the first. */
export function activeSpace(state: SpacesState): Space {
  return state.spaces.find((space) => space.id === state.activeId) ?? state.spaces[0]!;
}

export function updateSpace(
  state: SpacesState,
  id: string,
  change: (space: Space) => Space,
): SpacesState {
  let changed = false;
  const spaces = state.spaces.map((space) => {
    if (space.id !== id) return space;
    const next = change(space);
    if (next !== space) changed = true;
    return next;
  });
  return changed ? { ...state, spaces } : state;
}

/** The open tabs of a space, preview last. */
export function spaceTabKeys(space: Space): TabKey[] {
  return space.preview && !space.tabs.includes(space.preview)
    ? [...space.tabs, space.preview]
    : space.tabs;
}

/**
 * Show a tab in a space. A single click opens it as the preview tab (which
 * the next single click replaces); `keep` keeps it open. Pinned and kept
 * tabs are never duplicated. null shows All notes.
 */
export function openInSpace(space: Space, key: TabKey | null, keep = false): Space {
  if (!key) return space.active === null ? space : { ...space, active: null };
  if (space.pinned.includes(key) || space.tabs.includes(key))
    return space.active === key ? space : { ...space, active: key };
  if (keep)
    return {
      ...space,
      tabs: [...space.tabs, key],
      preview: space.preview === key ? null : space.preview,
      active: key,
    };
  return { ...space, preview: key, active: key };
}

/** Turn the preview tab into a kept tab. */
export function keepInSpace(space: Space, key: TabKey): Space {
  if (space.preview !== key) return space;
  return { ...space, tabs: [...space.tabs, key], preview: null };
}

/** Close a tab. A pinned tab stays pinned. Picks the next active tab if needed. */
export function closeInSpace(space: Space, key: TabKey): Space {
  const order = [...space.pinned, ...spaceTabKeys(space)];
  const index = order.indexOf(key);
  const tabs = space.tabs.filter((tab) => tab !== key);
  const preview = space.preview === key ? null : space.preview;
  let active = space.active;
  if (active === key) {
    const rest = order.filter((tab) => tab !== key && !space.pinned.includes(tab));
    const after = order.slice(index + 1).find((tab) => rest.includes(tab));
    const before = order
      .slice(0, Math.max(0, index))
      .reverse()
      .find((tab) => rest.includes(tab));
    active = after ?? before ?? null;
  }
  return { ...space, tabs, preview, active };
}

/** Move a kept (or pinned) tab before or after another in the same list. */
export function moveInSpace(
  space: Space,
  key: TabKey,
  targetKey: TabKey,
  after: boolean,
): Space {
  if (key === targetKey) return space;
  const normalized =
    space.preview && (space.preview === key || space.preview === targetKey)
      ? {
          ...space,
          tabs: space.tabs.includes(space.preview)
            ? space.tabs
            : [...space.tabs, space.preview],
          preview: null,
        }
      : space;
  for (const list of ["tabs", "pinned"] as const) {
    const items = normalized[list];
    if (!items.includes(key) || !items.includes(targetKey)) continue;
    const next = items.filter((tab) => tab !== key);
    next.splice(next.indexOf(targetKey) + Number(after), 0, key);
    return next.every((tab, index) => items[index] === tab) && normalized === space
      ? space
      : { ...normalized, [list]: next };
  }
  return space;
}

/** Pin a tab (moving it out of the regular tabs), or unpin it. */
export function togglePinInSpace(space: Space, key: TabKey): Space {
  if (space.pinned.includes(key))
    return {
      ...space,
      pinned: space.pinned.filter((tab) => tab !== key),
      tabs: [key, ...space.tabs.filter((tab) => tab !== key)],
    };
  return {
    ...space,
    pinned: [...space.pinned, key],
    tabs: space.tabs.filter((tab) => tab !== key),
    preview: space.preview === key ? null : space.preview,
  };
}

/**
 * Move a tab from one space to another (kept there, shown). With `target`
 * it lands before that tab, else at the end. The source picks a new active tab.
 */
export function moveTabBetweenSpaces(
  state: SpacesState,
  key: TabKey,
  fromId: string,
  toId: string,
  target?: TabKey,
): SpacesState {
  if (fromId === toId) return state;
  const from = state.spaces.find((space) => space.id === fromId);
  const to = state.spaces.find((space) => space.id === toId);
  if (!from || !to) return state;
  const closed = {
    ...closeInSpace(from, key),
    pinned: from.pinned.filter((tab) => tab !== key),
  };
  if (to.pinned.includes(key)) {
    const removed = updateSpace(state, fromId, () => closed);
    return updateSpace(removed, toId, (space) => openInSpace(space, key, true));
  }
  const tabs = to.tabs.filter((tab) => tab !== key);
  const at = target ? tabs.indexOf(target) : -1;
  tabs.splice(at < 0 ? tabs.length : at, 0, key);
  const added: Space = {
    ...to,
    tabs,
    preview: to.preview === key ? null : to.preview,
    active: key,
  };
  return {
    ...state,
    spaces: state.spaces.map((space) =>
      space.id === fromId ? closed : space.id === toId ? added : space,
    ),
  };
}

/**
 * Add a tab to the essentials (removing it from every space), or take it
 * out again and keep it in the active space.
 */
export function toggleEssential(state: SpacesState, key: TabKey): SpacesState {
  if (state.essentials.includes(key))
    return {
      ...updateSpace(state, state.activeId, (space) => openInSpace(space, key, true)),
      essentials: state.essentials.filter((item) => item !== key),
    };
  return {
    ...state,
    essentials: [...state.essentials, key],
    spaces: state.spaces.map((space) => ({
      ...space,
      tabs: space.tabs.filter((tab) => tab !== key),
      pinned: space.pinned.filter((tab) => tab !== key),
      preview: space.preview === key ? null : space.preview,
      active: space.active,
    })),
  };
}

/** Drop tabs that no longer exist from every space and the essentials. */
export function pruneSpaces(
  state: SpacesState,
  exists: (ref: TabRef) => boolean,
): SpacesState {
  let changed = false;
  const ok = (key: TabKey) => {
    const ref = parseTabKey(key);
    return !!ref && exists(ref);
  };
  const keep = (list: TabKey[]) => {
    const next = list.filter(ok);
    if (next.length !== list.length) changed = true;
    return next.length === list.length ? list : next;
  };
  const spaces = state.spaces.map((space) => {
    const tabs = keep(space.tabs);
    const pinned = keep(space.pinned);
    const preview = space.preview && !ok(space.preview) ? null : space.preview;
    const active = space.active && !ok(space.active) ? null : space.active;
    if (preview !== space.preview || active !== space.active) changed = true;
    return tabs === space.tabs &&
      pinned === space.pinned &&
      preview === space.preview &&
      active === space.active
      ? space
      : { ...space, tabs, pinned, preview, active };
  });
  const essentials = keep(state.essentials);
  return changed ? { ...state, spaces, essentials } : state;
}

/** The space `delta` steps from the active one, clamped (no wrap). */
export function neighborSpace(state: SpacesState, delta: number): Space | null {
  const index = state.spaces.findIndex((space) => space.id === state.activeId);
  if (index < 0 || !state.spaces.length) return null;
  const next = Math.max(0, Math.min(state.spaces.length - 1, index + delta));
  return next === index ? null : state.spaces[next]!;
}

/** Change a package's data in one space. Returning undefined removes it. */
export function setSpaceData<O extends keyof SpaceData>(
  state: SpacesState,
  spaceId: string,
  owner: O,
  change: (data: SpaceData[O] | undefined) => SpaceData[O] | undefined,
): SpacesState {
  return updateSpace(state, spaceId, (space) => {
    const before = space.data?.[owner];
    const after = change(before);
    if (after === before) return space;
    const data = { ...space.data } as NonNullable<Space["data"]>;
    if (after === undefined) delete data[owner];
    else data[owner] = after;
    const { data: _old, ...rest } = space;
    return Object.keys(data).length ? { ...rest, data } : rest;
  });
}
