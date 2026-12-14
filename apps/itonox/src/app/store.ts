import type { TagsConfig, PropertyMigration } from "../../bridge";
import { propertyActions } from "../properties/actions";
import { legacyAdapter } from "../properties/legacy";
import {
  builtIns, isChoice, loadDefinitions, optionTag, projectTags, propertyDefinitions, publishDefinitions, storedNote, withProperty,
} from "../properties/model";
import type { PropertyDefinition, PropertyValues } from "../properties/types";
import { itonox } from "./bridge";
import {
  buildPdfDocumentHtml,
  resolvePaperColor,
  resolvePdfLayout,
  type PDFExportSettings,
} from "@itonox/pdf/export";
import { applyDarkModeFilter } from "@excalidraw/common";
import {
  CaptureUpdateAction,
} from "@excalidraw/element";
import { parseDataTagSettings, splitDataTag, type DataTagSetting } from "../tags/dataTags";
import {
  oneNoteGroupName,
  oneNoteGroupTags,
  parseTagGroups,
  stripOneNoteSyncTags,
  tagEntryId,
  type TagGroup,
} from "../tags/tagGroups";
import {
  convertToExcalidrawElements,
  exportToBlob,
  exportToSvg,
  restoreElements,
  serializeAsJSON,
} from "@excalidraw/excalidraw";
import type { ExcalidrawElement, FileId } from "@excalidraw/element/types";
import type {
  BinaryFiles,
  DataURL,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";
import { createEffect, createMemo, createSignal, onSettled } from "solid-js";
import type { Accessor } from "solid-js";
import type { ToolCall } from "../../agent";
import type { GitRemote, GitSettings, GitStatus } from "../../bridge";
import { appBranch } from "../branch";
import {
  ensureOneNoteTag,
  replaceOneNoteTags,
} from "../../onenote/sync";
import { oneNoteTags } from "../../onenote/tags";
import type { OneNoteOpenTarget } from "../../onenote/links";
import { uploadNoteToOneNoteSection } from "../../onenote/syncActions";
import type { OneNoteSectionTarget } from "../../onenote/types";
import {
  activityTab,
  activityTabId,
  cleanTitle,
  indexInput,
  isUntitled,
  libraryChatId,
  mergeAITags,
  needsIndex,
  newNote,
  noteDateKey,
  parseTags,
  searchNotes,
  untitledTitles,
  type ChatMessage,
  type Conversation,
  type Note,
} from "../notes";
import {
  defaultTagColor,
  loadHiddenOverviewTags,
  parseHiddenOverviewTags,
  sidebarTags,
  tagIcons,
  type Category,
  type TagIcon,
} from "../sidebarModel";
import { normalizeTag } from "../tagQuery";
import {
  lastOpenedSignal,
  openedBucketSignal,
  recordOpened,
  today,
} from "../timeTags";
import { loadModel, promptModels } from "../ui/models";
import { pausePreviews } from "../views/previewCache";
import { trustSource } from "../interactive/trust";
import { createToolHandler } from "./agentTools";
import { buildCommands } from "./commands";
import {
  appearanceKey,
  applyAgentEvent,
  autoIndexKey,
  autoTagKey,
  clampSidebarWidth,
  download,
  hasTag,
  indexLogKey,
  loadCategories,
  loadFlag,
  loadIndexLog,
  loadSidebarWidth,
  parseCategories,
  readableError,
  readStorage,
  saveFlag,
  sidebarCollapsedKey,
  sidebarCollapsedStyleKey,
  sidebarModeKey,
  tabLayoutKey,
  keybindingsKey,
  sidebarWidthKey,
} from "./helpers";
import {
  flushPreferences,
  readPreference,
  writePreference,
} from "./preferences";
import { persistInSession, restoredFromSession } from "./session";
import { installShortcuts } from "./shortcuts";
import {
  activeSpace as activeSpaceOf,
  closeInSpace,
  keepInSpace,
  loadSpaces,
  moveInSpace,
  neighborSpace,
  newSpace,
  openInSpace,
  pruneSpaces,
  randomSpaceTheme,
  spaceIcons,
  spaceTabIds,
  spaceThemeNames,
  defaultLibraryTint,
  libraryThemeId,
  parseCustomTheme,
  spacesKey,
  togglePinInSpace,
  updateSpace,
  type Space,
  type SpacesState,
  type SpaceCustomTheme,
} from "./spaces";
import type {
  ActiveScene,
  AppStore,
  Appearance,
  Form,
  PdfImportRequest,
  IndexLogEntry,
  LibraryMode,
  LiveTurn,
  SavedChat,
  PromptSubmission,
  OneNoteAutoSync,
  SettingsSection,
  SidebarCollapsedStyle,
  SidebarMode,
  TabLayout,
  TagAppearance,
} from "./types";
import { defaultSettingsSection } from "./settingsSections";

const historyLimit = 50;
const libraryChatKey = "claudeLibraryChat";
const chatHistoryKey = "claudeChatHistory";
const chatHistoryLimit = 50;

export function createAppStore(): AppStore {
  const appTitle = appBranch ? `Nox (${appBranch})` : "Nox";

  // ------------------------------------------------------------- appearance
  const [globalAppearance, setGlobalAppearance] = createSignal<Appearance>(
    readPreference<string>(appearanceKey, "itonox-appearance") === "light"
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
    writePreference(appearanceKey, value, "itonox-appearance");
  };
  applyAppearance(globalAppearance());

  // ------------------------------------------------------- plain mirrors
  // Signal writes apply after a flush; these mirrors hold the latest value for
  // actions that write and then read in the same tick.
  let notesNow: Note[] = [];
  let loaded = false;
  let syncLock = false;
  let importing = false;
  let indexingNow = false;
  let indexBackoff = 0;
  let runningNow: string | null = null;
  let liveTurnNow: LiveTurn | null = null;
  let libraryChatNow = readPreference<Conversation>(libraryChatKey);
  let chatHistoryNow = readPreference<SavedChat[]>(chatHistoryKey) ?? [];
  /** Work a tool asked for that must wait until Claude's turn ends. */
  let afterTurn: (() => void)[] = [];
  let apiNow: ExcalidrawImperativeAPI | null = null;
  let focusElement: string | null = null;
  let saveVersion = 0;
  let latestSave: Promise<void> = Promise.resolve();
  let saveFailed = false;
  let closedTabs: string[] = [];
  let categoriesNow = loadCategories();
  let hiddenOverviewTagsNow = loadHiddenOverviewTags();
  let definitionsNow = builtIns;
  let propertySaveFailed = false;
  let tagGroupsNow: TagGroup[] = [];
  let tagsLoaded = false;
  let latestTagsSave: Promise<void> = Promise.resolve();
  let indexLogNow = loadIndexLog();
  let pendingCanvas: {
    noteId: string;
    elements: readonly ExcalidrawElement[];
    files: BinaryFiles;
  } | null = null;
  let canvasSaveTimer: ReturnType<typeof setTimeout> | undefined;

  // ---------------------------------------------------------------- signals
  const [ready, setReady] = createSignal(false);
  const [notes, setNotesSignal] = createSignal<Note[]>([]);
  const [saveStatus, setSaveStatus] = createSignal("Saved locally");
  const [message, setMessage] = createSignal("");
  const [form, setForm] = createSignal<Form | null>(null);
  const [pdfImport, setPdfImport] = createSignal<PdfImportRequest | null>(null);
  const [canvasApi, setCanvasApiSignal] =
    createSignal<ExcalidrawImperativeAPI | null>(null);
  const [markdownPreview, setMarkdownPreview] = createSignal(false);
  const [paletteOpen, setPaletteOpen] = createSignal(false);
  const [paletteQuery, setPaletteQuery] = createSignal("");
  const [filter, setFilter] = createSignal("");
  const [showClaude, setShowClaudeSignal] = createSignal(false);
  const [claudeFullscreen, setClaudeFullscreenSignal] = createSignal(false);
  // Hiding Claude also leaves its full-screen view; entering it opens Claude.
  const setShowClaude = (show: boolean) => {
    setShowClaudeSignal(show);
    if (!show) setClaudeFullscreenSignal(false);
  };
  const setClaudeFullscreen = (full: boolean) => {
    if (full) setShowClaudeSignal(true);
    setClaudeFullscreenSignal(full);
  };
  const [drafts, setDrafts] = createSignal<Record<string, string>>({});
  const [runningChat, setRunningChat] = createSignal<string | null>(null);
  const [libraryChat, setLibraryChatSignal] = createSignal<Conversation | undefined>(
    libraryChatNow,
  );
  const [chatHistory, setChatHistorySignal] =
    createSignal<SavedChat[]>(chatHistoryNow);
  const [liveTurn, setLiveTurnSignal] = createSignal<LiveTurn | null>(null);
  const [stopping, setStopping] = createSignal(false);
  const [indexing, setIndexing] = createSignal(false);
  const [indexProgress, setIndexProgress] = createSignal<string | null>(null);
  const [autoIndex, setAutoIndexSignal] = createSignal(loadFlag(autoIndexKey));
  const [autoTag, setAutoTagSignal] = createSignal(loadFlag(autoTagKey));
  const [indexLog, setIndexLogSignal] = createSignal(indexLogNow);
  const [syncing, setSyncing] = createSignal(false);
  const [gitForm, setGitForm] = createSignal<GitSettings | null>(null);
  const [gitStatus, setGitStatus] = createSignal<GitStatus | null>(null);
  const [oneNoteSyncVersion, setOneNoteSyncVersion] = createSignal(0);
  const [settingsOpen, setSettingsOpen] = createSignal(false);
  const [settingsSection, setSettingsSection] =
    createSignal<SettingsSection>(defaultSettingsSection);
  const [settingsAutoSync, setSettingsAutoSync] = createSignal<OneNoteAutoSync>(false);
  const [libraryMode, setLibraryMode] = createSignal<LibraryMode>("closed");
  const [oneNoteExportOpen, setOneNoteExportOpen] = createSignal(false);
  const [pdfExportOpen, setPdfExportOpen] = createSignal(false);
  const [deleteOneNoteTarget, setDeleteOneNoteTarget] =
    createSignal<Note | null>(null);
  const [copiedTag, setCopiedTag] = createSignal<Category | null>(null);
  const [editingTag, setEditingTag] = createSignal<string | null>(null);
  const [editingThemeSpaceId, setEditingThemeSpaceId] = createSignal<string | null>(null);
  const [categoriesSignal, setCategoriesSignal] = createSignal(categoriesNow);
  const [hiddenOverviewTags, setHiddenOverviewTagsSignal] = createSignal(
    hiddenOverviewTagsNow,
  );
  const [sidebarMode, setSidebarModeSignal] = createSignal<SidebarMode>(
    readPreference<string>(sidebarModeKey, "itonox-sidebar-mode") === "compact"
      ? "compact"
      : "expanded",
  );
  const [sidebarCollapsed, setSidebarCollapsedSignal] = createSignal(
    readPreference<boolean | string>(
      sidebarCollapsedKey,
      "itonox-sidebar-collapsed",
    ) === true ||
      readPreference<boolean | string>(
        sidebarCollapsedKey,
        "itonox-sidebar-collapsed",
      ) === "true",
  );
  const [collapsedStyle, setCollapsedStyleSignal] = createSignal<SidebarCollapsedStyle>(
    readPreference<string>(
      sidebarCollapsedStyleKey,
      "itonox-sidebar-collapsed-style",
    ) === "hidden"
      ? "hidden"
      : "rail",
  );
  const [tabLayout, setTabLayoutSignal] = createSignal<TabLayout>(
    readPreference<string>(tabLayoutKey) === "horizontal" ? "horizontal" : "vertical",
  );
  const [sidebarWidth, setSidebarWidthSignal] = createSignal(loadSidebarWidth());
  const readKeybindings = (): Record<string, string> => {
    const raw = readPreference<unknown>(keybindingsKey);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === "string") out[k] = v;
    }
    return out;
  };
  const [keybindings, setKeybindingsSignal] = createSignal<Record<string, string>>(
    readKeybindings(),
  );

  const notesById = createMemo(
    () => new Map(notes().map((item) => [item.id, item])),
  );

  // ----------------------------------------------------------------- spaces
  let spacesNow: SpacesState = loadSpaces(readStorage(spacesKey));
  let spacesLoaded = false;
  const [spacesState, setSpacesSignal] = createSignal(spacesNow);
  const spaces = createMemo(() => spacesState().spaces);
  const activeSpace = createMemo(() => activeSpaceOf(spacesState()));
  const appearance = createMemo<Appearance>(() => {
    const mode = activeSpace().appearance;
    if (mode === "light" || mode === "dark") return mode;
    if (mode === "auto") return systemAppearance();
    return globalAppearance();
  });
  createEffect(
    () => appearance(),
    (value) => applyAppearance(value),
  );
  // The canvas can be flipped to the opposite theme of the app (⌥⇧D).
  const [canvasThemeFlipped, setCanvasThemeFlipped] = createSignal(
    readPreference<boolean>("canvasThemeFlipped") === true,
  );
  const canvasAppearance = createMemo<Appearance>(() => {
    const value = appearance();
    if (!canvasThemeFlipped()) return value;
    return value === "dark" ? "light" : "dark";
  });
  const toggleCanvasTheme = () => {
    const next = !canvasThemeFlipped();
    setCanvasThemeFlipped(next);
    writePreference("canvasThemeFlipped", next);
  };
  // The Library drawer has its own theme, separate from every space's.
  const [libraryTint, setLibraryTintSignal] = createSignal<SpaceCustomTheme>(
    parseCustomTheme(readPreference<unknown>("libraryTheme")) ?? defaultLibraryTint(),
  );
  const setLibraryTint = (tint: SpaceCustomTheme) => {
    setLibraryTintSignal(tint);
    writePreference("libraryTheme", tint);
  };
  const setAppearance = (value: Appearance) => {
    setGlobalAppearance(value);
    const current = activeSpace();
    if (current.appearance) {
      editSpace(current.id, { appearance: value });
    }
  };
  const active = createMemo(() => activeSpace().active);
  const activeNote = createMemo(() => {
    const id = active();
    return id ? notesById().get(id) : undefined;
  });
  const showingActivity = createMemo(() => active() === activityTabId);
  const previewTabId = createMemo(() => {
    const space = activeSpace();
    return space.preview && !space.tabs.includes(space.preview)
      ? space.preview
      : null;
  });
  const toNotes = (ids: string[]) =>
    ids.flatMap((id) =>
      id === activityTabId ? activityTab : notesById().get(id) ?? [],
    );
  const tabs = createMemo(() => toNotes(spaceTabIds(activeSpace())));
  const pinnedTabs = createMemo(() => toNotes(activeSpace().pinned));
  const essentials = createMemo(() => toNotes(spacesState().essentials));
  const savedQueries = createMemo(() => activeSpace().queries);

  let spacesTimer: ReturnType<typeof setTimeout> | undefined;
  let latestSpacesSave: Promise<void> = Promise.resolve();
  const persistSpaces = () => {
    if (!spacesLoaded) return latestSpacesSave;
    const snapshot = spacesNow;
    latestSpacesSave = latestSpacesSave
      .then(() => itonox.saveSpaces(snapshot))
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
  const histories = new Map<string, { stack: (string | null)[]; index: number }>();
  const [historyTick, setHistoryTick] = createSignal(0);
  let navigating = false;
  function pushHistory(spaceId: string, from: string | null, to: string | null) {
    const entry = histories.get(spaceId) ?? { stack: [from], index: 0 };
    const stack = entry.stack.slice(0, entry.index + 1);
    if (stack[stack.length - 1] !== to) stack.push(to);
    while (stack.length > historyLimit) stack.shift();
    histories.set(spaceId, { stack, index: stack.length - 1 });
  }
  const historyEntry = () => {
    historyTick();
    return histories.get(activeSpace().id);
  };
  const canGoBack = createMemo(() => (historyEntry()?.index ?? 0) > 0);

  // ---------------------------------------------------- reload persistence
  // UI state that is not on disk survives a page reload through the session.
  // Restored once the notes and spaces have loaded, so loading the active
  // note does not reset it.
  const sessionSignals = {
    markdownPreview: [markdownPreview, setMarkdownPreview],
    paletteOpen: [paletteOpen, setPaletteOpen],
    paletteQuery: [paletteQuery, setPaletteQuery],
    filter: [filter, setFilter],
    showClaude: [showClaude, setShowClaudeSignal],
    claudeFullscreen: [claudeFullscreen, setClaudeFullscreenSignal],
    drafts: [drafts, setDrafts],
    settingsOpen: [settingsOpen, setSettingsOpen],
    settingsSection: [settingsSection, setSettingsSection],
    libraryMode: [libraryMode, setLibraryMode],
    oneNoteExportOpen: [oneNoteExportOpen, setOneNoteExportOpen],
    pdfExportOpen: [pdfExportOpen, setPdfExportOpen],
    editingTag: [editingTag, setEditingTag],
  } as const;
  const restoreSession = () => {
    for (const [name, [, set]] of Object.entries(sessionSignals)) {
      const value = restoredFromSession(name);
      if (value !== undefined) (set as (value: unknown) => void)(() => value);
    }
    const savedHistories =
      restoredFromSession<Record<string, { stack: (string | null)[]; index: number }>>(
        "histories",
      );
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
  const canGoForward = createMemo(() => {
    const entry = historyEntry();
    return !!entry && entry.index < entry.stack.length - 1;
  });

  function onActiveChanged(id: string | null) {
    apiNow = null;
    setCanvasApiSignal(null);
    setMarkdownPreview(false);
    if (id !== null && id !== activityTabId) recordOpened(id);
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
          pushHistory(space.id, old.active, space.active);
      }
    setHistoryTick((tick) => tick + 1);
    if (before !== after) {
      setSettingsOpen(false);
      setSettingsAutoSync(false);
      onActiveChanged(after);
    }
  }
  const mutateSpace = (change: (space: Space) => Space, history = true) =>
    writeSpaces(
      (state) => updateSpace(state, activeSpaceOf(state).id, change),
      history,
    );
  const activeNow = () => activeSpaceOf(spacesNow).active;

  // ------------------------------------------------------------------ notes
  function setNotesNow(next: Note[]) {
    const prev = notesNow;
    notesNow = next;
    setNotesSignal(next);
    if (loaded) {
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
      (state) => pruneSpaces(state, (id) => id === activityTabId || ids.has(id)),
      false,
    );
  }

  function commit(next: Note[]) {
    if (syncLock) return;
    const previous = new Map(notesNow.map((item) => [item.id, item]));
    let adapter: ReturnType<typeof legacyAdapter> | undefined;
    next = next.map(item => {
      const prev = previous.get(item.id);
      if (item === prev) return item;
      if (item.properties && (prev || !item.tags) && item.properties !== prev?.properties)
        return projectTags(item, definitionsNow);
      if (prev && item.tags === prev.tags) return item;
      adapter ??= legacyAdapter(definitionsNow, categoriesNow);
      return adapter.importTags(item);
    });
    const updatedDefinitions = adapter?.definitions();
    if (updatedDefinitions && updatedDefinitions !== definitionsNow) saveDefinitions(updatedDefinitions);
    const upserts = next.filter((item) => {
      const changed = previous.get(item.id) !== item;
      previous.delete(item.id);
      return changed;
    });
    setNotesNow(next);
    const version = ++saveVersion;
    setSaveStatus("Saving…");
    latestSave = latestTagsSave.then(() => {
      if (propertySaveFailed) throw new Error("Could not save property definitions.");
      return itonox.saveChanges({ upserts: upserts.map(storedNote), removed: [...previous.keys()] });
    })
      .then(() => {
        if (version === saveVersion) setSaveStatus("Saved locally");
        scheduleGitStatus();
      })
      .catch((error) => {
        saveFailed = true;
        if (version === saveVersion) setSaveStatus("Save failed");
        setMessage(String(error));
      });
  }

  function keepTab(id: string) {
    mutateSpace((space) => keepInSpace(space, id));
  }

  function update(id: string, change: (note: Note) => Note) {
    if (syncLock) return;
    const next = notesNow.map((item) => (item.id === id ? change(item) : item));
    if (next.some((item, index) => item !== notesNow[index])) {
      commit(next);
      keepTab(id);
    }
  }

  function focus(instance: ExcalidrawImperativeAPI) {
    const target = instance
      .getSceneElements()
      .find((element) => element.id === focusElement);
    if (!target) return;
    focusElement = null;
    instance.scrollToContent([target], { fitToViewport: true, animate: true });
    instance.updateScene({
      appState: { selectedElementIds: { [target.id]: true } },
    });
  }

  function open(id: string | null, element?: string, keep = false) {
    setSettingsOpen(false);
    setSettingsAutoSync(false);
    focusElement = element ?? null;
    mutateSpace((space) => {
      if (id && spacesNow.essentials.includes(id))
        return space.active === id ? space : { ...space, active: id };
      return openInSpace(space, id, keep);
    });
    if (apiNow) focus(apiNow);
  }

  function closeTab(id: string) {
    const space = activeSpaceOf(spacesNow);
    if (id !== space.preview) closedTabs = [id, ...closedTabs.filter((i) => i !== id)];
    mutateSpace((value) => closeInSpace(value, id));
  }

  function moveTab(
    id: string,
    targetId: string,
    after: boolean,
    spaceId?: string,
  ) {
    if (!spaceId || spaceId === spacesNow.activeId) {
      mutateSpace((space) => moveInSpace(space, id, targetId, after));
      return;
    }
    writeSpaces(
      (state) =>
        updateSpace(state, spaceId, (space) =>
          moveInSpace(space, id, targetId, after),
        ),
      false,
    );
  }

  function reopenTab() {
    const space = activeSpaceOf(spacesNow);
    const index = closedTabs.findIndex(
      (id) =>
        notesById().has(id) && !space.tabs.includes(id) && !space.pinned.includes(id),
    );
    if (index < 0) return;
    const [id] = closedTabs.splice(index, 1);
    open(id!, undefined, true);
  }

  function togglePin(id: string) {
    mutateSpace((space) => togglePinInSpace(space, id));
  }

  function toggleEssential(id: string) {
    writeSpaces((state) =>
      state.essentials.includes(id)
        ? {
            ...updateSpace(state, state.activeId, (space) =>
              openInSpace(space, id, true),
            ),
            essentials: state.essentials.filter((item) => item !== id),
          }
        : {
            ...state,
            essentials: [...state.essentials, id],
            spaces: state.spaces.map((space) => ({
              ...space,
              tabs: space.tabs.filter((tab) => tab !== id),
              pinned: space.pinned.filter((tab) => tab !== id),
              preview: space.preview === id ? null : space.preview,
            })),
          },
    );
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
    theme?: Space["theme"];
    customTheme?: Space["customTheme"];
    icon?: Space["icon"];
  }) {
    const state = spacesNow;
    const used = new Set(state.spaces.map((space) => space.theme));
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
    const space = newSpace(name, theme, icon, customTheme);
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
      next.splice(next.findIndex((space) => space.id === targetId) + Number(after), 0, moving);
      if (next.every((space, index) => list[index] === space)) return state;
      return { ...state, spaces: next };
    }, false);
  }

  function moveTabToSpace(noteId: string, spaceId: string) {
    if (spaceId === spacesNow.activeId || !spacesNow.spaces.some((s) => s.id === spaceId))
      return;
    writeSpaces((state) => {
      const next = updateSpace(
        updateSpace(state, state.activeId, (space) => {
          const closed = closeInSpace(space, noteId);
          return { ...closed, pinned: closed.pinned.filter((id) => id !== noteId) };
        }),
        spaceId,
        (space) => openInSpace(space, noteId, true),
      );
      return { ...next, activeId: spaceId };
    }, false);
  }

  function moveTabBetweenSpaces(
    noteId: string,
    fromSpaceId: string,
    toSpaceId: string,
    targetId?: string,
    after = false,
  ) {
    if (
      fromSpaceId === toSpaceId ||
      !spacesNow.spaces.some((s) => s.id === fromSpaceId) ||
      !spacesNow.spaces.some((s) => s.id === toSpaceId)
    )
      return;
    writeSpaces((state) => {
      const removed = updateSpace(state, fromSpaceId, (space) => {
        const closed = closeInSpace(space, noteId);
        return {
          ...closed,
          pinned: closed.pinned.filter((id) => id !== noteId),
        };
      });
      return updateSpace(removed, toSpaceId, (space) => {
        const opened = openInSpace(space, noteId, true);
        return targetId ? moveInSpace(opened, noteId, targetId, after) : opened;
      });
    }, false);
  }

  function setSavedQueries(change: (queries: Space["queries"]) => Space["queries"]) {
    mutateSpace((space) => {
      const queries = change(space.queries);
      return queries === space.queries ? space : { ...space, queries };
    }, false);
  }

  function goTo(delta: -1 | 1) {
    const space = activeSpaceOf(spacesNow);
    const entry = histories.get(space.id);
    if (!entry) return;
    const live = (id: string | null) =>
      id === null || id === activityTabId || notesById().has(id);
    let index = entry.index + delta;
    while (index >= 0 && index < entry.stack.length && !live(entry.stack[index]!))
      index += delta;
    if (index < 0 || index >= entry.stack.length) return;
    entry.index = index;
    navigating = true;
    try {
      open(entry.stack[index]!);
    } finally {
      navigating = false;
    }
    setHistoryTick((tick) => tick + 1);
  }

  // ---------------------------------------------------------------- sidebar
  const setSidebarMode = (mode: SidebarMode) => {
    setSidebarModeSignal(mode);
    writePreference(sidebarModeKey, mode, "itonox-sidebar-mode");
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
    writePreference(sidebarCollapsedKey, collapsed, "itonox-sidebar-collapsed");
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
      style,
      "itonox-sidebar-collapsed-style",
    );
  };
  const toggleCollapsedStyle = () =>
    setCollapsedStyle(collapsedStyle() === "rail" ? "hidden" : "rail");
  const setTabLayout = (layout: TabLayout) => {
    setTabLayoutSignal(layout);
    writePreference(tabLayoutKey, layout);
  };
  const setKeybinding = (id: string, combo: string) => {
    const next = { ...keybindings(), [id]: combo };
    setKeybindingsSignal(next);
    writePreference(keybindingsKey, next);
  };
  const resetKeybinding = (id: string) => {
    const current = keybindings();
    if (!Object.prototype.hasOwnProperty.call(current, id)) return;
    const next = { ...current };
    delete next[id];
    setKeybindingsSignal(next);
    writePreference(keybindingsKey, next);
  };
  const resetAllKeybindings = () => {
    setKeybindingsSignal({});
    writePreference(keybindingsKey, {});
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
      writePreference(sidebarWidthKey, value, "itonox-sidebar-width");
    }, 200);
  };

  // ------------------------------------------------------------------- tags
  const sameCategory = (a: Category, b: Category) =>
    a.tag === b.tag &&
    a.color === b.color &&
    a.icon === b.icon &&
    a.automatic === b.automatic &&
    a.folder === b.folder;
  const categories = createMemo<Category[]>((prev) => {
    openedBucketSignal();
    today();
    const next = sidebarTags(notes(), categoriesSignal());
    if (
      prev &&
      prev.length === next.length &&
      prev.every((item, i) => sameCategory(item, next[i]!))
    ) {
      return prev;
    }
    return next;
  });
  const categoriesByName = createMemo(
    () => new Map(categories().map((item) => [normalizeTag(item.tag), item])),
  );
  function propertyConfig(): TagsConfig {
    return {
      version: 1,
      definitions: definitionsNow,
      categories: categoriesNow,
      hiddenOverviewTags: hiddenOverviewTagsNow,
      groups: tagGroupsNow,
    };
  }
  function persistTags() {
    if (!tagsLoaded) return latestTagsSave;
    const snapshot = propertyConfig();
    latestTagsSave = latestTagsSave.then(() => itonox.saveTags(snapshot)).then(() => {
      propertySaveFailed = false;
      scheduleGitStatus();
    }).catch(error => {
      propertySaveFailed = true;
      setMessage(`Could not save properties. ${readableError(error)}`);
    });
    return latestTagsSave;
  }

  async function loadProperties(items: Note[], raw: string | null) {
    const config: Partial<TagsConfig> = raw === null ? {} : JSON.parse(raw);
    if (!config || typeof config !== "object" || Array.isArray(config) ||
        (config.version !== undefined && config.version !== 1))
      throw new Error("Unrecognized library properties format.");
    categoriesNow = config.categories !== undefined ? parseCategories(config.categories) : loadCategories();
    hiddenOverviewTagsNow = config.hiddenOverviewTags !== undefined
      ? parseHiddenOverviewTags(config.hiddenOverviewTags) : loadHiddenOverviewTags();
    tagGroupsNow = parseTagGroups(config.groups);
    const initial = loadDefinitions(config.definitions);
    const adapter = legacyAdapter(initial, categoriesNow, parseDataTagSettings(config.dataTags));
    if (!config.definitions) adapter.importSettings();
    const migration: PropertyMigration["notes"] = [];
    const next = items.map(note => {
      if (note.properties) return projectTags(note, initial);
      const converted = adapter.importTags(note);
      if (note.tags !== undefined) migration.push({
        id: note.id, kind: note.kind, tags: note.tags, properties: converted.properties,
      });
      return converted;
    });
    definitionsNow = adapter.definitions();
    if (migration.length || !config.definitions || definitionsNow !== initial)
      await itonox.migrateProperties({ config: propertyConfig(), notes: migration });
    publishDefinitions(definitionsNow);
    setCategoriesSignal(categoriesNow);
    setHiddenOverviewTagsSignal(hiddenOverviewTagsNow);
    setTagGroupsSignal(tagGroupsNow);
    return next;
  }

  const dataTagSettings = createMemo(() => propertyDefinitions()
    .filter(def => !def.builtIn && isChoice(def))
    .map(({ key, display, folder }) => ({ key, display, folder })));
  const dataTagSettingsByKey = createMemo(
    () => new Map(dataTagSettings().map((item) => [item.key, item])),
  );
  function setDataTagSetting(key: string, change: Partial<Omit<DataTagSetting, "key">>) {
    const def = definitionsNow.find(item => item.key === key.toLowerCase());
    if (def) properties.saveProperty({ ...def, ...change });
  }

  function saveDefinitions(next: PropertyDefinition[], before?: PropertyDefinition, after?: PropertyDefinition) {
    if (before && isChoice(before) && !before.builtIn) {
      const replacements = new Map<string, string | undefined>();
      for (const option of before.options ?? []) {
        const updated = after?.options?.find(o => o.id === option.id);
        replacements.set(optionTag(before, option).toLowerCase(),
          after && updated ? optionTag(after, updated) : undefined);
      }
      const rename = (tag: string) => replacements.has(tag.toLowerCase())
        ? replacements.get(tag.toLowerCase()) : tag;
      const remap = (tags: string[]) => tags.flatMap(tag => rename(tag)?.toLowerCase() ?? []);
      categoriesNow = categoriesNow.flatMap(item => {
        const tag = rename(item.tag);
        if (!tag) return [];
        const option = after?.options?.find(o => optionTag(after, o).toLowerCase() === tag.toLowerCase());
        return [{ ...item, tag, color: option?.color ?? item.color, icon: option?.icon ?? item.icon,
          ...(item.parents && { parents: remap(item.parents) }) }];
      });
      hiddenOverviewTagsNow = remap(hiddenOverviewTagsNow);
      setHiddenOverviewTagsSignal(hiddenOverviewTagsNow);
      if (!after || !isChoice(after)) {
        tagGroupsNow = tagGroupsNow.map(group => ({
          ...group, members: group.members.filter(id => id !== "data:" + before.key),
        }));
        setTagGroupsSignal(tagGroupsNow);
      }
    }
    if (after && !after.builtIn && isChoice(after)) {
      const known = new Set(categoriesNow.map(item => normalizeTag(item.tag)));
      for (const option of after.options ?? []) {
        const tag = optionTag(after, option);
        if (!known.has(normalizeTag(tag))) {
          categoriesNow = [...categoriesNow, {
            tag, color: option.color ?? defaultTagColor(tag), icon: option.icon ?? after.icon ?? "Tag",
          }];
        }
      }
    }
    setCategoriesSignal(categoriesNow);
    definitionsNow = next;
    publishDefinitions(next);
    void persistTags();
  }

  const properties = propertyActions({
    locked: () => !loaded || syncLock,
    notes: () => notesNow,
    definitions: () => definitionsNow,
    save: saveDefinitions,
    commit, update, refresh: setNotesNow, error: setMessage,
  });
  const [tagGroups, setTagGroupsSignal] = createSignal(tagGroupsNow);
  function writeTagGroups(next: TagGroup[]) {
    tagGroupsNow = next;
    setTagGroupsSignal(next);
    void persistTags();
  }
  function checkGroupName(name: string, except?: string) {
    const trimmed = name.trim();
    if (!trimmed) throw new Error("Enter a group name.");
    const lower = trimmed.toLowerCase();
    if (
      lower === oneNoteGroupName.toLowerCase() ||
      tagGroupsNow.some((item) => item.id !== except && item.name.toLowerCase() === lower)
    )
      throw new Error(`A group named “${trimmed}” already exists.`);
    return trimmed;
  }
  function addTagGroup(members: string[] = []) {
    ask({
      title: "New tag group",
      label: "Group name",
      value: "",
      confirmLabel: "Create",
      confirm: (value) => {
        const name = checkGroupName(value);
        writeTagGroups([
          ...tagGroupsNow.map((item) => ({
            ...item,
            members: item.members.filter((id) => !members.includes(id)),
          })),
          { id: crypto.randomUUID(), name, members },
        ]);
      },
    });
  }
  function renameTagGroup(id: string) {
    const group = tagGroupsNow.find((item) => item.id === id);
    if (!group) return;
    ask({
      title: "Rename tag group",
      label: "Group name",
      value: group.name,
      confirmLabel: "Rename",
      confirm: (value) => {
        const name = checkGroupName(value, id);
        writeTagGroups(
          tagGroupsNow.map((item) => (item.id === id ? { ...item, name } : item)),
        );
      },
    });
  }
  const deleteTagGroup = (id: string) =>
    writeTagGroups(tagGroupsNow.filter((item) => item.id !== id));
  function setTagGroup(entryId: string, groupId: string | null) {
    writeTagGroups(
      tagGroupsNow.map((item) => {
        const members = item.members.filter((id) => id !== entryId);
        if (item.id === groupId) members.push(entryId);
        return members.length === item.members.length &&
          members.every((id, i) => id === item.members[i])
          ? item
          : { ...item, members };
      }),
    );
  }
  function moveTagGroup(id: string, offset: number) {
    const index = tagGroupsNow.findIndex((item) => item.id === id);
    const target = index + offset;
    if (index < 0 || target < 0 || target >= tagGroupsNow.length) return;
    const next = [...tagGroupsNow];
    [next[index], next[target]] = [next[target]!, next[index]!];
    writeTagGroups(next);
  }
  function writeCategories(next: Category[]) {
    categoriesNow = next;
    setCategoriesSignal(next);
    void persistTags();
  }
  const showingOverview = () =>
    !settingsOpen() && !showingActivity() && !activeNote();
  const overviewResults = createMemo<
    { note: Note; match?: ExcalidrawElement }[]
  >((prev) => {
    // Pause re-searching and thumbnail exports while Overview is hidden (e.g.
    // during canvas editing); keep the initial build so idle preloading works.
    if (!showingOverview() && prev) return prev;
    openedBucketSignal();
    today();
    return searchNotes(notes(), filter());
  });
  function setHiddenOverviewTags(tags: string[]) {
    hiddenOverviewTagsNow = tags;
    setHiddenOverviewTagsSignal(tags);
    void persistTags();
  }

  function ask(value: Form) {
    setForm(value);
  }
  const closeForm = () => setForm(null);

  function addCategory() {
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

  function optionForTag(tag: string) {
    const parts = splitDataTag(tag);
    if (!parts) return;
    const def = definitionsNow.find(item => !item.builtIn && item.key === parts.key && isChoice(item));
    const option = def?.options?.find(item => normalizeTag(item.name) === normalizeTag(parts.value));
    if (def && option) return { def, option };
  }

  function addTag(value: string, look?: TagAppearance) {
    const [tag] = parseTags(value);
    if (!tag) throw new Error("Enter a tag name.");
    if (
      [...categoriesNow, ...categories()].some(
        (item) => item.tag.toLowerCase() === tag.toLowerCase(),
      )
    )
      throw new Error("This tag is already in the sidebar.");
    const category: Category = { tag, icon: "Tag", color: defaultTagColor(tag), ...look };
    if (splitDataTag(tag)) {
      const adapter = legacyAdapter(definitionsNow, [category]);
      adapter.importSettings();
      const next = adapter.definitions();
      if (next !== definitionsNow) {
        categoriesNow = [...categoriesNow, category];
        saveDefinitions(next);
        return;
      }
    }
    writeCategories([...categoriesNow, category]);
  }

  const removeCategory = (tag: string) =>
    writeCategories(categoriesNow.filter((item) => item.tag !== tag));

  function setTagAppearance(tag: string, appearanceChange: TagAppearance) {
    const category = categories().find((item) => item.tag === tag);
    if (!category) return;
    const { color, icon } = category;
    const match = optionForTag(tag);
    if (match && (appearanceChange.color || appearanceChange.icon)) {
      const options = match.def.options!.map(option => option === match.option ? {
        ...option,
        color: appearanceChange.color ?? color,
        icon: appearanceChange.icon ?? icon,
      } : option);
      if (!properties.saveProperty({ ...match.def, options })) return;
      if (!("parents" in appearanceChange) && !("folder" in appearanceChange)) return;
    }
    writeCategories(
      categoriesNow.some((item) => item.tag === tag)
        ? categoriesNow.map((item) =>
            item.tag === tag ? { ...item, ...appearanceChange } : item,
          )
        : [...categoriesNow, { tag, color, icon, ...appearanceChange }],
    );
  }

  function deleteTag(tag: string) {
    const key = tag.toLowerCase();
    const count = notesNow.filter((item) => hasTag(item, tag)).length;
    const option = optionForTag(tag);
    ask({
      title: option ? "Delete property option" : "Delete tag",
      label: "",
      value: "",
      detail: option
        ? `Remove “${option.option.name}” from the “${option.def.name}” property and every note using this option? Your notes stay in the library.`
        : count
          ? `Remove “${tag}” from the sidebar and ${count} ${count === 1 ? "note" : "notes"}? Your notes stay in the library.`
          : `Remove “${tag}” from the sidebar?`,
      confirmLabel: option ? "Delete option" : "Delete tag",
      destructive: true,
      confirm: () => {
        if (count) {
          const updated = Date.now();
          commit(
            notesNow.map((item) =>
              hasTag(item, tag)
                ? {
                    ...item,
                    tags: item.tags!.filter((value) => value.toLowerCase() !== key),
                    updated,
                  }
                : item,
            ),
          );
        }
        const match = optionForTag(tag);
        if (match) {
          properties.saveProperty({
            ...match.def, options: match.def.options!.filter(item => item !== match.option),
          });
        } else writeCategories(categoriesNow.filter(item => normalizeTag(item.tag) !== key));
        if (editingTag()?.toLowerCase() === key) setEditingTag(null);
        if (filter().toLowerCase() === `#${key}`) setFilter("");
      },
    });
  }

  /** Renames a tag on every note and the sidebar, keeping its look. Returns the new name. */
  function renameTagTo(tag: string, value: string) {
    const category = categoriesNow.find(
      (item) => item.tag.toLowerCase() === tag.toLowerCase(),
    ) ??
      categories().find((item) => item.tag.toLowerCase() === tag.toLowerCase());
    if (!category) throw new Error(`No tag named “${tag}”.`);
    if (category.automatic) throw new Error(`“${tag}” is an automatic tag.`);
    tag = category.tag;
    const [next] = parseTags(value);
    if (!next) throw new Error("Enter a tag name.");
    if (value.includes(",")) throw new Error("Enter one tag name.");
    const key = tag.toLowerCase();
    const nextKey = next.toLowerCase();
    if (nextKey === key) return tag;
    if (categories().some((item) => item.tag.toLowerCase() === nextKey))
      throw new Error(`A tag named “${next}” already exists.`);
    const match = optionForTag(tag);
    if (match) {
      const renamed = splitDataTag(next);
      if (renamed?.key !== match.def.key) throw new Error("Rename the option inside its property.");
      const options = match.def.options!.map(option =>
        option === match.option ? { ...option, name: renamed.value } : option);
      if (!properties.saveProperty({ ...match.def, options })) throw new Error("Could not rename the property option.");
      if (editingTag()?.toLowerCase() === key) setEditingTag(next);
      if (filter().toLowerCase() === `#${key}`) setFilter(`#${next}`);
      return next;
    }
    if (notesNow.some((item) => hasTag(item, tag))) {
      const updated = Date.now();
      commit(
        notesNow.map((item) =>
          hasTag(item, tag)
            ? {
                ...item,
                tags: item.tags!.map((value) =>
                  value.toLowerCase() === key ? next : value,
                ),
                updated,
              }
            : item,
        ),
      );
    }
    // Save the look under the new name, so a default color stays put.
    const { color, icon, folder, parents } = category;
    const oldTag = normalizeTag(tag);
    const newTag = normalizeTag(next);
    writeCategories([
      ...categoriesNow
        .filter((item) => item.tag.toLowerCase() !== key)
        .map((item) =>
          item.parents?.includes(oldTag)
            ? {
                ...item,
                parents: item.parents.map((p) => (p === oldTag ? newTag : p)),
              }
            : item,
        ),
      {
        tag: next,
        color,
        icon,
        ...(folder !== undefined && { folder }),
        ...(parents?.length && { parents }),
      },
    ]);
    const hidden = hiddenOverviewTagsNow;
    if (hidden.includes(oldTag))
      setHiddenOverviewTags(hidden.map((item) => (item === oldTag ? newTag : item)));
    const from = tagEntryId(tag);
    const to = tagEntryId(next);
    if (from !== to && !from.startsWith("data:"))
      writeTagGroups(
        tagGroupsNow.map((item) =>
          item.members.includes(from)
            ? {
                ...item,
                members: [
                  ...new Set(item.members.map((id) => (id === from ? to : id))),
                ],
              }
            : item,
        ),
      );
    if (editingTag()?.toLowerCase() === key) setEditingTag(next);
    if (filter().toLowerCase() === `#${key}`) setFilter(`#${next}`);
    return next;
  }

  /** Asks for a new name; renames the tag on every note and keeps its look. */
  function renameTag(tag: string, onRenamed?: (tag: string) => void) {
    const category = categories().find((item) => item.tag === tag);
    if (!category || category.automatic) return;
    ask({
      title: "Rename tag",
      label: "New tag name",
      detail: "This changes the tag in the sidebar and on every note that uses it.",
      value: tag,
      confirmLabel: "Rename",
      confirm: (value) => {
        const next = renameTagTo(tag, value);
        if (next !== tag) onRenamed?.(next);
      },
    });
  }

  /**
   * Adds or removes a tag through the built-in Tags property. A `key:value`
   * entry for a defined property goes through the legacy import, which turns
   * it into that property's option.
   */
  function editTag(id: string, tag: string, remove: boolean | "toggle") {
    const key = tag.toLowerCase();
    update(id, (item) => {
      const has = (item.tags ?? []).some((value) => value.toLowerCase() === key);
      const removing = remove === "toggle" ? has : remove;
      if (removing ? !has : has) return item;
      const data = splitDataTag(tag);
      const property =
        !!data && definitionsNow.some((def) => !def.builtIn && def.key === data.key);
      if (!item.properties || property) {
        const tags = item.tags ?? [];
        return {
          ...item,
          tags: removing
            ? tags.filter((value) => value.toLowerCase() !== key)
            : [...tags, tag],
          updated: Date.now(),
        };
      }
      const current = Array.isArray(item.properties.tags)
        ? item.properties.tags.map(String)
        : [];
      const next = removing
        ? current.filter((value) => value.toLowerCase() !== key)
        : [...current, tag];
      return {
        ...withProperty(item, "tags", next.length ? next : undefined),
        updated: Date.now(),
      };
    });
  }

  function toggleTag(id: string, tag: string) {
    editTag(id, tag, "toggle");
  }

  function tagNote(id: string, tag: string) {
    editTag(id, tag, false);
    if (tag.toLowerCase().startsWith("onenote/")) {
      const donor = notesNow.find((n) => n.oneNote && hasTag(n, tag));
      if (donor?.oneNote)
        void uploadToOneNote(id, {
          siteUrl: donor.oneNote.siteUrl,
          notebookId: donor.oneNote.notebookId,
          notebookName: donor.oneNote.notebookName,
          sectionPath: donor.oneNote.sectionPath,
          sectionName: donor.oneNote.sectionName,
          groupPath: donor.oneNote.groupPath,
        });
    }
  }

  function create(kind: Note["kind"]) {
    if (!ready()) return;
    const created = newNote(kind, untitledTitles[kind]);
    if (kind === "interactive" && created.interactive) {
      trustSource(
        created.id,
        created.interactive.source,
        created.interactive.meta.permissions,
      );
    }
    commit([created, ...notesNow]);
    open(created.id);
  }

  const renameNote = (id: string, title: string) =>
    update(id, (item) => ({ ...item, title, updated: Date.now() }));

  // ---------------------------------------------------------------- deleting
  function removeNoteLocally(target: Note) {
    if (activeNow() === target.id || activeSpaceOf(spacesNow).tabs.includes(target.id))
      closeTab(target.id);
    commit(notesNow.filter((item) => item.id !== target.id));
  }

  /** Asks first; deletes every note carrying `tag` from this device. */
  function deleteNotesWithTag(tag: string) {
    const targets = notesNow.filter((item) => hasTag(item, tag));
    if (!targets.length) return;
    const count = targets.length;
    const oneNote = targets.filter((item) => item.oneNote).length;
    ask({
      title: count === 1 ? "Delete tagged note" : "Delete tagged notes",
      label: "",
      value: "",
      detail:
        `Delete ${count} ${count === 1 ? "note" : "notes"} tagged “${tag}” from this device?` +
        (oneNote
          ? ` ${oneNote} synced OneNote ${oneNote === 1 ? "page returns" : "pages return"} on the next sync unless deleted in OneNote.`
          : ""),
      confirmLabel: count === 1 ? "Delete note" : `Delete ${count} notes`,
      destructive: true,
      confirm: () => {
        const ids = new Set(targets.map((item) => item.id));
        const tabs = activeSpaceOf(spacesNow).tabs;
        for (const id of ids)
          if (activeNow() === id || tabs.includes(id)) closeTab(id);
        commit(notesNow.filter((item) => !ids.has(item.id)));
      },
    });
  }

  function deleteNote(id: string) {
    const target = notesNow.find((item) => item.id === id);
    if (!target) return;
    if (target.oneNote) {
      setDeleteOneNoteTarget(target);
      return;
    }
    ask({
      title: "Delete note",
      label: "",
      value: "",
      detail: `Delete “${target.title}” from this device?`,
      confirmLabel: "Delete note",
      destructive: true,
      confirm: () => removeNoteLocally(target),
    });
  }

  async function confirmDeleteOneNote(remote: boolean) {
    const target = deleteOneNoteTarget();
    if (!target) return;
    if (!remote) {
      removeNoteLocally(target);
      setDeleteOneNoteTarget(null);
      setMessage(
        `Removed local copy of “${target.title}”. It will return on the next OneNote sync unless deleted in OneNote.`,
      );
      return;
    }
    if (!target.oneNote) return;
    try {
      await itonox.oneNote.deletePage({
        siteUrl: target.oneNote.siteUrl,
        sectionPath: target.oneNote.sectionPath,
        pageId: target.oneNote.pageId,
      });
    } catch (error) {
      throw new Error(readableError(error));
    }
    removeNoteLocally(target);
    setOneNoteSyncVersion((v) => v + 1);
    setDeleteOneNoteTarget(null);
    setMessage(
      `Permanently deleted “${target.title}” from ${target.oneNote.sectionName} in OneNote.`,
    );
  }

  // ----------------------------------------------------------------- canvas
  function noteFilesFor(
    elements: readonly ExcalidrawElement[],
    files: BinaryFiles,
  ): BinaryFiles {
    const used = new Set<string>();
    for (const element of elements) {
      if ("fileId" in element && element.fileId) used.add(element.fileId);
    }
    if (!used.size) return {};
    const out: BinaryFiles = {};
    for (const id of used) {
      if (files[id]) out[id] = files[id];
    }
    return out;
  }

  function flushCanvasChanges() {
    clearTimeout(canvasSaveTimer);
    canvasSaveTimer = undefined;
    const pending = pendingCanvas;
    if (!pending) return;
    pendingCanvas = null;
    const { noteId, elements, files } = pending;
    const scopedFiles = noteFilesFor(elements, files);
    update(noteId, (item) => {
      const unchanged =
        item.elements.length === elements.length &&
        elements.every((element, index) => {
          const before = item.elements[index]!;
          return (
            before.id === element.id &&
            before.version === element.version &&
            before.versionNonce === element.versionNonce
          );
        });
      const filesUnchanged =
        Object.keys(item.files).length === Object.keys(scopedFiles).length &&
        Object.values(scopedFiles).every(
          (file) => item.files[file.id]?.dataURL === file.dataURL,
        );
      if (unchanged && filesUnchanged) return item;
      return {
        ...item,
        elements: unchanged ? item.elements : structuredClone(elements),
        files: filesUnchanged ? item.files : scopedFiles,
        updated: Date.now(),
      };
    });
  }

  function getActiveScene(): ActiveScene {
    flushCanvasChanges();
    const note = notesNow.find((item) => item.id === activeNow());
    const elements = apiNow?.getSceneElements() ?? note?.elements ?? [];
    const files = apiNow ? noteFilesFor(elements, apiNow.getFiles()) : note?.files ?? {};
    return {
      elements,
      files,
      background: apiNow?.getAppState().viewBackgroundColor ?? "#ffffff",
    };
  }

  /**
   * Brings a canvas note changed outside the editor (OneNote sync) into the
   * open canvas. Otherwise the canvas's next save writes its older copy over
   * the note: drawings lose their OneNote links, and the next pull can no
   * longer match them, so each drawing comes back as a PNG. With `linksOnly`,
   * only each element's customData is copied, keeping edits made meanwhile.
   */
  function reloadCanvas(id: string, linksOnly = false) {
    const note = notesNow.find((item) => item.id === id);
    const api = apiNow;
    if (!api || activeNow() !== id || note?.kind !== "canvas") return;
    let elements: ExcalidrawElement[];
    if (linksOnly) {
      const saved = new Map(
        note.elements.map((element) => [element.id, element]),
      );
      elements = api.getSceneElementsIncludingDeleted().map((element) => {
        const customData = saved.get(element.id)?.customData;
        return customData &&
          JSON.stringify(customData) !== JSON.stringify(element.customData)
          ? ({ ...element, customData } as ExcalidrawElement)
          : element;
      });
    } else {
      api.addFiles(Object.values(note.files));
      elements = structuredClone(note.elements) as ExcalidrawElement[];
    }
    api.updateScene({ elements, captureUpdate: CaptureUpdateAction.NEVER });
    // A save already waiting holds the scene from before; give it this one.
    if (pendingCanvas?.noteId === id) {
      pendingCanvas = {
        ...pendingCanvas,
        elements: api.getSceneElementsIncludingDeleted(),
      };
    }
  }

  function setCanvasApi(api: ExcalidrawImperativeAPI | null) {
    apiNow = api;
    setCanvasApiSignal(api);
  }

  function onCanvasChange(
    noteId: string,
    elements: readonly ExcalidrawElement[],
    files: BinaryFiles,
  ) {
    if (activeNow() !== noteId) return;
    pausePreviews(1500);
    if (pendingCanvas && pendingCanvas.noteId !== noteId) {
      flushCanvasChanges();
    }
    pendingCanvas = { noteId, elements, files };
    clearTimeout(canvasSaveTimer);
    canvasSaveTimer = setTimeout(flushCanvasChanges, 400);
    const instance = apiNow;
    if (instance && focusElement)
      requestAnimationFrame(() => {
        if (apiNow === instance) focus(instance);
      });
  }

  // ---------------------------------------------------------------- OneNote
  async function uploadToOneNote(noteId: string, section: OneNoteSectionTarget) {
    // Read the scene first: it saves pending canvas edits into the note.
    const scene = activeNow() === noteId && apiNow ? getActiveScene() : undefined;
    const target = notesNow.find((item) => item.id === noteId);
    if (!target) return;
    setMessage(`Uploading “${target.title}” to ${section.sectionName}…`);
    try {
      const linked = await uploadNoteToOneNoteSection(target, section, scene);
      // The note may have been edited during the upload: apply only the link,
      // the OneNote tags and the stamps of elements that did not change since.
      const source = new Map(
        (scene?.elements ?? target.elements).map((el) => [el.id, el]),
      );
      const stamped = new Map(linked.elements.map((el) => [el.id, el]));
      commit(
        notesNow.map((item) => {
          if (item.id !== noteId) return item;
          const elements =
            item.elements === target.elements
              ? linked.elements
              : item.elements.map((el) => {
                  const before = source.get(el.id);
                  const after = stamped.get(el.id);
                  return after &&
                    before &&
                    before.version === el.version &&
                    before.versionNonce === el.versionNonce
                    ? after
                    : el;
                });
          return {
            ...item,
            elements,
            tags: replaceOneNoteTags(
              item.tags,
              oneNoteTags(
                section.notebookName,
                section.groupPath,
                section.sectionName,
              ),
              item.oneNote,
            ),
            oneNote: linked.oneNote,
            updated: Date.now(),
          };
        }),
      );
      reloadCanvas(noteId, true);
      setOneNoteSyncVersion((v) => v + 1);
      setMessage(`Uploaded “${target.title}” to ${section.sectionName}.`);
    } catch (error) {
      setMessage(readableError(error));
    }
  }

  function createInOneNote(section: OneNoteSectionTarget) {
    if (!ready()) return;
    ask({
      title: `New canvas in ${section.sectionName}`,
      detail: "Nox will create the canvas here and upload it to this OneNote section.",
      label: "Canvas title",
      confirmLabel: "Create and upload",
      value: "Untitled canvas",
      confirm: (value) => {
        const title = value.trim() || "Untitled canvas";
        const created = newNote("canvas", title);
        commit([created, ...notesNow]);
        open(created.id, undefined, true);
        void uploadToOneNote(created.id, section);
      },
    });
  }

  async function openInOneNote(target: OneNoteOpenTarget) {
    try {
      const where = await itonox.oneNote.open(target);
      if (where === "web") setMessage("Opened in OneNote on the web.");
    } catch (error) {
      setMessage(readableError(error));
    }
  }

  function createTagged(tags: readonly string[], place: string, initial?: PropertyValues) {
    if (!ready()) return;
    ask({
      title: `New canvas in ${place}`,
      label: "Canvas title",
      confirmLabel: "Create canvas",
      value: "Untitled canvas",
      confirm: (value) => {
        const title = value.trim() || "Untitled canvas";
        const created = { ...newNote("canvas", title), tags: [...tags], properties: initial };
        commit([created, ...notesNow]);
        open(created.id, undefined, true);
      },
    });
  }

  function openSettings(
    autoSync: OneNoteAutoSync = false,
    section?: SettingsSection,
  ) {
    setSettingsAutoSync(autoSync);
    // Without a section, reopen the one last shown; a sync request means OneNote.
    if (section) setSettingsSection(section);
    else if (autoSync) setSettingsSection("onenote");
    setSettingsOpen(true);
  }
  function closeSettings() {
    setSettingsAutoSync(false);
    setSettingsOpen(false);
    if (libraryMode() === "settings") setLibraryMode("closed");
  }

  async function exportDrawingToOneNote(sectionPath: string) {
    const note = notesNow.find((item) => item.id === activeNow());
    if (note?.kind !== "canvas") throw new Error("Open a canvas to export.");
    const elements = (apiNow?.getSceneElements() ?? note.elements).filter(
      (element) => !element.isDeleted,
    );
    if (!elements.length)
      throw new Error("Add something to the canvas before exporting.");
    const png = await exportToBlob({
      elements,
      files: apiNow?.getFiles() ?? note.files,
      appState: {
        exportBackground: true,
        viewBackgroundColor: apiNow?.getAppState().viewBackgroundColor ?? "#ffffff",
      },
      maxWidthOrHeight: 4096,
    });
    return itonox.publishDrawing(sectionPath, await png.arrayBuffer());
  }

  async function exportCanvasToPdf(
    options: PDFExportSettings & {
      theme: "light" | "dark";
      selectedOnly: boolean;
    },
  ) {
    flushCanvasChanges();
    const note = notesNow.find((item) => item.id === activeNow());
    if (note?.kind !== "canvas") throw new Error("Open a canvas to export.");
    const allElements = (apiNow?.getSceneElements() ?? note.elements).filter(
      (element) => !element.isDeleted,
    );
    const selectedIds = apiNow?.getAppState().selectedElementIds ?? {};
    const elements = options.selectedOnly
      ? allElements.filter((element) => selectedIds[element.id])
      : allElements;
    if (!elements.length)
      throw new Error(
        options.selectedOnly
          ? "Select at least one element to export."
          : "Add something to the canvas before exporting.",
      );
    const files = apiNow?.getFiles() ?? note.files;
    const sceneBackground =
      apiNow?.getAppState().viewBackgroundColor ?? "#ffffff";

    const svg = await exportToSvg({
      elements,
      files,
      exportPadding: options.padding,
      appState: {
        exportBackground: !options.transparent,
        exportWithDarkMode: options.theme === "dark",
        viewBackgroundColor: sceneBackground,
      },
    });

    const svgWidth = parseFloat(svg.getAttribute("width") || "0");
    const svgHeight = parseFloat(svg.getAttribute("height") || "0");
    const layout = resolvePdfLayout(svgWidth, svgHeight, options);
    const effectiveSceneBackground =
      options.theme === "dark"
        ? applyDarkModeFilter(sceneBackground)
        : sceneBackground;
    const backgroundColor = resolvePaperColor(
      options.paperColor,
      options.customPaperColor,
      options.theme,
      effectiveSceneBackground,
    );

    const { html, pageWidth, pageHeight } = buildPdfDocumentHtml({
      svg,
      pageDimensions: layout.pageDimensions,
      margin: layout.margin,
      scale: layout.scale,
      alignment: options.alignment,
      backgroundColor,
    });

    const filename = `${note.title.replace(/[\\/:*?"<>|]/g, "-") || "canvas"}.pdf`;
    return itonox.exportPdf({
      html,
      filename,
      pageWidth,
      pageHeight,
      openAfterExport: options.openAfterExport,
    });
  }

  // ----------------------------------------------------------- import/export
  async function exportNote(svg = false) {
    flushCanvasChanges();
    const note = notesNow.find((item) => item.id === activeNow());
    if (!note) return;
    const name = note.title.replace(/[\\/:*?"<>|]/g, "-");
    try {
      if (note.kind === "markdown")
        download(name + ".md", note.markdown, "text/markdown");
      else if (svg) {
        const image = await exportToSvg({
          elements: note.elements,
          files: note.files,
          appState: { exportBackground: true, viewBackgroundColor: "#ffffff" },
        });
        download(name + ".svg", image.outerHTML, "image/svg+xml");
      } else
        download(
          name + ".excalidraw",
          serializeAsJSON(note.elements, {}, note.files, "local"),
          "application/json",
        );
    } catch (error) {
      setMessage(String(error));
    }
  }

  async function importFile(file?: File, at?: { x: number; y: number }) {
    if (!file || !ready() || importing) return;
    flushCanvasChanges();
    importing = true;
    const title = file.name.replace(/\.[^.]+$/, "");
    try {
      if (/\.pdf$/i.test(file.name)) {
        const target = notesNow.find(
          (item) => item.id === activeNow() && item.kind === "canvas",
        );
        const [{ parseCrop, renderPdf }, bytes] = await Promise.all([
          import("@itonox/pdf"),
          file.arrayBuffer(),
        ]);
        const rendered = await renderPdf(
          bytes,
          (count, thumbnail) =>
            new Promise((resolve) =>
              setPdfImport({
                name: file.name,
                count,
                thumbnail: (page) => thumbnail(page),
                confirm: (pages, columns, crop) => {
                  if (!pages.length) throw new Error("Choose at least one page.");
                  if (!Number.isInteger(columns) || columns < 1)
                    throw new Error("Columns must be a whole number from 1.");
                  resolve({ pages, columns, crop: parseCrop(crop) });
                },
                cancel: () => resolve(null),
              }),
            ),
        );
        if (!rendered) return;
        const existing = target && notesNow.find((item) => item.id === target.id);
        const item = existing ?? newNote("canvas", title);
        const files = { ...item.files };
        const gap = 32;
        // Pages are placed at twice their PDF point size so text is readable
        // at 100% zoom.
        const size = 2;
        const width =
          Math.max(...rendered.pages.map((page) => page.width)) * size + gap;
        const height =
          Math.max(...rendered.pages.map((page) => page.height)) * size + gap;
        // A dropped PDF starts where it was dropped; otherwise it goes to
        // the right of everything already on the canvas.
        const start =
          at?.x ??
          item.elements.reduce(
            (right, element) =>
              element.isDeleted
                ? right
                : Math.max(right, element.x + element.width + gap),
            0,
          );
        const top = at?.y ?? 0;
        const elements = convertToExcalidrawElements(
          rendered.pages.map((page, index) => {
            const id = crypto.randomUUID() as FileId;
            files[id] = {
              id,
              dataURL: page.image as DataURL,
              mimeType: "image/png",
              created: Date.now(),
            };
            return {
              type: "image",
              fileId: id,
              width: page.width * size,
              height: page.height * size,
              x: start + (index % rendered.columns) * width,
              y: top + Math.floor(index / rendered.columns) * height,
              status: "saved",
              locked: true,
              customData: {
                pdfName: file.name,
                pdfPage: page.page,
                pdfText: page.text,
                pdfRotation: page.rotation,
                // Invert the page bitmap in dark mode, like the canvas itself.
                invertBitmapInDarkmode: true,
              },
            };
          }),
        );
        const next = {
          ...item,
          updated: Date.now(),
          elements: [...item.elements, ...elements],
          files,
        };
        commit(
          existing
            ? notesNow.map((value) => (value.id === next.id ? next : value))
            : [next, ...notesNow],
        );
        if (activeNow() === next.id && apiNow) {
          keepTab(next.id);
          apiNow.addFiles(Object.values(files));
          apiNow.updateScene({
            elements: next.elements,
            captureUpdate: CaptureUpdateAction.IMMEDIATELY,
          });
          if (!at) apiNow.scrollToContent(elements, { fitToViewport: true });
        } else open(next.id, elements[0]?.id, true);
        setMessage(
          `Imported ${elements.length} PDF ${elements.length === 1 ? "page" : "pages"}.`,
        );
      } else {
        const item = newNote(/\.md$/i.test(file.name) ? "markdown" : "canvas", title);
        if (item.kind === "markdown") item.markdown = await file.text();
        else {
          const scene = JSON.parse(await file.text());
          if (!Array.isArray(scene.elements))
            throw new Error("Choose an Excalidraw scene file.");
          item.elements = restoreElements(scene.elements, null);
          item.files = scene.files ?? {};
        }
        commit([item, ...notesNow]);
        open(item.id, undefined, true);
      }
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      importing = false;
    }
  }

  function openImport() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".pdf,.md,.excalidraw,.json";
    input.hidden = true;
    input.onchange = () => {
      const file = input.files?.[0];
      input.onchange = null;
      void importFile(file);
    };
    input.click();
  }

  // ----------------------------------------------------------------- Claude
  function writeLiveTurn(turn: LiveTurn | null) {
    liveTurnNow = turn;
    setLiveTurnSignal(turn);
  }
  function writeRunning(id: string | null) {
    runningNow = id;
    setRunningChat(id);
  }
  const setDraft = (chatId: string, text: string) =>
    setDrafts((old) => ({ ...old, [chatId]: text }));

  /** The Claude sidebar keeps one independent chat across all notes. */
  const chatId = () => libraryChatId;
  const chatNote = () => undefined as Note | undefined;
  const chatConversation = createMemo(() => libraryChat());
  const conversationNow = (id: string) =>
    id === libraryChatId
      ? libraryChatNow
      : notesNow.find((item) => item.id === id)?.conversation;

  function writeConversation(
    id: string,
    change: (conversation: Conversation | undefined) => Conversation | undefined,
  ) {
    if (id === libraryChatId) {
      const next = change(libraryChatNow);
      libraryChatNow = next && {
        ...next,
        // Preferences hold the library chat; keep the file small.
        messages: next.messages.slice(-200),
      };
      setLibraryChatSignal(libraryChatNow);
      writePreference(libraryChatKey, libraryChatNow);
      return;
    }
    if (syncLock) return;
    const next = notesNow.map((item) =>
      item.id === id ? { ...item, conversation: change(item.conversation) } : item,
    );
    if (next.some((item, index) => item !== notesNow[index])) {
      commit(next);
      keepTab(id);
    }
  }

  function appendChat(id: string, entry: ChatMessage, threadId?: string) {
    writeConversation(id, (conversation) => ({
      threadId: threadId ?? conversation?.threadId,
      messages: [
        ...(conversation?.messages ?? []),
        { createdAt: Date.now(), ...entry },
      ],
    }));
  }

  function writeChatHistory(list: SavedChat[]) {
    chatHistoryNow = [...list]
      .sort((a, b) => b.updated - a.updated)
      .slice(0, chatHistoryLimit);
    setChatHistorySignal(chatHistoryNow);
    writePreference(chatHistoryKey, chatHistoryNow.length ? chatHistoryNow : undefined);
  }

  /** Move the library chat into the history, if it has anything to keep. */
  function archiveLibraryChat() {
    const conversation = libraryChatNow;
    const first = conversation?.messages.find((m) => m.role === "You");
    if (!conversation || !first) return;
    const last = conversation.messages.at(-1);
    writeChatHistory([
      {
        id: crypto.randomUUID(),
        title: first.text.replace(/\s+/g, " ").trim().slice(0, 80),
        updated: last?.createdAt ?? first.createdAt ?? Date.now(),
        conversation,
      },
      ...chatHistoryNow,
    ]);
  }

  /** Record that the running chat touched a note. */
  function touchChatNote(noteId: string) {
    const id = runningNow;
    if (id === null || noteId === activityTabId) return;
    if (conversationNow(id)?.notes?.includes(noteId)) return;
    writeConversation(id, (conversation) =>
      conversation && {
        ...conversation,
        notes: [...(conversation.notes ?? []), noteId],
      },
    );
  }

  function newChat(id: string) {
    if (runningNow === id) return;
    if (id === libraryChatId) archiveLibraryChat();
    writeConversation(id, () => undefined);
  }

  function openSavedChat(savedId: string) {
    if (runningNow !== null) return;
    const saved = chatHistoryNow.find((item) => item.id === savedId);
    if (!saved) return;
    archiveLibraryChat();
    writeChatHistory(chatHistoryNow.filter((item) => item.id !== savedId));
    writeConversation(libraryChatId, () => saved.conversation);
    setShowClaude(true);
  }

  function deleteSavedChat(savedId: string) {
    writeChatHistory(chatHistoryNow.filter((item) => item.id !== savedId));
  }

  /** Snapshot the target before tools can change the active tab. */
  function describeContext() {
    const space = activeSpaceOf(spacesNow);
    const shown = activeNow();
    const note = notesNow.find((item) => item.id === shown);
    const view = settingsOpen()
      ? "settings"
      : shown === activityTabId
        ? "activity"
        : note
          ? "note"
          : "all_notes";
    return JSON.stringify({
      localDate: noteDateKey(Date.now()),
      view,
      settingsSection: view === "settings" ? settingsSection() : undefined,
      filter: view === "all_notes" ? filter() : undefined,
      openNote: note
        ? { id: note.id, kind: note.kind, title: note.title, tags: note.tags ?? [] }
        : null,
      activeSpace: { id: space.id, name: space.name, openTabs: spaceTabIds(space).length },
      noteCount: notesNow.length,
    });
  }

  function logIndex(entry: Omit<IndexLogEntry, "id">) {
    indexLogNow = [{ id: crypto.randomUUID(), ...entry }, ...indexLogNow].slice(0, 50);
    setIndexLogSignal(indexLogNow);
    writePreference(indexLogKey, indexLogNow, "itonox-index-log");
  }
  function clearIndexLog() {
    indexLogNow = [];
    setIndexLogSignal([]);
    writePreference(indexLogKey, undefined, "itonox-index-log");
  }

  async function send({ text, attachments, effort, model }: PromptSubmission) {
    flushCanvasChanges();
    const prompt = text.trim();
    if (!prompt || runningNow !== null) return;
    const id = chatId();
    const openNote = notesNow.find((item) => item.id === activeNow());
    const started = Date.now();
    const metadata = () => {
      const steps = liveTurnNow?.steps ?? [];
      return {
        elapsedMs: Date.now() - started,
        steps: steps.length ? steps : undefined,
      };
    };
    setDraft(id, "");
    writeRunning(id);
    writeLiveTurn({ chatId: id, steps: [], text: "" });
    const threadId = conversationNow(id)?.threadId;
    appendChat(id, {
      role: "You",
      text: prompt,
      createdAt: started,
      attachmentNames: attachments.length
        ? attachments.map(({ name }) => name)
        : undefined,
    });
    if (openNote) touchChatNote(openNote.id);
    const chosen = model ?? loadModel();
    const logChat = (extra: Partial<IndexLogEntry>) =>
      logIndex({
        kind: "chat",
        at: started,
        auto: false,
        model: promptModels.find(({ value }) => value === chosen)?.label ?? chosen,
        durationMs: Date.now() - started,
        prompt: prompt.length > 160 ? prompt.slice(0, 157) + "…" : prompt,
        actions: liveTurnNow?.steps.filter((s) => s.kind === "tool").length,
        notes: openNote ? [{ id: openNote.id, title: openNote.title, added: [] }] : [],
        ...extra,
      });
    try {
      const result = await itonox.agent({
        prompt,
        attachments,
        effort,
        model: chosen,
        chatId: id,
        context: describeContext(),
        threadId,
      });
      logChat(
        "stopped" in result
          ? { stopped: true }
          : {
              tokens: result.usage ? result.usage.input + result.usage.output : undefined,
              actions: result.steps.filter((s) => s.kind === "tool").length,
            },
      );
      if ("stopped" in result)
        appendChat(id, {
          role: "Status",
          text: liveTurnNow?.text
            ? liveTurnNow.text + "\n\n_Stopped._"
            : "Request stopped.",
          ...metadata(),
        });
      else
        appendChat(
          id,
          {
            role: "Codex",
            text: result.text || "Done.",
            ...metadata(),
            steps: result.steps.length ? result.steps : metadata().steps,
            tokens: result.usage ? result.usage.input + result.usage.output : undefined,
          },
          result.threadId,
        );
    } catch (error) {
      logChat({ error: readableError(error) });
      appendChat(id, {
        role: "Status",
        ...metadata(),
        text: readableError(error),
      });
    } finally {
      writeRunning(null);
      writeLiveTurn(null);
      setStopping(false);
      const tasks = afterTurn;
      afterTurn = [];
      for (const task of tasks) task();
    }
  }

  function stop() {
    setStopping(true);
    itonox.stopAgent();
  }

  // --------------------------------------------------------------- AI index
  async function buildIndex(noteId?: string, auto = false) {
    if (indexingNow) return;
    flushCanvasChanges();
    const candidates = notesNow.filter((item) =>
      noteId ? item.id === noteId : needsIndex(item),
    );
    const input = candidates
      .slice(0, auto ? 12 : 60)
      .map(indexInput)
      .filter((entry) => entry.body.trim() || noteId);
    if (!input.length) {
      if (!auto) setMessage("Every note is indexed and summarized.");
      return;
    }
    indexingNow = true;
    setIndexing(true);
    setIndexProgress(`Indexing ${input.length} note${input.length === 1 ? "" : "s"}…`);
    const oneNoteSyncTags = oneNoteGroupTags(notesNow);
    const vocabulary = stripOneNoteSyncTags(
      [...new Set(notesNow.flatMap((item) => item.tags ?? []))].filter(tag => !tag.includes(":")),
      oneNoteSyncTags,
    );
    const started = Date.now();
    const logged: IndexLogEntry["notes"] = [];
    try {
      const generated = await itonox.index(input, vocabulary);
      let tagged = 0;
      commit(
        notesNow.map((item) => {
          const original = input.find((entry) => entry.id === item.id);
          const result = generated.find((entry) => entry.id === item.id);
          if (!original) return item;
          if (!result || original.fingerprint !== indexInput(item).fingerprint) {
            logged.push({ id: item.id, title: item.title, added: [], skipped: true });
            return item;
          }
          const suggested = stripOneNoteSyncTags(
            parseTags((result.tags ?? []).join(",")).filter(tag => !tag.includes(":")),
            oneNoteSyncTags,
          );
          const tags =
            autoTag() || noteId ? mergeAITags(item, suggested) : item.tags;
          if (tags !== item.tags) tagged++;
          const suggestedTitle = cleanTitle(result.title ?? "");
          const title =
            suggestedTitle && isUntitled(item.title) ? suggestedTitle : item.title;
          const renamed = { ...item, title };
          logged.push({
            id: item.id,
            title: item.title,
            description: result.description.trim(),
            added: (tags ?? []).filter((tag) => !item.tags?.includes(tag)),
          });
          return {
            ...renamed,
            tags,
            ai: {
              // Title is hashed into the fingerprint; use the renamed note so it isn't re-indexed.
              fingerprint: indexInput(renamed).fingerprint,
              terms: result.terms,
              summary: result.summary.trim(),
              description: result.description.trim(),
              tags: [...new Set([...(item.ai?.tags ?? []), ...suggested])],
              indexedAt: Date.now(),
            },
          };
        }),
      );
      indexBackoff = 0;
      logIndex({
        at: started,
        auto,
        model: "Haiku 5.5",
        durationMs: Date.now() - started,
        notes: logged,
      });
      if (!auto)
        setMessage(
          `Indexed ${generated.length} note${generated.length === 1 ? "" : "s"}${
            tagged ? ` and tagged ${tagged}` : ""
          }.`,
        );
    } catch (error) {
      indexBackoff = Date.now() + 5 * 60 * 1000;
      logIndex({
        at: started,
        auto,
        model: "Haiku 5.5",
        durationMs: Date.now() - started,
        error: readableError(error),
        notes: input.map(({ id, title }) => ({ id, title, added: [] })),
      });
      setMessage(
        `${auto ? "Automatic AI indexing paused for 5 minutes. " : ""}${readableError(error)}`,
      );
    } finally {
      indexingNow = false;
      setIndexing(false);
      setIndexProgress(null);
    }
  }

  const setAutoIndex = (on: boolean) => {
    saveFlag(autoIndexKey, on);
    setAutoIndexSignal(on);
  };
  const setAutoTag = (on: boolean) => {
    saveFlag(autoTagKey, on);
    setAutoTagSignal(on);
  };
  const showActivity = () => open(activityTabId, undefined, true);

  // Index changed notes in the background once editing settles.
  createEffect(
    () => ({
      ready: ready(),
      auto: autoIndex(),
      busy: syncing(),
      list: notes(),
      indexing: indexing(),
    }),
    ({ ready: isReady, auto, busy, list }) => {
      if (!isReady || !auto || busy) return;
      if (!list.some(needsIndex)) return;
      const wait = Math.max(12000, indexBackoff - Date.now());
      const timer = setTimeout(() => {
        if (!syncLock) void buildIndex(undefined, true);
      }, wait);
      return () => clearTimeout(timer);
    },
  );

  createEffect(
    () => activeNote()?.title,
    (title) => {
      document.title = [title, appTitle].filter(Boolean).join(" — ");
    },
  );

  // -------------------------------------------------------------------- Git
  let gitStatusTimer: ReturnType<typeof setTimeout> | undefined;
  async function refreshGitStatus() {
    clearTimeout(gitStatusTimer);
    gitStatusTimer = undefined;
    try {
      setGitStatus(await itonox.gitStatus());
    } catch {
      // Informational only; sync reports real failures.
    }
  }
  /** Recounts unsynced notes a moment after edits settle. */
  function scheduleGitStatus() {
    scheduleAutoCommit();
    if (!gitStatus()?.remote) return;
    clearTimeout(gitStatusTimer);
    gitStatusTimer = setTimeout(() => void refreshGitStatus(), 3000);
  }

  // Commits run once edits pause, so a burst of typing becomes one commit.
  const autoCommitDelay = 30_000;
  let autoCommitTimer: ReturnType<typeof setTimeout> | undefined;
  function scheduleAutoCommit() {
    if (gitStatus()?.autoCommit === false) return;
    clearTimeout(autoCommitTimer);
    autoCommitTimer = setTimeout(() => void autoCommit(), autoCommitDelay);
  }
  async function autoCommit() {
    autoCommitTimer = undefined;
    // Sync commits on its own; try again after it if edits keep coming.
    if (syncLock) return;
    try {
      await latestSave;
      if (saveFailed || propertySaveFailed) return;
      const committed = await itonox.autoCommitGit();
      if (committed) void refreshGitStatus();
    } catch (error) {
      // Quiet by design: a missing Git install shouldn't nag on every edit.
      console.warn("Automatic Git commit failed.", error);
    }
  }

  async function showGitSettings() {
    try {
      setGitForm(await itonox.gitSettings());
    } catch (error) {
      setMessage(String(error));
    }
  }
  const closeGitSettings = () => setGitForm(null);

  async function saveGitSettings(settings: GitSettings) {
    try {
      await itonox.configureGit(settings);
    } catch (error) {
      throw new Error(readableError(error));
    }
    setGitForm(null);
    void refreshGitStatus();
    setMessage(
      settings.remote.trim()
        ? "Git settings saved. Use Sync notes with Git to sync."
        : settings.autoCommit
          ? "Git settings saved. Changes are committed locally."
          : "Git sync is disabled.",
    );
  }

  /** Saves pending edits, then moves the library to a folder the user picks. */
  async function changeLibraryFolder() {
    if (!ready() || syncLock) return null;
    if (runningNow !== null || indexingNow || importing) {
      setMessage("Wait for the current operation to finish before moving notes.");
      return null;
    }
    flushCanvasChanges();
    syncLock = true;
    try {
      if (spacesTimer !== undefined) {
        clearTimeout(spacesTimer);
        spacesTimer = undefined;
        void persistSpaces();
      }
      await Promise.all([latestSave, latestSpacesSave, latestTagsSave]);
      if (propertySaveFailed) await itonox.saveTags(propertyConfig());
      propertySaveFailed = false;
      if (saveFailed) {
        await itonox.save(notesNow.map(storedNote));
        saveFailed = false;
      }
      const change = await itonox.chooseLibraryFolder();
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

  async function syncNotes() {
    if (!ready() || syncLock) return;
    if (runningNow !== null || indexingNow || importing) {
      setMessage("Wait for the current operation to finish before syncing.");
      return;
    }
    flushCanvasChanges();
    syncLock = true;
    setSyncing(true);
    open(null);
    setMessage("");
    let saved = false;
    try {
      const settings = await itonox.gitSettings();
      if (!settings.remote) {
        setGitForm(settings);
        return;
      }
      // The desktop queue runs incremental writes in order. Repair partial
      // writes with the full snapshot only when an incremental save failed.
      if (spacesTimer !== undefined) {
        clearTimeout(spacesTimer);
        spacesTimer = undefined;
        void persistSpaces();
      }
      await Promise.all([latestSave, latestSpacesSave, latestTagsSave]);
      if (propertySaveFailed) await itonox.saveTags(propertyConfig());
      propertySaveFailed = false;
      if (saveFailed) {
        await itonox.save(notesNow.map(storedNote));
        saveFailed = false;
      }
      saved = true;
      const result = await itonox.syncGit();
      if (result.spaces !== null) {
        const nextSpaces = loadSpaces(result.spaces);
        spacesNow = nextSpaces;
        setSpacesSignal(nextSpaces);
      }
      setNotesNow(await loadProperties(result.notes, result.tags));
      setSaveStatus("Saved locally");
      setMessage(result.message);
    } catch (error) {
      // A pull can succeed even if pushing fails. Reload the files before allowing edits.
      if (saved) {
        try {
          const [reloadedNotes, reloadedSpaces, reloadedTags] =
            await Promise.all([
              itonox.load(),
              itonox.loadSpaces(),
              itonox.loadTags(),
            ]);
          if (reloadedSpaces !== null) {
            const nextSpaces = loadSpaces(reloadedSpaces);
            spacesNow = nextSpaces;
            setSpacesSignal(nextSpaces);
          }
          setNotesNow(await loadProperties(reloadedNotes, reloadedTags));
        } catch (reloadError) {
          setReady(false);
          setMessage(`Git sync failed and notes could not be reloaded. ${reloadError}`);
          return;
        }
      }
      setMessage(readableError(error));
    } finally {
      syncLock = false;
      setSyncing(false);
      void refreshGitStatus();
    }
  }

  // ------------------------------------------------------- store assembly
  /** Opens a canvas if needed and waits for its live Excalidraw API. */
  async function waitForCanvas(id: string) {
    const target = notesNow.find((item) => item.id === id);
    if (!target) throw new Error("No note has that ID.");
    if (target.kind !== "canvas") throw new Error("That note is not a canvas.");
    if (activeNow() !== id || settingsOpen()) open(id, undefined, true);
    const deadline = Date.now() + 10000;
    while (!(apiNow && activeNow() === id)) {
      if (Date.now() > deadline) throw new Error("The canvas did not open in time.");
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return apiNow;
  }

  let commandsMemo!: Accessor<ReturnType<typeof buildCommands>>;

  const store: AppStore = {
    appearance,
    setAppearance,
    canvasAppearance,
    toggleCanvasTheme,
    libraryTint,
    setLibraryTint,
    appTitle,
    branch: appBranch,

    ready,
    notes,
    notesById,
    latestNotes: () => notesNow,
    commit,
    update,
    create,
    renameNote,
    deleteNote,
    deleteNotesWithTag,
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
    openThemeEditor: (spaceId?: string) => {
      const target = spaceId ?? activeSpace().id;
      if (target !== libraryThemeId && target !== activeSpace().id) switchSpace(target);
      setEditingThemeSpaceId(target);
    },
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
    keybindings,
    setKeybinding,
    resetKeybinding,
    resetAllKeybindings,

    propertyDefinitions,
    ...properties,
    categories,
    categoriesByName,
    dataTagSettings,
    dataTagSettingsByKey,
    setDataTagSetting,
    tagGroups,
    addTagGroup,
    renameTagGroup,
    deleteTagGroup,
    setTagGroup,
    moveTagGroup,
    addCategory,
    removeCategory,
    setTagAppearance,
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
    tagIconNames: Object.keys(tagIcons) as TagIcon[],

    filter,
    setFilter,
    overviewResults,

    markdownPreview,
    setMarkdownPreview,
    canvasApi,
    setCanvasApi,
    onCanvasChange,
    flushCanvasChanges,
    focusPendingElement: focus,
    getActiveScene,
    reloadCanvas,

    paletteOpen,
    setPaletteOpen,
    paletteQuery,
    setPaletteQuery,
    commands: () => commandsMemo(),

    showClaude,
    setShowClaude,
    claudeFullscreen,
    setClaudeFullscreen,
    chatId,
    chatNote,
    chatConversation,
    openLibraryChat: () => {
      setShowClaude(true);
    },
    drafts,
    setDraft,
    runningChat,
    liveTurn,
    stopping,
    send,
    stop,
    newChat,
    chatHistory,
    openSavedChat,
    deleteSavedChat,

    indexing,
    indexProgress,
    buildIndex,
    autoIndex,
    setAutoIndex,
    autoTag,
    setAutoTag,
    indexLog,
    clearIndexLog,
    showActivity,

    message,
    setMessage,
    form,
    ask,
    closeForm,
    pdfImport,
    closePdfImport: () => setPdfImport(null),

    syncing,
    syncNotes,
    gitForm,
    gitStatus,
    refreshGitStatus,
    testGit: (settings: GitRemote) => itonox.testGit(settings),
    showGitSettings,
    changeLibraryFolder,
    closeGitSettings,
    saveGitSettings,

    oneNoteSyncVersion,
    bumpOneNoteSync: () => setOneNoteSyncVersion((v) => v + 1),
    settingsOpen,
    settingsSection,
    setSettingsSection,
    settingsAutoSync,
    openSettings,
    closeSettings,
    uploadToOneNote,
    createInOneNote,
    createTagged,
    openInOneNote,
    oneNoteExportOpen,
    setOneNoteExportOpen,
    pdfExportOpen,
    setPdfExportOpen,
    exportCanvasToPdf,
    exportDrawingToOneNote,
    deleteOneNoteTarget,
    closeDeleteOneNote: () => setDeleteOneNoteTarget(null),
    confirmDeleteOneNote,
  };

  commandsMemo = createMemo(() => buildCommands(store));

  const handleTool = createToolHandler({
    app: store,
    activeId: activeNow,
    spaces: () => spacesNow,
    api: () => apiNow,
    waitForCanvas,
    afterTurn: (task) => afterTurn.push(task),
    settingsOpen: () => settingsOpen(),
    categories: () => categoriesNow,
    hiddenTags: () => hiddenOverviewTagsNow,
    touchNote: touchChatNote,
  });

  onSettled(() => {
    Promise.all([
      itonox.load(),
      itonox.loadSpaces(),
      itonox.loadTags(),
    ])
      .then(async ([rawNotes, savedSpaces, savedTags]) => {
        let movedToNox = false;
        if (savedSpaces !== null) {
          let nextSpaces = loadSpaces(savedSpaces);
          // Once: Nox replaced Sand as the default theme, so move spaces still
          // on untouched Sand over to it.
          if (readPreference<boolean>("noxThemeDefault") !== true) {
            writePreference("noxThemeDefault", true);
            if (nextSpaces.spaces.some((s) => s.theme === "sand" && !s.customTheme)) {
              movedToNox = true;
              nextSpaces = {
                ...nextSpaces,
                spaces: nextSpaces.spaces.map((s) =>
                  s.theme === "sand" && !s.customTheme ? { ...s, theme: "night" } : s,
                ),
              };
            }
          }
          spacesNow = nextSpaces;
          setSpacesSignal(nextSpaces);
        }
        const items = await loadProperties(rawNotes, savedTags);
        spacesLoaded = true;
        tagsLoaded = true;
        loaded = true;
        setNotesNow(items);
        // Drop ids of notes deleted while the app was closed (e.g. by a pull).
        pruneMissingNotes(items);
        // Write default spaces/tags when the library has none yet.
        if (savedSpaces === null || movedToNox) {
          clearTimeout(spacesTimer);
          spacesTimer = undefined;
          void persistSpaces();
        }
        setReady(true);
        restoreSession();
        // Pick up edits a crash or forced quit left uncommitted.
        void refreshGitStatus().then(() => scheduleAutoCommit());
        const migrated = ensureOneNoteTag(items);
        if (migrated.some((item, index) => item !== items[index])) commit(migrated);
      })
      .catch((error) => setMessage(`Could not open notes. ${error}`));
    const unsubscribeEvents = itonox.onAgentEvent((event) => {
      if (liveTurnNow) writeLiveTurn(applyAgentEvent(liveTurnNow, event));
    });
    const unsubscribeTools = itonox.onTool((call: ToolCall) => {
      Promise.resolve()
        .then(() => handleTool(call))
        .then(
          (result) => itonox.reply({ id: call.id, result: result ?? { ok: true } }),
          (error) => itonox.reply({ id: call.id, error: readableError(error) }),
        );
    });
    const uninstallShortcuts = installShortcuts(store);
    const flushBeforeUnload = () => {
      flushCanvasChanges();
      if (spacesTimer !== undefined) {
        clearTimeout(spacesTimer);
        spacesTimer = undefined;
        void persistSpaces();
      }
      flushPreferences();
    };
    window.addEventListener("beforeunload", flushBeforeUnload);
    return () => {
      unsubscribeEvents();
      unsubscribeTools();
      uninstallShortcuts();
      window.removeEventListener("beforeunload", flushBeforeUnload);
      flushBeforeUnload();
    };
  });

  return store;
}
