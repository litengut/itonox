import type { SettingsSection } from "@itonox/core/settingsSections";
import type { CoreServices, ExtensionHost } from "@itonox/core/extensions";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type {
  BinaryFiles,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";
import type { Accessor } from "solid-js";
import type {
  Property,
  PropertyCatalog,
  PropertyOption,
  PropertyType,
  PropertyValue,
  PropertyValues,
} from "@itonox/core/properties";
import type { Conversation } from "@itonox/agent/chat";
import type { Note, NoteKind } from "@itonox/core/notes";
import type { SidebarTag, TagAppearance } from "@itonox/properties/tags";
import type { TagIcon } from "@itonox/property-types/look";
import type { CommandService, KeybindingOverride } from "@itonox/core/commands";
import type { Space, SpacesState, Tab, TabKey } from "@itonox/core/spaces";
import type { SavedQuery } from "@itonox/query/savedQueries";
import type { SpaceCustomTheme, SpaceTheme } from "@itonox/sidebar/themes";

import type { Appearance } from "@itonox/core/register";
import type { AgentHost } from "@itonox/agent/ui/agentTools";
export type { Appearance };

/** A text prompt dialog (rename, add tag, confirmations). */
export type Form = {
  title: string;
  /** Field label; an empty label shows a confirmation without a field. */
  label: string;
  value: string;
  detail?: string;
  /** Label of the confirm button; defaults to the title's first word. */
  confirmLabel?: string;
  destructive?: boolean;
  /** Throw an Error to show its message and keep the dialog open. */
  confirm: (value: string) => void;
  cancel?: () => void;
};

export type {
  IndexLogEntry,
  LiveTurn,
  PromptAttachment,
  PromptSubmission,
  SavedChat,
} from "@itonox/agent/ui/types";
export type { TagAppearance };
import type {
  IndexLogEntry,
  LiveTurn,
  PromptSubmission,
  SavedChat,
} from "@itonox/agent/ui/types";

import type { ActiveScene } from "@itonox/core/scene";
export type { ActiveScene };

export type SidebarMode = "expanded" | "compact";

/** What collapsing the sidebar leaves behind: an icon rail or nothing. */
export type SidebarCollapsedStyle = "rail" | "hidden";

/**
 * Where open tabs live: in the sidebar under the tags ("vertical"), or as a
 * browser-style strip above the content with only tags in the sidebar.
 */
export type TabLayout = "vertical" | "horizontal";

/** Whether the sidebar's leftmost Library drawer is open, and in which layout. */
export type LibraryMode = "closed" | "compact" | "wide" | "settings";

/**
 * Everything the UI reads and does. Created once by `createAppStore()` and
 * provided through `AppContext`; components call `useApp()`.
 *
 * Accessors are Solid signals or memos: call them (`app.notes()`). Actions
 * are plain functions, safe to call from event handlers.
 */
export type AppStore = {
  // ---------------------------------------------------------------- app
  appearance: Accessor<Appearance>;
  setAppearance: (appearance: Appearance) => void;
  /** The Excalidraw theme: the app's appearance, or its opposite when flipped. */
  canvasAppearance: Accessor<Appearance>;
  /** Flips the canvas between matching and opposing the app's appearance. */
  toggleCanvasTheme: () => void;
  /** Theme of the Library drawer, separate from every space's theme. */
  libraryTint: Accessor<SpaceCustomTheme>;
  setLibraryTint: (tint: SpaceCustomTheme) => void;
  /** Branch name in dev builds, "" otherwise. */
  branch: string;

  // -------------------------------------------------------------- notes
  ready: Accessor<boolean>;
  notes: Accessor<Note[]>;
  notesById: Accessor<Map<string, Note>>;
  /** Latest notes without tracking, for event handlers and async code. */
  latestNotes: () => Note[];
  /** Replace the whole library (saves the diff). */
  commit: (next: Note[]) => void;
  update: (id: string, change: (note: Note) => Note) => void;
  create: (kind: NoteKind) => void;
  /** A new note with a copy of a template note's content. */
  createFromTemplate: (templateId: string) => void;
  renameNote: (id: string, title: string) => void;
  /** Asks first, unless an extension's note deleter takes over. */
  deleteNote: (id: string) => void;
  /** Asks first; deletes every note carrying the tag from this device. */
  deleteNotesWithTag: (tag: string) => void;
  /** Asks first; deletes every untitled note without content from this device. */
  deleteEmptyNotes: () => void;
  /** Add the tag if missing, remove it if present. */
  toggleTag: (id: string, tag: string) => void;
  /** Add a tag. */
  tagNote: (id: string, tag: string) => void;
  exportNote: (svg?: boolean) => Promise<void>;
  /** Opens the file picker for Markdown and Excalidraw imports, and the extensions' file importers. */
  openImport: () => void;
  /** `at` is the scene point a dropped file lands on. */
  importFile: (file?: File, at?: { x: number; y: number }) => Promise<void>;
  /** "Saved locally", "Saving…", "Save failed". */
  saveStatus: Accessor<string>;
  /** When each note was last opened, by id. */
  lastOpened: Accessor<Record<string, number>>;
  /** Bumps only when a note's `opened:` time-tag bucket changes. */
  openedBucket: Accessor<number>;
  /** Today's date string; changes at midnight (time tags depend on it). */
  today: Accessor<string>;

  // ------------------------------------------------------ spaces + tabs
  spacesState: Accessor<SpacesState>;
  spaces: Accessor<Space[]>;
  activeSpace: Accessor<Space>;
  /** Switch to a space by id; restores the note it last showed. */
  switchSpace: (id: string) => void;
  /** Switch to the neighbouring space (-1 left, +1 right). False at the ends. */
  switchSpaceBy: (delta: number) => boolean;
  addSpace: (options?: {
    name?: string;
    theme?: SpaceTheme;
    customTheme?: SpaceCustomTheme;
    icon?: string;
  }) => void;
  editSpace: (id: string, change: Partial<Omit<Space, "id">>) => void;
  /** Space id whose theme editor is open, or null. */
  editingThemeSpaceId: Accessor<string | null>;
  /** Opens the theme editor for a space, or for the Library (`libraryThemeId`). */
  openThemeEditor: (spaceId?: string) => void;
  closeThemeEditor: () => void;
  /** Asks first. The last space can't be deleted. */
  deleteSpace: (id: string) => void;
  moveSpace: (id: string, targetId: string, after: boolean) => void;
  /** Moves a note's tab from the active space to another space and switches there. */
  moveTabToSpace: (noteId: string, spaceId: string) => void;
  /** Moves a note's tab between any two spaces (optionally before/after a target tab) without switching active space. */
  moveTabBetweenSpaces: (
    noteId: string,
    fromSpaceId: string,
    toSpaceId: string,
    targetId?: string,
    after?: boolean,
  ) => void;
  essentials: Accessor<Tab[]>;
  toggleEssential: (key: TabKey) => void;
  /** Pinned tabs of the active space. */
  pinnedTabs: Accessor<Tab[]>;
  togglePin: (key: TabKey) => void;
  /** Open tabs of the active space (kept, then preview). */
  tabs: Accessor<Tab[]>;
  /** Resolve a tab key to a rendered Tab, if its note or page exists. */
  tabOf: (key: TabKey) => Tab | undefined;
  /** The currently shown tab, if any. */
  activeTab: Accessor<Tab | undefined>;
  previewTabId: Accessor<TabKey | null>;
  /** The active space's shown tab key: `note:<id>`, `page:<id>`, or null for All notes. */
  active: Accessor<TabKey | null>;
  activeNote: Accessor<Note | undefined>;
  /** True while the AI activity page is shown. */
  showingActivity: Accessor<boolean>;
  /**
   * Show a note or tab (accepts a raw note id or a TabKey). `element` scrolls
   * the canvas to and selects that element. `keep` keeps the tab instead of
   * using the preview tab. null shows All notes.
   */
  open: (id: string | null, element?: string, keep?: boolean) => void;
  keepTab: (key: TabKey) => void;
  closeTab: (key: TabKey) => void;
  moveTab: (
    key: TabKey,
    targetKey: TabKey,
    after: boolean,
    spaceId?: string,
  ) => void;
  reopenTab: () => void;
  /** Back/forward through the notes shown in this space. */
  canGoBack: Accessor<boolean>;
  canGoForward: Accessor<boolean>;
  goBack: () => void;
  goForward: () => void;
  /** Saved tag queries (folders) of the active space. */
  savedQueries: Accessor<readonly SavedQuery[]>;
  setSavedQueries: (
    change: (queries: SavedQuery[]) => SavedQuery[],
  ) => void;

  // ------------------------------------------------------------ sidebar
  sidebarMode: Accessor<SidebarMode>;
  setSidebarMode: (mode: SidebarMode) => void;
  /** Toggles compact mode: the sidebar hides until the left edge is hovered. */
  toggleSidebar: () => void;
  /** Collapsed: the sidebar is a narrow icon rail. */
  sidebarCollapsed: Accessor<boolean>;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebarCollapsed: () => void;
  /** What a collapsed sidebar leaves: the icon rail, or nothing (hover the edge). */
  collapsedStyle: Accessor<SidebarCollapsedStyle>;
  setCollapsedStyle: (style: SidebarCollapsedStyle) => void;
  toggleCollapsedStyle: () => void;
  tabLayout: Accessor<TabLayout>;
  setTabLayout: (layout: TabLayout) => void;
  toggleTabLayout: () => void;
  sidebarWidth: Accessor<number>;
  setSidebarWidth: (width: number) => void;
  libraryMode: Accessor<LibraryMode>;
  setLibraryMode: (mode: LibraryMode) => void;
  /** The user's keybinding overrides, persisted. */
  keybindings: Accessor<KeybindingOverride[]>;
  /** Replaces a command's default keys with one combo (`""` unbinds it). */
  setKeybinding: (commandId: string, combo: string) => void;
  /** Back to the command's default keys. */
  resetKeybinding: (commandId: string) => void;
  resetAllKeybindings: () => void;
  /** Whether the user changed the command's keys. */
  keybindingCustomized: (commandId: string) => boolean;

  // --------------------------------------------------------------- tags
  /** The property catalog: definitions, derived readers and types. */
  properties: PropertyCatalog;
  /** Defines a property of the user's. `preset` fixes the id (synced state). Null with a message when refused. */
  createProperty: (
    name: string,
    type: PropertyType,
    preset?: Pick<Property, "id" | "key" | "icon" | "showOnCard" | "hideWhenEmpty">,
  ) => Property | null;
  saveProperty: (property: Property) => boolean;
  deleteProperty: (id: string) => void;
  /** The user/agent write path: refuses readonly and hidden properties. */
  setProperty: (
    noteId: string,
    id: string,
    value: PropertyValue | undefined,
  ) => boolean;
  addPropertyOption: (id: string, name: string) => PropertyOption | null;
  /** Every tag, from the tags property's options and the notes, with its look. */
  tagOptions: Accessor<SidebarTag[]>;
  tagOptionsByName: Accessor<Map<string, SidebarTag>>;
  /** Asks for a name, then adds the tag to the tags property. */
  promptAddTag: () => void;
  /** Asks first; removes the tag from every note and the sidebar. */
  deleteTag: (tag: string) => void;
  /** Asks for a new name; renames the tag on every note and the sidebar. */
  renameTag: (tag: string, onRenamed?: (tag: string) => void) => void;
  /** Renames a tag without asking. Throws a readable Error. Returns the new name. */
  renameTagTo: (tag: string, value: string) => string;
  /** Adds a tag option without asking. Throws if it is already there. */
  addTag: (tag: string, appearance?: TagAppearance) => void;
  copiedTag: Accessor<SidebarTag | null>;
  setCopiedTag: (tag: SidebarTag | null) => void;
  /** Tag whose customize dialog is open. */
  editingTag: Accessor<string | null>;
  setEditingTag: (tag: string | null) => void;
  /** Normalized tags hidden on All notes cards. */
  hiddenOverviewTags: Accessor<string[]>;
  setHiddenOverviewTags: (tags: string[]) => void;
  tagIconNames: readonly TagIcon[];

  // ---------------------------------------------------------- All notes
  filter: Accessor<string>;
  setFilter: (filter: string) => void;
  overviewResults: Accessor<{ note: Note; match?: ExcalidrawElement }[]>;

  // -------------------------------------------------------------- views
  markdownPreview: Accessor<boolean>;
  setMarkdownPreview: (preview: boolean) => void;
  /** The open canvas's Excalidraw API, when a canvas is shown. */
  canvasApi: Accessor<ExcalidrawImperativeAPI | null>;
  setCanvasApi: (api: ExcalidrawImperativeAPI | null) => void;
  /** Canvas onChange: saves the scene into the note (debounced). */
  onCanvasChange: (
    noteId: string,
    elements: readonly ExcalidrawElement[],
    files: BinaryFiles,
  ) => void;
  /** Immediately commit any debounced canvas edits. */
  flushCanvasChanges: () => void;
  /** Element to focus once the canvas is ready (from search). Consumed by `focusPendingElement`. */
  focusPendingElement: (api: ExcalidrawImperativeAPI) => void;
  getActiveScene: () => ActiveScene;
  /** Shows a note changed by OneNote sync in the open canvas; `linksOnly` copies just customData. */
  reloadCanvas: (noteId: string, linksOnly?: boolean) => void;

  // ------------------------------------------------------------ palette
  paletteOpen: Accessor<boolean>;
  setPaletteOpen: (open: boolean) => void;
  paletteQuery: Accessor<string>;
  setPaletteQuery: (query: string) => void;
  commands: CommandService;
  /** Reads and hooks the agent extension's commands use (transitional, until services replace them). */
  agentHost: AgentHost;

  // ------------------------------------------------------------- Claude
  showClaude: Accessor<boolean>;
  setShowClaude: (show: boolean) => void;
  /** The Claude tab is shown: Claude takes over the content area. */
  claudeFullscreen: Accessor<boolean>;
  setClaudeFullscreen: (full: boolean) => void;
  /**
   * The conversation the Claude panel shows: the open note's, or the library
   * chat (`libraryChatId`) when no note is open. It stays on a running chat,
   * and on a finished one until the user navigates, so Claude opening notes
   * does not switch the panel away from the reply.
   */
  chatId: Accessor<string>;
  chatConversation: Accessor<Conversation | undefined>;
  /** Show the library chat in the panel until the user navigates. */
  openLibraryChat: () => void;
  drafts: Accessor<Record<string, string>>;
  setDraft: (chatId: string, text: string) => void;
  /** The chat Claude is answering in, if any. */
  runningChat: Accessor<string | null>;
  liveTurn: Accessor<LiveTurn | null>;
  stopping: Accessor<boolean>;
  send: (submission: PromptSubmission) => Promise<void>;
  stop: () => void;
  /** Save the current chat to the history and start an empty one. */
  newChat: (chatId: string) => void;
  /** Earlier chats, most recent first. */
  chatHistory: Accessor<SavedChat[]>;
  /** Reopen a saved chat; the current one goes to the history. */
  openSavedChat: (id: string) => void;
  deleteSavedChat: (id: string) => void;

  // ---------------------------------------------------------- AI index
  indexing: Accessor<boolean>;
  indexProgress: Accessor<string | null>;
  buildIndex: (noteId?: string, auto?: boolean) => Promise<void>;
  autoIndex: Accessor<boolean>;
  setAutoIndex: (on: boolean) => void;
  autoTag: Accessor<boolean>;
  setAutoTag: (on: boolean) => void;
  indexLog: Accessor<IndexLogEntry[]>;
  clearIndexLog: () => void;
  /** Opens the AI activity page as a kept tab. */
  showActivity: () => void;

  // ----------------------------------------------- messages and dialogs
  /** Transient status shown in the floating status pill. */
  message: Accessor<string>;
  setMessage: (message: string) => void;
  form: Accessor<Form | null>;
  ask: (form: Form) => void;
  closeForm: () => void;

  // ------------------------------------------------------- library files
  /** True while an operation (a sync) rewrites the library; editing is paused. */
  syncing: Accessor<boolean>;
  /** Lets the user pick a new notes folder; resolves to the folder in use. */
  changeLibraryFolder: () => Promise<string | null>;
  /** Migrates every note file in the library to the latest format on disk. */
  migrateNotes: () => Promise<void>;

  /** The extension engine: which extensions exist and which are on (Settings > Extensions). */
  extensionHost: ExtensionHost;
  /** The shared services provided to extensions and components (`ServicesContext`). */
  services: CoreServices;
  settingsOpen: Accessor<boolean>;
  settingsSection: Accessor<SettingsSection>;
  /** Open Settings at `section`, or at the section last shown. */
  openSettings: (section?: SettingsSection) => void;
  closeSettings: () => void;
  /** Asks for a title, then creates a canvas carrying `tags`. */
  createTagged: (
    tags: readonly string[],
    place: string,
    initial?: PropertyValues,
  ) => void;
};
