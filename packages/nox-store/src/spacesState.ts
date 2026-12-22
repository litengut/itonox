import { createMemo, createSignal } from "solid-js";
import { nox } from "@nox/core/bridge";
import type { Form } from "@nox/core/extensions";
import { points } from "@nox/core/extensions";
import type { Note } from "@nox/core/notes";
import { persistInSession, restoredFromSession } from "@nox/core/session";
import {
  activeSpace as activeSpaceOf,
  back as historyBack,
  canGoBack as historyCanGoBack,
  canGoForward as historyCanGoForward,
  closeInSpace,
  forward as historyForward,
  keepInSpace,
  moveInSpace,
  moveTabBetweenSpaces as moveTabBetweenSpacesTransition,
  neighborSpace,
  noteTab,
  openInSpace,
  parseTabKey,
  pruneSpaces,
  pushHistory as pushSpaceHistory,
  setSpaceData,
  tabKey,
  toggleEssential as toggleEssentialTransition,
  togglePinInSpace,
  updateSpace,
  type History,
  type Space,
  type SpaceData,
  type SpacesService,
  type SpacesState,
  type TabKey,
} from "@nox/core/spaces";
import { pausePreviews } from "@nox/canvas/previewCache";
import { foldersOf, updateFolders, withDefaultQueries, type SavedQuery } from "@nox/query/savedQueries";
import {
  randomSpaceTheme,
  spaceIcons,
  spaceLookFrom,
  spaceThemeNames,
  type SpaceCustomTheme,
  type SpaceTheme,
} from "@nox/sidebar/themes";

const historyLimit = 50;

/** What the spaces need from the app: a small, explicit surface instead of the store. */
export type SpacesHost = {
  /** Writes a pending canvas edit into its note. */
  flushCanvas: () => void;
  setSettingsOpen: (open: boolean) => void;
  /** Called after another tab was shown. */
  onActiveChanged: (key: TabKey | null) => void;
  /** Whether the library has a note with this ID. */
  hasNote: (id: string) => boolean;
  /** The canvas element to focus once the next note is shown. */
  expectFocus: (element: string | null) => void;
  /** Focuses the canvas that is shown now. */
  focusLive: () => void;
  ask: (form: Form) => void;
};

/**
 * The spaces: their tabs, pins and essentials, switching and editing spaces,
 * the back/forward history, and saving it all. Create it inside the store's
 * owner (it creates memos).
 */
export function createSpacesState(host: SpacesHost) {
  const createSpace = (
    name: string,
    theme: SpaceTheme = "night",
    icon = "Sparkles",
    customTheme?: SpaceCustomTheme,
  ): Space => ({
    id: crypto.randomUUID(),
    name,
    icon,
    look: spaceLookFrom(theme, customTheme),
    tabs: [],
    preview: null,
    pinned: [],
    active: null,
  });
  const createDefaultSpaces = (): SpacesState => {
    const space = updateFolders(createSpace("Notes"), withDefaultQueries);
    return { version: 2, spaces: [space], activeId: space.id, essentials: [] };
  };

  // Plain mirrors: signal writes apply after a flush; handlers read these.
  let spacesNow: SpacesState = createDefaultSpaces();
  let spacesLoaded = false;
  let closedTabs: string[] = [];
  const [spacesState, setSpacesSignal] = createSignal(spacesNow);
  const spaces = createMemo(() => spacesState().spaces);
  const activeSpace = createMemo(() => activeSpaceOf(spacesState()));
  const active = createMemo<TabKey | null>(() => activeSpace().active);
  const savedQueries = createMemo(() => foldersOf(activeSpace()));

  let spacesTimer: ReturnType<typeof setTimeout> | undefined;
  let latestSpacesSave: Promise<void> = Promise.resolve();
  const persistSpaces = () => {
    if (!spacesLoaded) return latestSpacesSave;
    const snapshot = spacesNow;
    latestSpacesSave = latestSpacesSave
      .then(() => nox.saveSpaces(snapshot))
      .catch((error) => {
        console.error("Failed to save spaces:", error);
      });
    return latestSpacesSave;
  };
  const schedulePersist = () => {
    if (!spacesLoaded) return;
    clearTimeout(spacesTimer);
    spacesTimer = setTimeout(() => {
      spacesTimer = undefined;
      void persistSpaces();
    }, 300);
  };

  // Per-space back/forward history, in memory.
  const histories = new Map<string, History>();
  const [historyTick, setHistoryTick] = createSignal(0);
  let navigating = false;
  function recordHistory(
    spaceId: string,
    from: TabKey | null,
    to: TabKey | null,
  ) {
    histories.set(
      spaceId,
      pushSpaceHistory(histories.get(spaceId), from, to, historyLimit),
    );
  }
  const historyEntry = () => {
    historyTick();
    return histories.get(activeSpace().id);
  };
  const canGoBack = createMemo(() => historyCanGoBack(historyEntry()));
  const canGoForward = createMemo(() => historyCanGoForward(historyEntry()));

  /**
   * Replace the spaces state, handling what a changed shown note needs. The
   * change is computed from the current state *after* pending canvas edits
   * are saved, since saving can itself change the spaces (an edited preview
   * tab is kept), and a state computed before that would overwrite it.
   */
  function writeSpaces(
    change: (state: SpacesState) => SpacesState,
    history = true,
  ) {
    host.flushCanvas();
    const prev = spacesNow;
    const next = change(prev);
    if (next === prev) return;
    const before = activeSpaceOf(prev).active;
    const after = activeSpaceOf(next).active;
    spacesNow = next;
    setSpacesSignal(next);
    schedulePersist();
    if (history && !navigating)
      for (const space of next.spaces) {
        const old = prev.spaces.find((item) => item.id === space.id);
        if (old && old.active !== space.active)
          recordHistory(space.id, old.active, space.active);
      }
    setHistoryTick((tick) => tick + 1);
    if (before !== after) {
      host.setSettingsOpen(false);
      host.onActiveChanged(after);
    }
  }
  const mutateSpace = (change: (space: Space) => Space, history = true) =>
    writeSpaces(
      (state) => updateSpace(state, activeSpaceOf(state).id, change),
      history,
    );
  const activeNow = () => activeSpaceOf(spacesNow).active;
  const activeNoteIdNow = () => {
    const ref = parseTabKey(activeNow());
    return ref?.type === "note" ? ref.id : null;
  };
  const isTabLive = (key: TabKey | null): boolean => {
    if (key === null) return true;
    const ref = parseTabKey(key);
    if (!ref) return false;
    return ref.type === "page"
      ? points.pages.items().some((page) => page.id === ref.id)
      : host.hasNote(ref.id);
  };
  const toTabKey = (id: string | null): TabKey | null =>
    id === null ? null : parseTabKey(id) ? id : noteTab(id);

  function pruneMissingNotes(notes: Note[]) {
    const ids = new Set(notes.map((item) => item.id));
    writeSpaces(
      (state) =>
        pruneSpaces(state, (ref) =>
          ref.type === "page"
            ? points.pages.items().some((page) => page.id === ref.id)
            : ids.has(ref.id),
        ),
      false,
    );
  }

  function keepTab(key: TabKey) {
    mutateSpace((space) => keepInSpace(space, key));
  }

  function open(id: string | null, element?: string, keep = false) {
    host.setSettingsOpen(false);
    host.expectFocus(element ?? null);
    const key = toTabKey(id);
    mutateSpace((space) => {
      if (key && spacesNow.essentials.includes(key))
        return space.active === key ? space : { ...space, active: key };
      return openInSpace(space, key, keep);
    });
    host.focusLive();
  }

  function closeTab(key: TabKey) {
    const space = activeSpaceOf(spacesNow);
    if (key !== space.preview)
      closedTabs = [key, ...closedTabs.filter((i) => i !== key)];
    mutateSpace((value) => closeInSpace(value, key));
  }

  function moveTab(
    key: TabKey,
    targetKey: TabKey,
    after: boolean,
    spaceId?: string,
  ) {
    if (!spaceId || spaceId === spacesNow.activeId) {
      mutateSpace((space) => moveInSpace(space, key, targetKey, after));
      return;
    }
    writeSpaces(
      (state) =>
        updateSpace(state, spaceId, (space) =>
          moveInSpace(space, key, targetKey, after),
        ),
      false,
    );
  }

  function reopenTab() {
    const space = activeSpaceOf(spacesNow);
    const index = closedTabs.findIndex(
      (key) =>
        isTabLive(key) &&
        !space.tabs.includes(key) &&
        !space.pinned.includes(key),
    );
    if (index < 0) return;
    const [key] = closedTabs.splice(index, 1);
    open(key!, undefined, true);
  }

  function togglePin(key: TabKey) {
    mutateSpace((space) => togglePinInSpace(space, key));
  }

  function toggleEssential(key: TabKey) {
    writeSpaces((state) => toggleEssentialTransition(state, key));
  }

  function switchSpace(id: string) {
    if (id === spacesNow.activeId || !spacesNow.spaces.some((s) => s.id === id))
      return;
    pausePreviews(800);
    writeSpaces((state) => ({ ...state, activeId: id }), false);
  }

  function switchSpaceBy(delta: number) {
    const target = neighborSpace(spacesNow, delta);
    if (!target) return false;
    switchSpace(target.id);
    return true;
  }

  function addSpace(options?: {
    name?: string;
    theme?: SpaceTheme;
    customTheme?: SpaceCustomTheme;
    icon?: string;
  }) {
    const state = spacesNow;
    const used = new Set(state.spaces.map((space) => space.look.theme));
    const usedIcons = new Set(state.spaces.map((space) => space.icon));
    const count = state.spaces.length;
    const theme =
      options?.theme ??
      spaceThemeNames.find((name) => !used.has(name)) ??
      spaceThemeNames[count % spaceThemeNames.length]!;
    const customTheme =
      options?.customTheme !== undefined
        ? options.customTheme
        : options?.theme === undefined
        ? randomSpaceTheme()
        : undefined;
    const icon =
      options?.icon ??
      spaceIcons.find((name) => !usedIcons.has(name)) ??
      spaceIcons[count % spaceIcons.length]!;
    const name = options?.name?.trim() || `Space ${count + 1}`;
    const space = createSpace(name, theme, icon, customTheme);
    writeSpaces(
      (current) => ({
        ...current,
        spaces: [...current.spaces, space],
        activeId: space.id,
      }),
      false,
    );
  }

  function editSpace(id: string, change: Partial<Omit<Space, "id">>) {
    writeSpaces(
      (state) => updateSpace(state, id, (space) => ({ ...space, ...change })),
      false,
    );
  }

  function deleteSpace(id: string) {
    const state = spacesNow;
    const space = state.spaces.find((item) => item.id === id);
    if (!space || state.spaces.length <= 1) return;
    host.ask({
      title: "Delete space",
      label: "",
      value: "",
      detail: `Deleting “${space.name}” removes its tabs, pins and folders. Your notes stay in the library.`,
      confirmLabel: "Delete space",
      destructive: true,
      confirm: () => {
        writeSpaces((current) => {
          const index = current.spaces.findIndex((item) => item.id === id);
          if (index < 0 || current.spaces.length <= 1) return current;
          const rest = current.spaces.filter((item) => item.id !== id);
          const activeId =
            current.activeId === id
              ? rest[Math.max(0, index - 1)]!.id
              : current.activeId;
          histories.delete(id);
          return { ...current, spaces: rest, activeId };
        }, false);
      },
    });
  }

  function moveSpace(id: string, targetId: string, after: boolean) {
    if (id === targetId) return;
    writeSpaces((state) => {
      const list = state.spaces;
      const moving = list.find((space) => space.id === id);
      if (!moving || !list.some((space) => space.id === targetId)) return state;
      const next = list.filter((space) => space.id !== id);
      next.splice(
        next.findIndex((space) => space.id === targetId) + Number(after),
        0,
        moving,
      );
      if (next.every((space, index) => list[index] === space)) return state;
      return { ...state, spaces: next };
    }, false);
  }

  function moveTabToSpace(key: TabKey, spaceId: string) {
    if (
      spaceId === spacesNow.activeId ||
      !spacesNow.spaces.some((s) => s.id === spaceId)
    )
      return;
    writeSpaces((state) => ({
      ...moveTabBetweenSpacesTransition(state, key, state.activeId, spaceId),
      activeId: spaceId,
    }), false);
  }

  function moveTabBetweenSpaces(
    key: TabKey,
    fromSpaceId: string,
    toSpaceId: string,
    targetKey?: TabKey,
    after = false,
  ) {
    if (
      fromSpaceId === toSpaceId ||
      !spacesNow.spaces.some((s) => s.id === fromSpaceId) ||
      !spacesNow.spaces.some((s) => s.id === toSpaceId)
    )
      return;
    writeSpaces((state) => {
      const moved = moveTabBetweenSpacesTransition(
        state,
        key,
        fromSpaceId,
        toSpaceId,
        targetKey,
      );
      if (!targetKey || !after) return moved;
      return updateSpace(moved, toSpaceId, (space) =>
        moveInSpace(space, key, targetKey, true),
      );
    }, false);
  }

  function setSavedQueries(
    change: (queries: SavedQuery[]) => SavedQuery[],
  ) {
    mutateSpace((space) => updateFolders(space, change), false);
  }

  function goTo(delta: -1 | 1) {
    const space = activeSpaceOf(spacesNow);
    let entry = histories.get(space.id);
    if (!entry) return;
    const step = delta < 0 ? historyBack : historyForward;
    let result = step(entry);
    while (result.target !== undefined && !isTabLive(result.target)) {
      entry = result.history;
      result = step(entry);
    }
    if (result.target === undefined) return;
    histories.set(space.id, result.history);
    navigating = true;
    try {
      open(result.target);
    } finally {
      navigating = false;
    }
    setHistoryTick((tick) => tick + 1);
  }

  /** The part of the spaces service that needs only the spaces; the tab lists are added by the store. */
  const service: Omit<
    SpacesService,
    "activeTab" | "activeNote" | "tabs" | "pinned" | "essentials" | "previewKey" | "tabOf"
  > = {
    state: spacesState,
    active: activeSpace,
    activeKey: active,
    canGoBack,
    canGoForward,
    create: addSpace,
    editActive: (change) => mutateSpace(change, false),
    moveSpace,
    moveBetweenSpaces: moveTabBetweenSpaces,
    latest: () => spacesNow,
    latestActiveNoteId: activeNoteIdNow,
    open: (ref, opts) => {
      open(ref ? tabKey(ref) : null, opts?.focus, opts?.keep);
    },
    close: closeTab,
    keep: keepTab,
    move: moveTab,
    moveToSpace: moveTabToSpace,
    togglePin,
    toggleEssential,
    reopenClosed: reopenTab,
    back: () => goTo(-1),
    forward: () => goTo(1),
    switchTo: switchSpace,
    switchBy: switchSpaceBy,
    add: (input) => {
      const state = spacesNow;
      const count = state.spaces.length;
      const space: Space = {
        ...createSpace(input.name.trim() || `Space ${count + 1}`),
        ...input,
        id: input.id ?? crypto.randomUUID(),
        name: input.name.trim() || `Space ${count + 1}`,
      };
      writeSpaces(
        (current) => ({
          ...current,
          spaces: [...current.spaces, space],
          activeId: space.id,
        }),
        false,
      );
      return space;
    },
    edit: (spaceId, change) => {
      writeSpaces((state) => updateSpace(state, spaceId, change), false);
    },
    remove: deleteSpace,
    reorder: (spaceId, toIndex) => {
      writeSpaces((state) => {
        const list = state.spaces;
        const fromIndex = list.findIndex((space) => space.id === spaceId);
        if (fromIndex < 0) return state;
        const clamped = Math.max(0, Math.min(list.length - 1, toIndex));
        if (clamped === fromIndex) return state;
        const next = [...list];
        const [moving] = next.splice(fromIndex, 1);
        next.splice(clamped, 0, moving!);
        return { ...state, spaces: next };
      }, false);
    },
    setData: <O extends keyof SpaceData>(
      spaceId: string,
      owner: O,
      change: (data: SpaceData[O] | undefined) => SpaceData[O] | undefined,
    ) => {
      writeSpaces((state) => setSpaceData(state, spaceId, owner, change), false);
    },
  };

  return {
    spacesState,
    spaces,
    activeSpace,
    active,
    savedQueries,
    setSavedQueries,
    /** The spaces state, always up to date (not the signal). */
    latest: () => spacesNow,
    /** The shown space, always up to date. */
    latestActiveSpace: () => activeSpaceOf(spacesNow),
    /** The shown tab, always up to date. */
    activeKey: activeNow,
    /** The open note's ID, always up to date. */
    activeNoteId: activeNoteIdNow,
    /** The spaces of a new library: one space with the default folders. */
    createDefaultSpaces,
    /** Takes `state` as the spaces (read from disk), without saving it. */
    replace: (state: SpacesState) => {
      spacesNow = state;
      setSpacesSignal(state);
    },
    /** From here on changes are written to disk (before this the state holds defaults). */
    markLoaded: () => {
      spacesLoaded = true;
    },
    /** Writes the spaces now, cancelling a scheduled write. */
    persistNow: () => {
      clearTimeout(spacesTimer);
      spacesTimer = undefined;
      void persistSpaces();
    },
    /** Writes the spaces now if a write is scheduled. */
    flushPending: () => {
      if (spacesTimer !== undefined) {
        clearTimeout(spacesTimer);
        spacesTimer = undefined;
        void persistSpaces();
      }
    },
    /** The pending write, which resolves once it is on disk. */
    latestSave: () => latestSpacesSave,
    pruneMissingNotes,
    open,
    keepTab,
    closeTab,
    moveTab,
    reopenTab,
    togglePin,
    toggleEssential,
    switchSpace,
    switchSpaceBy,
    addSpace,
    editSpace,
    deleteSpace,
    moveSpace,
    moveTabToSpace,
    moveTabBetweenSpaces,
    canGoBack,
    canGoForward,
    goBack: () => goTo(-1),
    goForward: () => goTo(1),
    /** Takes the histories of the session before a reload. */
    restoreHistories: () => {
      const savedHistories =
        restoredFromSession<
          Record<string, { stack: (string | null)[]; index: number }>
        >("histories");
      if (savedHistories) {
        for (const [spaceId, entry] of Object.entries(savedHistories)) {
          if (Array.isArray(entry?.stack) && typeof entry.index === "number")
            histories.set(spaceId, entry);
        }
        setHistoryTick((tick) => tick + 1);
      }
    },
    /** Keeps the histories in the session for a reload. */
    persistHistories: () => {
      persistInSession("histories", () => Object.fromEntries(histories));
    },
    service,
  };
}

export type SpacesModel = ReturnType<typeof createSpacesState>;
