import { propertyActions } from "./propertyActions";
import { nox } from "@nox/core/bridge";
import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import { FileText } from "lucide";
import { createEffect, createMemo, createSignal, onSettled } from "solid-js";
import { appBranch } from "@nox/core/branch";
import { activityTabKey, claudePageId } from "@nox/agent/chat";
import { createChat } from "@nox/agent/chatState";
import { createIndexer } from "@nox/agent/indexer";
import { createCanvasSession } from "@nox/canvas/session";
import { createTagState } from "@nox/properties/tagState";
import {
  noteTitle,
  specOf,
  type Note,
  type SearchPart,
} from "@nox/core/notes";
import { buildNote } from "./noteService";
import { searchNotes } from "@nox/query/noteSearch";
import {
  lastOpenedSignal,
  openedBucketSignal,
  recordOpened,
  today,
} from "@nox/query/timeTags";
import { createCommandService } from "./commandService";
import { createKeybindingOverrides } from "./keybindingOverrides";
import { appearanceKey } from "./helpers";
import { createLibraryOperations } from "./libraryOperations";
import { createNotesState } from "./notesState";
import { createPropertyConfig } from "./propertyConfigState";
import { createSpacesState } from "./spacesState";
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
  type AiIndexService,
  type CoreServices,
  type Form,
  type LibraryService,
  type NoteService,
  type OverviewService,
  type RegisteredExtensions,
  type SidebarService,
  type UiService,
} from "@nox/core/extensions";
import type { Appearance } from "@nox/core/register";
import type { SavedQueriesService } from "@nox/query/augment";
import {
  parseTabKey,
  spaceTabKeys,
  type SpacesService,
  type Tab,
  type TabKey,
} from "@nox/core/spaces";
import { createSidebarLayout } from "@nox/sidebar/sidebarState";
import { withLookAppearance } from "@nox/sidebar/themes";
import {
  defaultSettingsSection,
  type SettingsSection,
} from "@nox/core/settingsSections";

import type { WhenEvaluator } from "@nox/core/commands";

export type AppServicesOptions = {
  /** Every extension to install, in activation order (the app's `extensions` list); the enabled ones activate before the library loads. */
  extensions: RegisteredExtensions | readonly [];
  /** Evaluates `when` context expressions (injected by the app shell from `@nox/query/when`). */
  evaluateWhen?: WhenEvaluator;
};

/**
 * Creates the services the app provides before any extension activates
 * (`ServicesContext`), wires the packages' state factories to each other, and
 * installs the extensions.
 */
export function createAppServices(options: AppServicesOptions): CoreServices {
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

  // ---------------------------------------------------------------- signals
  const [ready, setReady] = createSignal(false);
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
  const keybindingState = createKeybindingOverrides();

  function ask(value: Form) {
    setForm(value);
  }
  const closeForm = () => setForm(null);

  // ----------------------------------------------- state, one factory each
  // Each takes an explicit host. The hosts reach what is created later
  // (`library`, `tagState`, the canvas…) only through functions that run after
  // the store is assembled.

  // The sidebar's layout, the Library drawer and the theme editor.
  const sidebarLayout = createSidebarLayout({
    activeSpaceId: () => activeSpace().id,
    switchSpace: (id) => switchSpace(id),
  });

  // The saved properties and the property catalog.
  const propertyConfig = createPropertyConfig({
    latestNotes: () => noteState.latest(),
    commit: (next) => commit(next),
    locked: () => !noteState.loaded() || library.locked(),
    setMessage,
    onSaved: () => events.emit("notes.saved", { ids: [] }),
    hiddenTags: () => tagState.latestHiddenOverviewTags(),
    loadHiddenTags: (value) => tagState.loadHidden(value),
    publishHiddenTags: () => tagState.publishHidden(),
  });
  const propertyCatalog = propertyConfig.catalog;

  // The notes, saved through the save queue.
  const noteState = createNotesState({
    catalog: propertyCatalog,
    ready,
    locked: () => library.locked(),
    prepareSave: () => propertyConfig.ensureSaved(),
    setSaveStatus,
    setMessage,
    onSaved: (ids) => events.emit("notes.saved", { ids }),
    pruneMissing: (items) => spaceState.pruneMissingNotes(items),
    activeKey: () => spaceState.activeKey(),
    activeTabs: () => spaceState.latestActiveSpace().tabs,
    keepTab: (key) => keepTab(key),
    closeTab: (key) => closeTab(key),
    open: (id, element, keep) => open(id, element, keep),
    ask,
    saved: () => library.savesSettled(),
  });
  const { notes, notesById, commit, update } = noteState;

  // The spaces with their tabs and history.
  const spaceState = createSpacesState({
    flushCanvas: () => flushCanvasChanges(),
    setSettingsOpen,
    onActiveChanged,
    hasNote: (id) => notesById().has(id),
    expectFocus: (element) => canvasSession.expectFocus(element),
    focusLive: () => canvasSession.focusLive(),
    ask,
  });
  const {
    spacesState,
    spaces,
    activeSpace,
    active,
    savedQueries,
    setSavedQueries,
    keepTab,
    open,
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
  } = spaceState;
  const { libraryMode, setLibraryMode } = sidebarLayout;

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
    latestNotes: () => noteState.latest(),
    activeNoteId: () => spaceState.activeNoteId(),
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
  const { setCanvasApi, flushCanvasChanges } = canvasSession;
  const setAppearance = (value: Appearance) => {
    setGlobalAppearance(value);
    const current = activeSpace();
    if (current.look.appearance) {
      editSpace(current.id, { look: withLookAppearance(current.look, value) });
    }
  };
  const activeNote = createMemo(() => {
    const ref = parseTabKey(active());
    return ref?.type === "note" ? notesById().get(ref.id) : undefined;
  });
  const showingActivity = createMemo(() => active() === activityTabKey);

  // Claude's chat, its docked/full screen panel, and the AI index.
  const chat = createChat({
    latestNotes: () => noteState.latest(),
    activeNoteId: () => spaceState.activeNoteId(),
    activeSpace: () => spaceState.latestActiveSpace(),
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
    latestNotes: () => noteState.latest(),
    notes,
    ready,
    syncing,
    locked: () => library.locked(),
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

  function onActiveChanged(key: TabKey | null) {
    setCanvasApi(null);
    setMarkdownPreview(false);
    const ref = parseTabKey(key);
    if (ref?.type === "note") recordOpened(ref.id);
  }

  const actions = propertyActions({
    catalog: propertyCatalog,
    locked: () => !noteState.loaded() || library.locked(),
    notes: () => noteState.latest(),
    update,
    error: setMessage,
  });

  // The tags and their looks.
  const tagState = createTagState({
    notes,
    latestNotes: () => noteState.latest(),
    catalog: propertyCatalog,
    commit,
    update,
    ask,
    saveProperty: (property) => actions.saveProperty(property),
    persistProperties: () => void propertyConfig.persist(),
    filter,
    setFilter,
  });
  const { tagOptions, tagOptionsByName } = tagState;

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
    libraryMode: [sidebarLayout.libraryMode, sidebarLayout.setLibraryMode],
    editingTag: [tagState.editingTag, tagState.setEditingTag],
  } as const;
  const restoreSession = () => {
    for (const [name, [, set]] of Object.entries(sessionSignals)) {
      const value = restoredFromSession(name);
      if (value !== undefined) (set as (value: unknown) => void)(() => value);
    }
    spaceState.restoreHistories();
    // Only save from here on; before this the signals still hold defaults.
    for (const [name, [get]] of Object.entries(sessionSignals)) {
      persistInSession(name, get);
    }
    spaceState.persistHistories();
  };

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

  // The library as a whole: locking, reloading, moving and migrating it.
  const library = createLibraryOperations({
    ready,
    setReady,
    setSyncing,
    setMessage,
    setSaveStatus,
    busy: () => chat.running() !== null || indexer.busy() || canvasSession.importing(),
    flushCanvas: flushCanvasChanges,
    closeNote: () => open(null),
    flushSpaces: () => spaceState.flushPending(),
    spacesSaved: () => spaceState.latestSave(),
    propertiesSaved: () => propertyConfig.latestSave(),
    rewriteProperties: () => propertyConfig.rewriteIfFailed(),
    saveQueue: noteState.saveQueue,
    replaceSpaces: spaceState.replace,
    loadNotes: propertyConfig.loadLibraryNotes,
    setNotes: noteState.setNotes,
    emitLoaded: () => events.emit("library.loaded", {}),
  });

  // ------------------------------------------------------- store assembly
  const commandService = createCommandService({
    overrides: keybindingState.overrides,
    syncing,
    setPaletteOpen,
    showMessage: setMessage,
    evaluateWhen: options.evaluateWhen ?? ((expression) => !expression?.trim()),
  });

  const spacesService: SpacesService = {
    ...spaceState.service,
    activeTab,
    activeNote,
    tabs,
    pinned: pinnedTabs,
    essentials,
    previewKey: previewTabId,
    tabOf,
  };

  const notesService: NoteService = {
    ...noteState.noteService,
    saveStatus,
    lastOpened: lastOpenedSignal,
    openedBucket: openedBucketSignal,
    today,
  };

  const uiService: UiService = {
    appearance,
    setAppearance,
    form,
    ask,
    closeForm,
    message: setMessage,
    messageText: message,
    paletteOpen,
    setPaletteOpen,
    paletteQuery,
    setPaletteQuery,
    openSettings,
    closeSettings,
    settingsOpen,
    settingsSection,
    markdownPreview,
    setMarkdownPreview,
  };

  const libraryService: LibraryService = {
    ready,
    busy: syncing,
    withLock: library.withLibraryLock,
    reload: library.reloadLibrary,
    changeFolder: library.changeLibraryFolder,
    migrate: library.migrateNotes,
  };

  const overviewService: OverviewService = {
    filter,
    setFilter,
    results: overviewResults,
  };

  const savedQueriesService: SavedQueriesService = {
    all: savedQueries,
    update: setSavedQueries,
  };

  const aiIndexService: AiIndexService = {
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
  };

  const sidebarService: SidebarService = {
    mode: sidebarLayout.sidebarMode,
    setMode: sidebarLayout.setSidebarMode,
    toggleCompact: sidebarLayout.toggleSidebar,
    collapsed: sidebarLayout.sidebarCollapsed,
    setCollapsed: sidebarLayout.setSidebarCollapsed,
    toggleCollapsed: sidebarLayout.toggleSidebarCollapsed,
    collapsedStyle: sidebarLayout.collapsedStyle,
    setCollapsedStyle: sidebarLayout.setCollapsedStyle,
    toggleCollapsedStyle: sidebarLayout.toggleCollapsedStyle,
    tabLayout: sidebarLayout.tabLayout,
    setTabLayout: sidebarLayout.setTabLayout,
    toggleTabLayout: sidebarLayout.toggleTabLayout,
    width: sidebarLayout.sidebarWidth,
    setWidth: sidebarLayout.setSidebarWidth,
    libraryMode: sidebarLayout.libraryMode,
    setLibraryMode: sidebarLayout.setLibraryMode,
    libraryTint: sidebarLayout.libraryTint,
    setLibraryTint: sidebarLayout.setLibraryTint,
    editingThemeSpaceId: sidebarLayout.editingThemeSpaceId,
    openThemeEditor: sidebarLayout.openThemeEditor,
    closeThemeEditor: sidebarLayout.closeThemeEditor,
  };

  const services: CoreServices = {
    notes: notesService,
    properties: propertyCatalog,
    propertyActions: actions,
    spaces: spacesService,
    commands: commandService.service,
    keybindings: keybindingState,
    ui: uiService,
    library: libraryService,
    overview: overviewService,
    extensions: extensionHost,
    savedQueries: savedQueriesService,
    tags: tagState,
    canvas: canvasSession.service,
    sidebar: sidebarService,
    chat,
    aiIndex: aiIndexService,
  };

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
            : spaceState.createDefaultSpaces();
        spaceState.replace(nextSpaces);
        const items = await propertyConfig.loadLibraryNotes(savedProperties, rawNotes);
        spaceState.markLoaded();
        propertyConfig.markLoaded();
        noteState.markLoaded();
        noteState.setNotes(items);
        // Drop ids of notes deleted while the app was closed (e.g. by a pull).
        spaceState.pruneMissingNotes(items);
        // Write default spaces/tags when the library has none yet.
        if (savedSpaces === null || savedSpaces.spaces.length === 0) {
          spaceState.persistNow();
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
      noteState.saveQueue.sendNow();
      spaceState.flushPending();
      flushPreferences();
    };
    window.addEventListener("beforeunload", flushBeforeUnload);
    return () => {
      unsubscribeChat();
      uninstallShortcuts();
      window.removeEventListener("beforeunload", flushBeforeUnload);
      flushBeforeUnload();
      uninstallExtensions();
      noteState.saveQueue.dispose();
    };
  });

  return services;
}
