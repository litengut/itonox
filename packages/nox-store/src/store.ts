import {
  createPropertyCatalog,
  prop,
  withProp,
  type CustomPropertyType,
  type Property,
  type SavedProperty,
} from "@nox/core/properties";
import { propertyActions } from "./propertyActions";
import {
  emptyPropertyConfig,
  migratePropertiesFile,
  type PropertyConfig as StoredPropertyConfig,
} from "@nox/library/propertiesFile";
import type { PropertyValues } from "@nox/core/properties";
import type { PropertyConfig, PropertyMigration } from "@nox/library/types";
import { nox } from "@nox/core/bridge";
import {
  parseHiddenOverviewTags,
  sidebarTags,
  tagOptionsOf,
  withRenamedTagOption,
  withTagOption,
  withoutTagOption,
  type SidebarTag,
} from "@nox/properties/tags";
import { iconPalette } from "@nox/property-types/look";
import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import { FileText } from "lucide";
import { createEffect, createMemo, createSignal, flush, onSettled } from "solid-js";
import { appBranch } from "@nox/core/branch";
import { activityTabKey, claudePageId } from "@nox/agent/chat";
import { createChat } from "@nox/agent/chatState";
import { createIndexer } from "@nox/agent/indexer";
import { createCanvasSession } from "@nox/canvas/session";
import { hasTag, parseTags, readTags, withTags } from "@nox/query/tags";
import {
  defaultCopiesProperty,
  copyNoteData,
  isKind,
  isEmptyNote,
  kindSpec,
  newNoteId,
  noteFromTemplate,
  noteTitle,
  specOf,
  type Note,
  type NoteKind,
  type SearchPart,
} from "@nox/core/notes";
import { aiPropertyKeys, migrateNestedAITags } from "@nox/query/aiIndex";
import { isStatePropertyId } from "@nox/interactive/types";
import { createSaveQueue } from "./saveQueue";
import { buildNote, createNoteService, parseNotes, touched } from "./noteService";
import { searchNotes } from "@nox/query/noteSearch";
import { foldersOf, updateFolders, withDefaultQueries, type SavedQuery } from "@nox/query/savedQueries";
import { normalizeTag } from "@nox/query/tagQuery";
import {
  lastOpenedSignal,
  openedBucketSignal,
  recordOpened,
  today,
} from "@nox/query/timeTags";
import { pausePreviews } from "@nox/canvas/previewCache";
import { trustSource } from "@nox/interactive/renderer/trust";
import { copyApprovals } from "@nox/interactive/blocks/approvals";
import { createCommandService } from "./commandService";
import { changedNoteIds, createNotePositions } from "./noteList";
import { createKeybindingOverrides } from "./keybindingOverrides";
import {
  appearanceKey,
  clampSidebarWidth,
  loadSidebarWidth,
  sidebarCollapsedKey,
  sidebarCollapsedStyleKey,
  sidebarModeKey,
  tabLayoutKey,
  sidebarWidthKey,
} from "./helpers";
import { noteCountLabel } from "@nox/properties/optionUsage";
import { readableError } from "@nox/ui/errors";
import {
  flushPreferences,
  readPreference,
  writePreference,
} from "@nox/core/preferences";
import { persistInSession, restoredFromSession } from "@nox/core/session";
import { createEventBus } from "@nox/core/reactive";
import {
  createExtensionHost,
  points,
  type CoreServices,
  type LibraryService,
  type RegisteredExtensions,
  type UiService,
} from "@nox/core/extensions";
import type { SidebarService } from "@nox/sidebar";
import type { AgentHostService } from "@nox/agent/augment";
import type { WorkbenchService } from "./workbench";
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
  spaceTabKeys,
  tabKey,
  toggleEssential as toggleEssentialTransition,
  togglePinInSpace,
  updateSpace,
  type History,
  type Space,
  type SpaceData,
  type SpacesService,
  type SpacesState,
  type Tab,
  type TabKey,
} from "@nox/core/spaces";
import {
  defaultLibraryTint,
  libraryThemeId,
  parseCustomTheme,
  randomSpaceTheme,
  spaceIcons,
  spaceLookFrom,
  spaceThemeNames,
  withLookAppearance,
  type SpaceCustomTheme,
  type SpaceTheme,
} from "@nox/sidebar/themes";
import type {
  AppStore,
  Appearance,
  Form,
  LibraryMode,
  SidebarCollapsedStyle,
  SidebarMode,
  TabLayout,
  TagAppearance,
} from "./types";
import {
  defaultSettingsSection,
  type SettingsSection,
} from "@nox/core/settingsSections";

const historyLimit = 50;

import type { WhenEvaluator } from "@nox/core/commands";

export type AppStoreOptions = {
  /** Every extension to install, in activation order (the app's `extensions` list); the enabled ones activate before the library loads. */
  extensions: RegisteredExtensions | readonly [];
  /** Evaluates `when` context expressions (injected by the app shell from `@nox/query/when`). */
  evaluateWhen?: WhenEvaluator;
};

export function createAppStore(options: AppStoreOptions): AppStore {
  const events = createEventBus();
  const extensionHost = createExtensionHost({ events });
  const appTitle = appBranch ? `Nox (${appBranch})` : "Nox";

  // ------------------------------------------------------------- appearance
  const [globalAppearance, setGlobalAppearance] = createSignal<Appearance>(
    readPreference(appearanceKey) === "light"
      ? "light"
      : "dark",
  );
  const darkMedia =
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-color-scheme: dark)")
      : null;
  const [systemAppearance, setSystemAppearance] = createSignal<Appearance>(
    darkMedia?.matches ? "dark" : "light",
  );
  if (darkMedia) {
    onSettled(() => {
      const onMediaChange = (event: MediaQueryListEvent) =>
        setSystemAppearance(event.matches ? "dark" : "light");
      darkMedia.addEventListener("change", onMediaChange);
      return () => darkMedia.removeEventListener("change", onMediaChange);
    });
  }
  const applyAppearance = (value: Appearance) => {
    document.documentElement.classList.toggle("dark", value === "dark");
    writePreference(appearanceKey, value);
  };
  applyAppearance(globalAppearance());

  // ------------------------------------------------------- plain mirrors
  // Signal writes apply after a flush; these mirrors hold the latest value for
  // actions that write and then read in the same tick.
  let notesNow: Note[] = [];
  let loaded = false;
  let syncLock = false;
  let closedTabs: string[] = [];
  let hiddenOverviewTagsNow: string[] = [];
  let propertySaveFailed = false;
  let propertiesLoaded = false;
  let latestPropertySave: Promise<void> = Promise.resolve();

  // ---------------------------------------------------------------- signals
  const [ready, setReady] = createSignal(false);
  const [notes, setNotesSignal] = createSignal<Note[]>([]);
  const [saveStatus, setSaveStatus] = createSignal("Saved locally");
  const [message, setMessage] = createSignal("");
  const [form, setForm] = createSignal<Form | null>(null);
  const [markdownPreview, setMarkdownPreview] = createSignal(false);
  const [paletteOpen, setPaletteOpen] = createSignal(false);
  const [paletteQuery, setPaletteQuery] = createSignal("");
  const [filter, setFilter] = createSignal("");
  const [syncing, setSyncing] = createSignal(false);
  const [settingsOpen, setSettingsOpen] = createSignal(false);
  const [settingsSection, setSettingsSection] = createSignal<SettingsSection>(
    defaultSettingsSection,
  );
  const [libraryMode, setLibraryMode] = createSignal<LibraryMode>("closed");
  const [copiedTag, setCopiedTag] = createSignal<SidebarTag | null>(null);
  const [editingTag, setEditingTag] = createSignal<string | null>(null);
  const [editingThemeSpaceId, setEditingThemeSpaceId] = createSignal<
    string | null
  >(null);
  const [hiddenOverviewTags, setHiddenOverviewTagsSignal] = createSignal(
    hiddenOverviewTagsNow,
  );
  const [sidebarMode, setSidebarModeSignal] = createSignal<SidebarMode>(
    readPreference(sidebarModeKey) === "compact"
      ? "compact"
      : "expanded",
  );
  const [sidebarCollapsed, setSidebarCollapsedSignal] = createSignal(
    readPreference(
      sidebarCollapsedKey
    ) === true ||
      readPreference(
        sidebarCollapsedKey
      ) === "true",
  );
  const [collapsedStyle, setCollapsedStyleSignal] =
    createSignal<SidebarCollapsedStyle>(
      readPreference(
        sidebarCollapsedStyleKey
      ) === "hidden"
        ? "hidden"
        : "rail",
    );
  const [tabLayout, setTabLayoutSignal] = createSignal<TabLayout>(
    readPreference(tabLayoutKey) === "horizontal"
      ? "horizontal"
      : "vertical",
  );
  const [sidebarWidth, setSidebarWidthSignal] = createSignal(
    loadSidebarWidth(),
  );
  const keybindingState = createKeybindingOverrides();

  // An edit replaces one note: patch a copy of the last map instead of
  // indexing every note again.
  let byIdSource: readonly Note[] = [];
  const notesById = createMemo<Map<string, Note>>((previous) => {
    const list = notes();
    const source = byIdSource;
    byIdSource = list;
    if (previous && source.length === list.length) {
      const next = new Map(previous);
      let index = 0;
      for (; index < list.length; index++) {
        const item = list[index]!;
        if (item === source[index]) continue;
        if (item.id !== source[index]!.id) break;
        next.set(item.id, item);
      }
      if (index === list.length) return next;
    }
    return new Map(list.map((item) => [item.id, item]));
  });

  // ----------------------------------------------------------------- spaces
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

  let spacesNow: SpacesState = createDefaultSpaces();
  let spacesLoaded = false;
  const [spacesState, setSpacesSignal] = createSignal(spacesNow);
  const spaces = createMemo(() => spacesState().spaces);
  const activeSpace = createMemo(() => activeSpaceOf(spacesState()));
  const appearance = createMemo<Appearance>(() => {
    const mode = activeSpace().look.appearance;
    if (mode === "light" || mode === "dark") return mode;
    if (mode === "auto") return systemAppearance();
    return globalAppearance();
  });
  createEffect(
    () => appearance(),
    (value) => applyAppearance(value),
  );
  // The open canvas: its live API, pending edits, theme flip, import and export.
  const canvasSession = createCanvasSession({
    latestNotes: () => notesNow,
    activeNoteId: () => activeNoteIdNow(),
    appearance,
    ready,
    update,
    commit,
    keepTab,
    open,
    settingsOpen: () => settingsOpen(),
    setMessage,
    buildNote,
    convertElements: convertToExcalidrawElements,
  });
  const {
    canvasApi,
    canvasAppearance,
    toggleCanvasTheme,
    setCanvasApi,
    onCanvasChange,
    flushCanvasChanges,
    getActiveScene,
    reloadCanvas,
    exportNote,
    openImport,
    importFile,
  } = canvasSession;
  // The Library drawer has its own theme, separate from every space's.
  const [libraryTint, setLibraryTintSignal] = createSignal<SpaceCustomTheme>(
    parseCustomTheme(readPreference("libraryTheme")) ??
      defaultLibraryTint(),
  );
  const setLibraryTint = (tint: SpaceCustomTheme) => {
    setLibraryTintSignal(tint);
    writePreference("libraryTheme", tint);
  };
  const setAppearance = (value: Appearance) => {
    setGlobalAppearance(value);
    const current = activeSpace();
    if (current.look.appearance) {
      editSpace(current.id, { look: withLookAppearance(current.look, value) });
    }
  };
  const active = createMemo<TabKey | null>(() => activeSpace().active);
  const activeNote = createMemo(() => {
    const ref = parseTabKey(active());
    return ref?.type === "note" ? notesById().get(ref.id) : undefined;
  });
  const showingActivity = createMemo(() => active() === activityTabKey);

  // Claude's chat, its docked/full screen panel, and the AI index.
  const chat = createChat({
    latestNotes: () => notesNow,
    activeNoteId: () => activeNoteIdNow(),
    activeSpace: () => activeSpaceOf(spacesNow),
    active,
    settingsOpen,
    settingsSection,
    filter,
    flushCanvas: flushCanvasChanges,
    open,
    closeTab,
    commands: () => commandService.service,
    turn: (chatId) => services.agent?.turn(chatId),
    logIndex: (entry) => indexer.logIndex(entry),
  });
  const indexer = createIndexer({
    latestNotes: () => notesNow,
    notes,
    ready,
    syncing,
    locked: () => syncLock,
    commit,
    flushCanvas: flushCanvasChanges,
    setMessage,
  });
  const { claudeTabTitle } = chat;
  const emptyTabView = () => null;
  /** Resolve a TabKey to its rendered Tab, or undefined if missing. */
  const tabOf = (key: TabKey): Tab | undefined => {
    const ref = parseTabKey(key);
    if (!ref) return undefined;
    if (ref.type === "note") {
      const note = notesById().get(ref.id);
      if (!note) return undefined;
      return {
        key,
        ref,
        title: noteTitle(note),
        icon: specOf(note)?.icon ?? FileText,
        view: emptyTabView,
      };
    }
    const spec = points.pages.items().find((page) => page.id === ref.id);
    if (!spec) return undefined;
    const title =
      ref.id === claudePageId
        ? claudeTabTitle() ?? spec.title(ref.state)
        : spec.title(ref.state);
    return {
      key,
      ref,
      title,
      icon: spec.icon,
      view: (props) => spec.view({ state: ref.state, active: props.active }),
    };
  };
  const activeTab = createMemo(() => {
    const key = active();
    return key ? tabOf(key) : undefined;
  });
  const previewTabId = createMemo<TabKey | null>(() => {
    const space = activeSpace();
    return space.preview && !space.tabs.includes(space.preview)
      ? space.preview
      : null;
  });
  const toTabs = (keys: readonly TabKey[]) => keys.flatMap((key) => tabOf(key) ?? []);
  const tabs = createMemo(() => toTabs(spaceTabKeys(activeSpace())));
  const pinnedTabs = createMemo(() => toTabs(activeSpace().pinned));
  const essentials = createMemo(() => toTabs(spacesState().essentials));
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

  // ---------------------------------------------------- reload persistence
  // UI state that is not on disk survives a page reload through the session.
  // Restored once the notes and spaces have loaded, so loading the active
  // note does not reset it.
  const sessionSignals = {
    markdownPreview: [markdownPreview, setMarkdownPreview],
    paletteOpen: [paletteOpen, setPaletteOpen],
    paletteQuery: [paletteQuery, setPaletteQuery],
    filter: [filter, setFilter],
    showClaude: [chat.claudeDocked, chat.setClaudeDocked],
    drafts: [chat.drafts, chat.setDrafts],
    settingsOpen: [settingsOpen, setSettingsOpen],
    settingsSection: [settingsSection, setSettingsSection],
    libraryMode: [libraryMode, setLibraryMode],
    editingTag: [editingTag, setEditingTag],
  } as const;
  const restoreSession = () => {
    for (const [name, [, set]] of Object.entries(sessionSignals)) {
      const value = restoredFromSession(name);
      if (value !== undefined) (set as (value: unknown) => void)(() => value);
    }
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
    // Only save from here on; before this the signals still hold defaults.
    for (const [name, [get]] of Object.entries(sessionSignals)) {
      persistInSession(name, get);
    }
    persistInSession("histories", () => Object.fromEntries(histories));
  };
  const canGoForward = createMemo(() => historyCanGoForward(historyEntry()));

  function onActiveChanged(key: TabKey | null) {
    setCanvasApi(null);
    setMarkdownPreview(false);
    const ref = parseTabKey(key);
    if (ref?.type === "note") recordOpened(ref.id);
  }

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
    flushCanvasChanges();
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
      setSettingsOpen(false);
      onActiveChanged(after);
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
      : notesById().has(ref.id);
  };
  const toTabKey = (id: string | null): TabKey | null =>
    id === null ? null : parseTabKey(id) ? id : noteTab(id);

  // ------------------------------------------------------------------ notes
  function setNotesNow(next: Note[], sameIds = false) {
    const prev = notesNow;
    notesNow = next;
    setNotesSignal(next);
    if (loaded && !sameIds) {
      // Only prune spaces when note ids may have been removed (not on edits).
      const removed =
        next.length < prev.length ||
        (prev.length > 0 &&
          next.length === prev.length &&
          prev.some((item, i) => next[i]?.id !== item.id));
      if (removed) pruneMissingNotes(next);
    }
  }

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

  const positions = createNotePositions();

  // Failed writes stay queued and are retried with the next save.
  const saveQueue = createSaveQueue({
    saveChanges: (changes) => nox.saveChanges(changes),
    latest: (id) => positions.find(notesNow, id),
    prepare: async () => {
      await latestPropertySave;
      // Retry a failed property config first; the notes depend on it.
      if (propertySaveFailed) await persistPropertyConfig();
      if (propertySaveFailed)
        throw new Error("Could not save property definitions.");
    },
    onStatus: setSaveStatus,
    onSaved: (ids) => events.emit("notes.saved", { ids }),
    onError: (error) => setMessage(String(error)),
  });

  function commit(next: Note[]) {
    if (syncLock) return;
    const changed = changedNoteIds(notesNow, next);
    setNotesNow(next);
    saveQueue.change(changed);
  }

  function keepTab(key: TabKey) {
    mutateSpace((space) => keepInSpace(space, key));
  }

  function update(id: string, change: (note: Note) => Note) {
    if (syncLock) return;
    const index = positions.indexOf(notesNow, id);
    if (index < 0) return;
    const item = notesNow[index]!;
    const changed = change(item);
    if (changed === item) return;
    // One note changed: no need to compare the whole list.
    const next = notesNow.slice();
    next[index] = touched(changed);
    positions.carry(next);
    setNotesNow(next, true);
    saveQueue.change([id]);
    keepTab(noteTab(id));
  }

  function open(id: string | null, element?: string, keep = false) {
    setSettingsOpen(false);
    canvasSession.expectFocus(element ?? null);
    const key = toTabKey(id);
    mutateSpace((space) => {
      if (key && spacesNow.essentials.includes(key))
        return space.active === key ? space : { ...space, active: key };
      return openInSpace(space, key, keep);
    });
    canvasSession.focusLive();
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
    ask({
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

  // ---------------------------------------------------------------- sidebar
  const setSidebarMode = (mode: SidebarMode) => {
    setSidebarModeSignal(mode);
    writePreference(sidebarModeKey, mode);
  };
  const toggleSidebar = () => {
    if (sidebarMode() === "compact") {
      setSidebarMode("expanded");
      if (sidebarCollapsed()) setSidebarCollapsed(false);
    } else {
      setSidebarMode("compact");
    }
  };
  const setSidebarCollapsed = (collapsed: boolean) => {
    setSidebarCollapsedSignal(collapsed);
    writePreference(sidebarCollapsedKey, collapsed);
  };
  const toggleSidebarCollapsed = () => {
    if (sidebarMode() === "compact") {
      setSidebarMode("expanded");
      setSidebarCollapsed(false);
      return;
    }
    setSidebarCollapsed(!sidebarCollapsed());
  };
  const setCollapsedStyle = (style: SidebarCollapsedStyle) => {
    setCollapsedStyleSignal(style);
    writePreference(
      sidebarCollapsedStyleKey,
      style
    );
  };
  const toggleCollapsedStyle = () =>
    setCollapsedStyle(collapsedStyle() === "rail" ? "hidden" : "rail");
  const setTabLayout = (layout: TabLayout) => {
    setTabLayoutSignal(layout);
    writePreference(tabLayoutKey, layout);
  };
  const toggleTabLayout = () =>
    setTabLayout(tabLayout() === "horizontal" ? "vertical" : "horizontal");
  let sidebarWidthTimer: ReturnType<typeof setTimeout> | undefined;
  const setSidebarWidth = (width: number) => {
    const value = clampSidebarWidth(width);
    setSidebarWidthSignal(value);
    clearTimeout(sidebarWidthTimer);
    sidebarWidthTimer = setTimeout(() => {
      sidebarWidthTimer = undefined;
      writePreference(sidebarWidthKey, value);
    }, 200);
  };

  // ------------------------------------------------------------- properties
  const [savedProperties, setSavedProperties] = createSignal<readonly SavedProperty[]>(
    [],
    { ownedWrite: true },
  );
  const [customTypes, setCustomTypes] = createSignal<readonly CustomPropertyType[]>([], {
    ownedWrite: true,
  });
  const propertyCatalog = createPropertyCatalog({
    saved: savedProperties,
    customTypes,
    save: saveProperties,
    locked: () => !loaded || syncLock,
    notes: () => notesNow,
    commit,
    noteLabel: noteTitle,
    // Tag values are names, so a tag option's ID is its name.
    optionId: (property, label) => (property.id === "tags" ? label : crypto.randomUUID()),
  });

  // ------------------------------------------------------------------- tags
  const sameTag = (a: SidebarTag, b: SidebarTag) =>
    a.name === b.name && a.color === b.color && a.icon === b.icon;
  let tagsSource: readonly Note[] = [];
  let tagsFrom: readonly unknown[] = [];
  const tagOptions = createMemo<SidebarTag[]>((prev) => {
    const list = notes();
    const options = tagOptionsOf(propertyCatalog.get("tags")?.property);
    const source = tagsSource;
    const from = tagsFrom;
    tagsSource = list;
    tagsFrom = options;
    // Typing in a note leaves every note's tags as they were.
    if (
      prev &&
      (options === from || (options.length === 0 && from.length === 0)) &&
      source.length === list.length &&
      list.every(
        (item, index) =>
          item === source[index] || item.properties.tags === source[index]!.properties.tags,
      )
    ) {
      return prev;
    }
    const next = sidebarTags(list, options);
    if (
      prev &&
      prev.length === next.length &&
      prev.every((item, i) => sameTag(item, next[i]!))
    ) {
      return prev;
    }
    return next;
  });
  const tagOptionsByName = createMemo(
    () => new Map(tagOptions().map((item) => [normalizeTag(item.name), item])),
  );
  /** One-time library migrations, listed in the property config. */
  const magicTagsMigration = "magic-tags-to-properties";
  const flatAITagsMigration = "split-nested-ai-tags";
  let migratedNow = new Set<string>();
  function propertyConfig(properties = savedProperties()): PropertyConfig {
    return {
      version: 3,
      properties: [...properties],
      customTypes: [...customTypes()],
      hiddenOverviewTags: hiddenOverviewTagsNow,
      migrated: [...migratedNow],
    };
  }
  function persistPropertyConfig(properties = savedProperties()) {
    if (!propertiesLoaded) return latestPropertySave;
    const snapshot = propertyConfig(properties);
    latestPropertySave = latestPropertySave
      .then(() => nox.savePropertyConfig(snapshot))
      .then(() => {
        propertySaveFailed = false;
        events.emit("notes.saved", { ids: [] });
      })
      .catch((error) => {
        propertySaveFailed = true;
        setMessage(`Could not save properties. ${readableError(error)}`);
      });
    return latestPropertySave;
  }

  /** The saved properties and custom types of a file, checked against the registered types. */
  function loadStoredProperties(config: StoredPropertyConfig) {
    const custom = config.customTypes.flatMap((stored): CustomPropertyType[] => {
      const base = propertyCatalog.parseType(stored.base);
      return base ? [{ ...stored, base }] : [];
    });
    // Register custom types first so properties referencing `custom:*` validate against them.
    setCustomTypes(custom);
    flush();
    const saved = config.properties.flatMap((stored): SavedProperty[] => {
      const type = propertyCatalog.parseType(stored.type);
      if (!type) {
        console.warn(`Ignoring property “${stored.name}”: its type settings are invalid.`);
        return [];
      }
      return [{ ...stored, type }];
    });
    setSavedProperties(saved);
    flush();
  }

  async function loadLibraryNotes(raw: string | null, rawNotes: Note[]) {
    let loadedFile: ReturnType<typeof migratePropertiesFile> | undefined;
    if (raw !== null) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new Error("Unrecognized library properties format.");
      }
      loadedFile = migratePropertiesFile(parsed);
    }
    const { config, legacy } = loadedFile ?? { config: emptyPropertyConfig, legacy: false };
    hiddenOverviewTagsNow = parseHiddenOverviewTags(config.hiddenOverviewTags);
    loadStoredProperties(config);
    const migrations = new Set([...(config.migrated ?? []), magicTagsMigration]);
    const changes: PropertyMigration["notes"] = [];
    let items = rawNotes;
    if (!migrations.has(flatAITagsMigration)) {
      items = rawNotes.map((note) => {
        const next = migrateNestedAITags(note);
        if (next !== note) {
          changes.push({
            id: note.id,
            kind: String(note.properties.kind),
            previousProperties: note.properties,
            properties: next.properties,
          });
        }
        return next;
      });
      migrations.add(flatAITagsMigration);
    }
    if (raw === null || legacy || !config.migrated?.includes(flatAITagsMigration)) {
      await nox.migrateProperties({
        config: { ...config, migrated: [...migrations] },
        notes: changes,
      });
    }
    migratedNow = migrations;
    setHiddenOverviewTagsSignal(hiddenOverviewTagsNow);
    return parseNotes(items);
  }

  function saveProperties(next: SavedProperty[]) {
    setSavedProperties(next);
    // The signal still holds the previous definitions until Solid flushes.
    void persistPropertyConfig(next);
  }

  const noteService = createNoteService({
    notes,
    byId: notesById,
    latest: () => notesNow,
    commit,
    remove: (id, opts) => (opts?.ask ? deleteNote(id) : removeById(id)),
    catalog: propertyCatalog,
    saved: savesSettled,
  });

  function removeById(id: string) {
    const target = positions.find(notesNow, id);
    if (target) removeNoteLocally(target);
  }

  const properties = propertyActions({
    catalog: propertyCatalog,
    locked: () => !loaded || syncLock,
    notes: () => notesNow,
    update,
    error: setMessage,
  });

  const showingOverview = () =>
    !settingsOpen() && !showingActivity() && !activeNote();
  const overviewResults = createMemo<
    { note: Note; match?: SearchPart }[]
  >((prev) => {
    // Pause re-searching and thumbnail exports while Overview is hidden (e.g.
    // during canvas editing); keep the initial build so idle preloading works.
    if (!showingOverview() && prev) return prev;
    openedBucketSignal();
    today();
    return searchNotes(notes(), filter(), propertyCatalog);
  });
  function setHiddenOverviewTags(tags: string[]) {
    hiddenOverviewTagsNow = tags;
    setHiddenOverviewTagsSignal(tags);
    void persistPropertyConfig();
  }

  function ask(value: Form) {
    setForm(value);
  }
  const closeForm = () => setForm(null);

  /** Replaces the tags property's options. Tag looks live only there. */
  function writeTagOptions(change: (property: Property) => Property) {
    const property = propertyCatalog.get("tags")?.property;
    if (property) properties.saveProperty(change(property));
  }

  function promptAddTag() {
    ask({
      title: "Add tag",
      label: "Tag name",
      detail: "Use a slash to nest tags, as in projects/alpha.",
      value: "",
      confirm: (value) => {
        if (value.includes(",")) throw new Error("Enter one tag name.");
        addTag(value);
      },
    });
  }

  function addTag(value: string, look?: TagAppearance) {
    const [tag] = parseTags(value);
    if (!tag) throw new Error("Enter a tag name.");
    if (tagOptions().some((item) => item.name.toLowerCase() === tag.toLowerCase()))
      throw new Error("This tag already exists.");
    writeTagOptions((def) => withTagOption(def, tag, look));
  }

  function deleteTag(tag: string) {
    const key = tag.toLowerCase();
    const count = notesNow.filter((item) => hasTag(item, tag)).length;
    ask({
      title: "Delete tag",
      label: "",
      value: "",
      detail: count
        ? `Remove “${tag}” from the sidebar and ${count} ${
            count === 1 ? "note" : "notes"
          }? Your notes stay in the library.`
        : `Remove “${tag}” from the sidebar?`,
      confirmLabel: "Delete tag",
      destructive: true,
      confirm: () => {
        if (count) {
          const modified = Date.now();
          commit(
            notesNow.map((item) =>
              hasTag(item, tag)
                ? touched(
                    withTags(
                      item,
                      readTags(item).filter(
                        (value) => value.toLowerCase() !== key,
                      ),
                    ),
                    modified,
                  )
                : item,
            ),
          );
        }
        writeTagOptions((def) => withoutTagOption(def, tag));
        if (editingTag()?.toLowerCase() === key) setEditingTag(null);
        if (filter().toLowerCase() === `#${key}`) setFilter("");
      },
    });
  }

  /** Renames a tag on every note and the sidebar, keeping its look. Returns the new name. */
  function renameTagTo(tag: string, value: string) {
    const existing = tagOptions().find(
      (item) => item.name.toLowerCase() === tag.toLowerCase(),
    );
    if (!existing) throw new Error(`No tag named “${tag}”.`);
    tag = existing.name;
    const [next] = parseTags(value);
    if (!next) throw new Error("Enter a tag name.");
    if (value.includes(",")) throw new Error("Enter one tag name.");
    const key = tag.toLowerCase();
    const nextKey = next.toLowerCase();
    if (nextKey === key) return tag;
    if (tagOptions().some((item) => item.name.toLowerCase() === nextKey))
      throw new Error(`A tag named “${next}” already exists.`);
    if (notesNow.some((item) => hasTag(item, tag))) {
      const modified = Date.now();
      commit(
        notesNow.map((item) =>
          hasTag(item, tag)
            ? touched(
                withTags(
                  item,
                  readTags(item).map((value) =>
                    value.toLowerCase() === key ? next : value,
                  ),
                ),
                modified,
              )
            : item,
        ),
      );
    }
    // The option moves to the new name with its look, so a default color stays put.
    const oldTag = normalizeTag(tag);
    const newTag = normalizeTag(next);
    writeTagOptions((def) => withRenamedTagOption(def, tag, next));
    const hidden = hiddenOverviewTagsNow;
    if (hidden.includes(oldTag))
      setHiddenOverviewTags(
        hidden.map((item) => (item === oldTag ? newTag : item)),
      );
    if (editingTag()?.toLowerCase() === key) setEditingTag(next);
    if (filter().toLowerCase() === `#${key}`) setFilter(`#${next}`);
    return next;
  }

  /** Asks for a new name; renames the tag on every note and keeps its look. */
  function renameTag(tag: string, onRenamed?: (tag: string) => void) {
    if (!tagOptionsByName().has(normalizeTag(tag))) return;
    ask({
      title: "Rename tag",
      label: "New tag name",
      detail:
        "This changes the tag in the sidebar and on every note that uses it.",
      value: tag,
      confirmLabel: "Rename",
      confirm: (value) => {
        const next = renameTagTo(tag, value);
        if (next !== tag) onRenamed?.(next);
      },
    });
  }

  function editTag(id: string, tag: string, remove: boolean | "toggle") {
    const key = normalizeTag(tag);
    update(id, (item) => {
      const current = readTags(item);
      const has = hasTag(item, tag);
      if (remove !== "toggle" && remove !== has) return item;
      const next = has
        ? current.filter((value) => normalizeTag(value) !== key)
        : [...current, tag];
      return withTags(item, next);
    });
  }

  function toggleTag(id: string, tag: string) {
    editTag(id, tag, "toggle");
  }

  function tagNote(id: string, tag: string) {
    editTag(id, tag, false);
  }

  function create(kind: NoteKind) {
    if (!ready()) return;
    const created = buildNote(kind);
    if (isKind(created, "interactive")) {
      trustSource(
        created.id,
        created.source,
        prop(created, "interactive:permissions"),
      );
    }
    commit([created, ...notesNow]);
    open(created.id);
  }

  /** The properties a note made from a template copies: editable ones, minus the AI index and widget state. */
  const copiesFromTemplate = (id: string) =>
    defaultCopiesProperty(propertyCatalog.get(id)) &&
    !aiPropertyKeys.includes(id) &&
    !isStatePropertyId(id);

  /** A new note with a copy of a template note's content. */
  function createFromTemplate(templateId: string) {
    if (!ready()) return;
    const template = notesNow.find((item) => item.id === templateId);
    if (!template) return;
    const kind = prop(template, "kind");
    const spec = kindSpec(kind);
    const now = Date.now();
    const copy = noteFromTemplate(template, {
      newId: newNoteId(),
      copy: (data) => copyNoteData(template, data),
      copiesProperty: copiesFromTemplate,
    });
    // The rule copies editable properties only: the new note's own are set here.
    const created = {
      ...copy,
      properties: {
        ...copy.properties,
        title: spec?.untitled ?? "Untitled",
        kind: kind ?? "",
        created: now,
        modified: now,
      },
    };
    void copyApprovals(template, created);
    commit([created, ...notesNow]);
    open(created.id);
  }

  const renameNote = (id: string, title: string) =>
    update(id, (item) => withProp(item, "title", title));

  // ---------------------------------------------------------------- deleting
  function removeNoteLocally(target: Note) {
    const key = noteTab(target.id);
    if (
      activeNow() === key ||
      activeSpaceOf(spacesNow).tabs.includes(key)
    )
      closeTab(key);
    commit(notesNow.filter((item) => item.id !== target.id));
  }

  /** Asks first; deletes every note carrying `tag` from this device. */
  function deleteNotesWithTag(tag: string) {
    const targets = notesNow.filter((item) => hasTag(item, tag));
    if (!targets.length) return;
    const count = targets.length;
    // Notes a sync source brings back; each source words its own notice.
    const notices = points.syncLinks
      .items()
      .flatMap((link) => {
        const returning = targets.filter((item) => item.properties[link.linkProperty]).length;
        return returning && link.returnsOnSync ? [link.returnsOnSync(returning)] : [];
      })
      .join("");
    ask({
      title: count === 1 ? "Delete tagged note" : "Delete tagged notes",
      label: "",
      value: "",
      detail:
        `Delete ${count} ${
          count === 1 ? "note" : "notes"
        } tagged “${tag}” from this device?` +
        notices,
      confirmLabel: count === 1 ? "Delete note" : `Delete ${count} notes`,
      destructive: true,
      confirm: () => {
        const ids = new Set(targets.map((item) => item.id));
        const tabs = activeSpaceOf(spacesNow).tabs;
        for (const id of ids) {
          const key = noteTab(id);
          if (activeNow() === key || tabs.includes(key)) closeTab(key);
        }
        commit(notesNow.filter((item) => !ids.has(item.id)));
      },
    });
  }

  /** Asks first; deletes every untitled note without content from this device. */
  function deleteEmptyNotes() {
    // Notes a sync source brings back on the next sync stay.
    const returning = points.syncLinks.items().filter((link) => link.returnsOnSync);
    const targets = notesNow.filter(
      (item) =>
        isEmptyNote(item) && !returning.some((link) => item.properties[link.linkProperty]),
    );
    if (!targets.length) {
      setMessage("No empty notes.");
      return;
    }
    const count = targets.length;
    ask({
      title: count === 1 ? "Delete empty note" : "Delete empty notes",
      label: "",
      value: "",
      detail: `Delete ${count} untitled ${
        count === 1 ? "note" : "notes"
      } without content from this device?`,
      confirmLabel: count === 1 ? "Delete note" : `Delete ${count} notes`,
      destructive: true,
      confirm: () => {
        const ids = new Set(targets.map((item) => item.id));
        const tabs = activeSpaceOf(spacesNow).tabs;
        for (const id of ids) {
          const key = noteTab(id);
          if (activeNow() === key || tabs.includes(key)) closeTab(key);
        }
        commit(notesNow.filter((item) => !ids.has(item.id)));
      },
    });
  }

  function deleteNote(id: string) {
    const target = notesNow.find((item) => item.id === id);
    if (!target) return;
    if (points.noteDeleters.items().some((deleter) => deleter(target))) return;
    ask({
      title: "Delete note",
      label: "",
      value: "",
      detail: `Delete “${noteTitle(target)}” from this device?`,
      confirmLabel: "Delete note",
      destructive: true,
      confirm: () => removeNoteLocally(target),
    });
  }

  function createTagged(
    tags: readonly string[],
    place: string,
    initial?: PropertyValues,
  ) {
    if (!ready()) return;
    ask({
      title: `New canvas in ${place}`,
      label: "Canvas title",
      confirmLabel: "Create canvas",
      value: "Untitled canvas",
      confirm: (value) => {
        const title = value.trim() || "Untitled canvas";
        const base = buildNote("canvas", { properties: { ...initial, title } });
        const created = withTags(base, [
          ...new Set([...readTags(base), ...tags]),
        ]);
        commit([created, ...notesNow]);
        open(created.id, undefined, true);
      },
    });
  }

  function openSettings(section?: SettingsSection) {
    // Without a section, reopen the one last shown.
    if (section) setSettingsSection(section);
    setSettingsOpen(true);
  }
  function closeSettings() {
    setSettingsOpen(false);
    if (libraryMode() === "settings") setLibraryMode("closed");
  }

  const showActivity = () => open(activityTabKey, undefined, true);

  createEffect(
    () => {
      const note = activeNote();
      return note && noteTitle(note);
    },
    (title) => {
      document.title = [title, appTitle].filter(Boolean).join(" — ");
    },
  );

  // ------------------------------------------------- library operations
  /** Writes every pending note, space and tag save; throws if a note save still fails. */
  async function writePendingSaves() {
    // The save queue writes notes in order and keeps failed ones to retry.
    if (spacesTimer !== undefined) {
      clearTimeout(spacesTimer);
      spacesTimer = undefined;
      void persistSpaces();
    }
    await Promise.all([latestSpacesSave, latestPropertySave]);
    if (propertySaveFailed) await nox.savePropertyConfig(propertyConfig());
    propertySaveFailed = false;
    await saveQueue.flush();
  }

  /**
   * Runs `task` (a sync, say) with editing paused: closes the open note, writes
   * pending saves, and locks the library until it finishes. Resolves to
   * undefined without running it while another operation is in progress.
   */
  async function withLibraryLock<T>(
    task: () => Promise<T>,
  ): Promise<T | undefined> {
    if (!ready() || syncLock) return undefined;
    if (chat.running() !== null || indexer.busy() || canvasSession.importing()) {
      setMessage("Wait for the current operation to finish first.");
      return undefined;
    }
    flushCanvasChanges();
    syncLock = true;
    setSyncing(true);
    open(null);
    setMessage("");
    try {
      await writePendingSaves();
      return await task();
    } finally {
      syncLock = false;
      setSyncing(false);
    }
  }

  /** Reads notes, spaces and tags from disk again, after something rewrote the files. */
  async function reloadLibrary() {
    try {
      const [reloadedNotes, reloadedSpaces, reloadedProperties] =
        await Promise.all([
          nox.load(),
          nox.loadSpaces(),
          nox.loadPropertyConfig(),
        ]);
      if (reloadedSpaces !== null && reloadedSpaces.spaces.length > 0) {
        spacesNow = reloadedSpaces;
        setSpacesSignal(reloadedSpaces);
      }
      setNotesNow(await loadLibraryNotes(reloadedProperties, reloadedNotes));
      saveQueue.reset();
      setSaveStatus("Saved locally");
      events.emit("library.loaded", {});
    } catch (error) {
      setReady(false);
      setMessage(`Notes could not be reloaded. ${readableError(error)}`);
      throw error;
    }
  }

  /** Waits for pending note saves; false when the last one failed. */
  async function savesSettled() {
    return saveQueue.settled();
  }

  /** Saves pending edits, then moves the library to a folder the user picks. */
  async function changeLibraryFolder() {
    if (!ready() || syncLock) return null;
    if (chat.running() !== null || indexer.busy() || canvasSession.importing()) {
      setMessage(
        "Wait for the current operation to finish before moving notes.",
      );
      return null;
    }
    flushCanvasChanges();
    syncLock = true;
    try {
      await writePendingSaves();
      const change = await nox.chooseLibraryFolder();
      if (change.canceled) return null;
      if (change.result === "opened") {
        // A different library: start over from its files.
        location.reload();
      } else if (change.result === "moved") {
        setMessage(`Notes moved to ${change.path}.`);
      }
      return change.path;
    } catch (error) {
      throw new Error(readableError(error));
    } finally {
      syncLock = false;
    }
  }

  /** Migrates every note file in the library to the latest format on disk. */
  async function migrateNotes() {
    try {
      const result = await withLibraryLock(async () => {
        const summary = await nox.migrateNotes();
        if (summary.migrated > 0) await reloadLibrary();
        return summary;
      });
      if (!result) return;
      if (result.failed > 0) {
        setMessage(
          `Migrated ${noteCountLabel(result.migrated)}; ${noteCountLabel(result.failed)} could not be rewritten.`,
        );
      } else if (result.migrated > 0) {
        setMessage(
          `Migrated ${noteCountLabel(result.migrated)} to the latest format.`,
        );
      } else {
        setMessage(
          `All ${noteCountLabel(result.total)} are already in the latest format.`,
        );
      }
    } catch (error) {
      setMessage(`Could not migrate notes. ${readableError(error)}`);
    }
  }

  // ------------------------------------------------------- store assembly
  const commandService = createCommandService({
    overrides: keybindingState.overrides,
    syncing,
    setPaletteOpen,
    showMessage: setMessage,
    evaluateWhen: options.evaluateWhen ?? ((expression) => !expression?.trim()),
  });

  const openThemeEditor = (spaceId?: string) => {
    const target = spaceId ?? activeSpace().id;
    if (target !== libraryThemeId && target !== activeSpace().id)
      switchSpace(target);
    setEditingThemeSpaceId(target);
  };

  const spacesService: SpacesService = {
    state: spacesState,
    active: activeSpace,
    activeTab,
    tabs,
    pinned: pinnedTabs,
    essentials,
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

  const uiService: UiService = {
    ask,
    message: setMessage,
    openSettings,
    closeSettings,
    settingsOpen,
  };

  const libraryService: LibraryService = {
    ready,
    busy: syncing,
    withLock: withLibraryLock,
    reload: reloadLibrary,
  };

  const sidebarService: SidebarService = {
    toggleCompact: toggleSidebar,
    collapsed: sidebarCollapsed,
    toggleCollapsed: toggleSidebarCollapsed,
    collapsedStyle,
    toggleCollapsedStyle,
    tabLayout,
    toggleTabLayout,
    openThemeEditor,
    newSpace: () => addSpace(),
  };

  const services: CoreServices = {
    notes: noteService,
    properties: propertyCatalog,
    spaces: spacesService,
    commands: commandService.service,
    ui: uiService,
    library: libraryService,
    canvas: canvasSession.service,
    sidebar: sidebarService,
  };

  const store: AppStore = {
    extensionHost,
    services,
    appearance,
    setAppearance,
    canvasAppearance,
    toggleCanvasTheme,
    libraryTint,
    setLibraryTint,
    branch: appBranch,

    ready,
    notes,
    notesById,
    latestNotes: () => notesNow,
    commit,
    update,
    create,
    createFromTemplate,
    renameNote,
    deleteNote,
    deleteNotesWithTag,
    deleteEmptyNotes,
    toggleTag,
    tagNote,
    exportNote,
    openImport,
    importFile,
    saveStatus,
    lastOpened: lastOpenedSignal,
    openedBucket: openedBucketSignal,
    today,

    spacesState,
    spaces,
    activeSpace,
    switchSpace,
    switchSpaceBy,
    addSpace,
    editSpace,
    editingThemeSpaceId,
    openThemeEditor,
    closeThemeEditor: () => setEditingThemeSpaceId(null),
    deleteSpace,
    moveSpace,
    moveTabToSpace,
    moveTabBetweenSpaces,
    essentials,
    toggleEssential,
    pinnedTabs,
    togglePin,
    tabs,
    tabOf,
    activeTab,
    previewTabId,
    active,
    activeNote,
    showingActivity,
    open,
    keepTab,
    closeTab,
    moveTab,
    reopenTab,
    canGoBack,
    canGoForward,
    goBack: () => goTo(-1),
    goForward: () => goTo(1),
    savedQueries,
    setSavedQueries,

    sidebarMode,
    setSidebarMode,
    toggleSidebar,
    sidebarCollapsed,
    setSidebarCollapsed,
    toggleSidebarCollapsed,
    collapsedStyle,
    setCollapsedStyle,
    toggleCollapsedStyle,
    tabLayout,
    setTabLayout,
    toggleTabLayout,
    sidebarWidth,
    setSidebarWidth,
    libraryMode,
    setLibraryMode,
    keybindings: keybindingState.overrides,
    setKeybinding: keybindingState.set,
    resetKeybinding: keybindingState.reset,
    resetAllKeybindings: keybindingState.resetAll,
    keybindingCustomized: keybindingState.isCustomized,

    ...properties,
    properties: propertyCatalog,
    tagOptions,
    tagOptionsByName,
    promptAddTag,
    deleteTag,
    renameTag,
    renameTagTo,
    addTag,
    copiedTag,
    setCopiedTag,
    editingTag,
    setEditingTag,
    hiddenOverviewTags,
    setHiddenOverviewTags,
    tagIconNames: iconPalette,

    filter,
    setFilter,
    overviewResults,

    markdownPreview,
    setMarkdownPreview,
    canvasApi,
    setCanvasApi,
    onCanvasChange,
    flushCanvasChanges,
    focusPendingElement: canvasSession.focus,
    getActiveScene,
    reloadCanvas,

    paletteOpen,
    setPaletteOpen,
    paletteQuery,
    setPaletteQuery,
    commands: commandService.service,
    agentHost: {
      activeId: activeNoteIdNow,
      spaces: () => spacesNow,
      api: canvasSession.liveApi,
      waitForCanvas: canvasSession.waitForCanvas,
      afterTurn: chat.afterTurn,
      settingsOpen: () => settingsOpen(),
      hiddenTags: () => hiddenOverviewTagsNow,
      touchNote: chat.touchNote,
    },

    showClaude: chat.showClaude,
    setShowClaude: chat.setShowClaude,
    claudeFullscreen: chat.claudeFullscreen,
    setClaudeFullscreen: chat.setClaudeFullscreen,
    chatId: chat.chatId,
    chatConversation: chat.chatConversation,
    openLibraryChat: chat.openLibraryChat,
    drafts: chat.drafts,
    setDraft: chat.setDraft,
    runningChat: chat.runningChat,
    liveTurn: chat.liveTurn,
    stopping: chat.stopping,
    send: chat.send,
    stop: chat.stop,
    newChat: chat.newChat,
    chatHistory: chat.chatHistory,
    openSavedChat: chat.openSavedChat,
    deleteSavedChat: chat.deleteSavedChat,

    indexing: indexer.indexing,
    indexProgress: indexer.indexProgress,
    buildIndex: indexer.buildIndex,
    autoIndex: indexer.autoIndex,
    setAutoIndex: indexer.setAutoIndex,
    autoTag: indexer.autoTag,
    setAutoTag: indexer.setAutoTag,
    indexLog: indexer.indexLog,
    clearIndexLog: indexer.clearIndexLog,
    showActivity,

    message,
    setMessage,
    form,
    ask,
    closeForm,

    syncing,
    changeLibraryFolder,
    migrateNotes,

    settingsOpen,
    settingsSection,
    openSettings,
    closeSettings,
    createTagged,
  };

  const workbenchService: WorkbenchService = { store };
  const agentHostService: AgentHostService = { ...store.agentHost, app: store };
  services.workbench = workbenchService;
  services.agentHost = agentHostService;

  const uninstallExtensions = extensionHost.install(
    options.extensions,
    services,
  );

  onSettled(() => {
    Promise.all([
      nox.load(),
      nox.loadSpaces(),
      nox.loadPropertyConfig(),
    ])
      .then(async ([rawNotes, savedSpaces, savedProperties]) => {
        const nextSpaces =
          savedSpaces !== null && savedSpaces.spaces.length > 0
            ? savedSpaces
            : createDefaultSpaces();
        spacesNow = nextSpaces;
        setSpacesSignal(nextSpaces);
        const items = await loadLibraryNotes(savedProperties, rawNotes);
        spacesLoaded = true;
        propertiesLoaded = true;
        loaded = true;
        setNotesNow(items);
        // Drop ids of notes deleted while the app was closed (e.g. by a pull).
        pruneMissingNotes(items);
        // Write default spaces/tags when the library has none yet.
        if (savedSpaces === null || savedSpaces.spaces.length === 0) {
          clearTimeout(spacesTimer);
          spacesTimer = undefined;
          void persistSpaces();
        }
        setReady(true);
        events.emit("library.loaded", {});
        restoreSession();
      })
      .catch((error) => setMessage(`Could not open notes. ${error}`));
    const unsubscribeChat = chat.subscribe();
    const uninstallShortcuts = commandService.installKeys();
    const flushBeforeUnload = () => {
      flushCanvasChanges();
      saveQueue.sendNow();
      if (spacesTimer !== undefined) {
        clearTimeout(spacesTimer);
        spacesTimer = undefined;
        void persistSpaces();
      }
      flushPreferences();
    };
    window.addEventListener("beforeunload", flushBeforeUnload);
    return () => {
      unsubscribeChat();
      uninstallShortcuts();
      window.removeEventListener("beforeunload", flushBeforeUnload);
      flushBeforeUnload();
      uninstallExtensions();
      saveQueue.dispose();
    };
  });

  return store;
}
