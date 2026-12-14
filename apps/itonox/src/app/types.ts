import type { ItonoxBridge } from "../../bridge";
import type { PDFExportSettings } from "@itonox/pdf/export";
import type { OneNoteOpenTarget } from "../../onenote/links";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type {
  BinaryFiles,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";
import type { Accessor } from "solid-js";
import type { AgentStep, Conversation, Note } from "../notes";
import type { Category, TagColor, TagIcon } from "../sidebarModel";
import type { DataTagSetting } from "../tags/dataTags";
import type { PropertyDefinition, PropertyOption, PropertyType, PropertyValue, PropertyValues, ScalarType } from "../properties/types";
import type { TagGroup } from "../tags/tagGroups";
import type { OneNoteSectionTarget } from "../../onenote/types";
import type { PromptEffort, PromptModel } from "../ui/models";
import type { IconNode } from "../ui/Icon";
import type { GitRemote, GitSettings, GitStatus, GitTestResult } from "../../bridge";
import type { Space, SpaceCustomTheme, SpacesState } from "./spaces";

export type Appearance = "light" | "dark";
export type TagAppearance = Partial<
  Pick<Category, "color" | "icon" | "folder" | "parents">
>;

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

/** The PDF import page picker, open while a dropped or chosen PDF waits. */
export type PdfImportRequest = {
  name: string;
  count: number;
  /** Renders a small preview of a 1-based page as a data URL. */
  thumbnail: (page: number) => Promise<string>;
  /** Throw an Error to show its message and keep the dialog open. */
  confirm: (pages: number[], columns: number, crop: string) => void;
  cancel: () => void;
};

export type PromptAttachment =
  | { name: string; text: string }
  | { name: string; mediaType: string; data: string };

export type PromptSubmission = {
  text: string;
  attachments: PromptAttachment[];
  effort: PromptEffort;
  model?: PromptModel;
};

export type LiveTurn = { chatId: string; steps: AgentStep[]; text: string };

/** An earlier Claude sidebar chat, kept so it can be reopened. */
export type SavedChat = {
  id: string;
  title: string;
  /** When its last message was sent. */
  updated: number;
  conversation: Conversation;
};

export type IndexLogEntry = {
  id: string;
  at: number;
  kind?: "index" | "chat";
  auto: boolean;
  model: string;
  durationMs: number;
  error?: string;
  prompt?: string;
  stopped?: boolean;
  actions?: number;
  tokens?: number;
  notes: {
    id: string;
    title: string;
    description?: string;
    added: string[];
    skipped?: boolean;
  }[];
};

export const commandGroups = [
  "Quick actions",
  "Current note",
  "Canvas",
  "Spaces",
  "Workspace",
  "Tags",
  "Claude",
  "Settings and sync",
] as const;

export type LayoutCommand = {
  /** Optional stable ID for keybinding lookup/overrides. */
  id?: string;
  group: (typeof commandGroups)[number];
  label: string;
  icon: IconNode;
  run: () => void;
  /** Shortcut like "Shift+J" (shown as ⌘⇧J); handled by the app's key handler. */
  shortcut?: string;
  /** Shown instead of the label derived from `shortcut` (e.g. "Ctrl+Alt+C"). */
  shortcutLabel?: string;
  /** Tinted icon background, for commands that stand for a tag. */
  color?: TagColor;
  /**
   * Choices listed only once the query starts with this command's label.
   * Selecting the command, or pressing Tab on it, completes the label.
   */
  options?: LayoutCommand[];
};

export type ActiveScene = {
  elements: readonly ExcalidrawElement[];
  files: BinaryFiles;
  background: string;
};

export type SidebarMode = "expanded" | "compact";

/** What collapsing the sidebar leaves behind: an icon rail or nothing. */
export type SidebarCollapsedStyle = "rail" | "hidden";

/**
 * Where open tabs live: in the sidebar under the tags ("vertical"), or as a
 * browser-style strip above the content with only tags in the sidebar.
 */
export type TabLayout = "vertical" | "horizontal";

export type OneNoteAutoSync = boolean | "force" | "pull";

export type SettingsSection =
  | "appearance"
  | "sidebar"
  | "claude"
  | "onenote"
  | "git"
  | "storage"
  | "tags";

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
  /** Title of the window, with the branch in dev builds. */
  appTitle: string;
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
  create: (kind: Note["kind"]) => void;
  renameNote: (id: string, title: string) => void;
  /** Asks first; OneNote pages get the OneNote delete dialog. */
  deleteNote: (id: string) => void;
  /** Asks first; deletes every note carrying the tag from this device. */
  deleteNotesWithTag: (tag: string) => void;
  /** Add the tag if missing, remove it if present. */
  toggleTag: (id: string, tag: string) => void;
  /** Add a tag (and upload to OneNote for `onenote/…` tags). */
  tagNote: (id: string, tag: string) => void;
  exportNote: (svg?: boolean) => Promise<void>;
  /** Opens the file picker for PDF, Markdown, or Excalidraw imports. */
  openImport: () => void;
  /** `at` is the scene point a dropped file lands on. */
  importFile: (file?: File, at?: { x: number; y: number }) => Promise<void>;
  pdfImport: Accessor<PdfImportRequest | null>;
  closePdfImport: () => void;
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
    theme?: Space["theme"];
    customTheme?: Space["customTheme"];
    icon?: Space["icon"];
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
  essentials: Accessor<Note[]>;
  toggleEssential: (id: string) => void;
  /** Pinned notes of the active space. */
  pinnedTabs: Accessor<Note[]>;
  togglePin: (id: string) => void;
  /** Open tabs of the active space (kept, then preview). The activity tab is a Note-shaped stub. */
  tabs: Accessor<Note[]>;
  previewTabId: Accessor<string | null>;
  /** The active space's shown tab id: a note id, the activity tab id, or null for All notes. */
  active: Accessor<string | null>;
  activeNote: Accessor<Note | undefined>;
  /** True while the AI activity page is shown. */
  showingActivity: Accessor<boolean>;
  /**
   * Show a note. `element` scrolls the canvas to and selects that element.
   * `keep` keeps the tab instead of using the preview tab. null shows All notes.
   */
  open: (id: string | null, element?: string, keep?: boolean) => void;
  keepTab: (id: string) => void;
  closeTab: (id: string) => void;
  moveTab: (
    id: string,
    targetId: string,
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
  savedQueries: Accessor<Space["queries"]>;
  setSavedQueries: (change: (queries: Space["queries"]) => Space["queries"]) => void;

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
  /** User-customized keyboard shortcut overrides (`shortcutId -> canonical combo`, `""` = unbound). */
  keybindings: Accessor<Record<string, string>>;
  setKeybinding: (id: string, combo: string) => void;
  resetKeybinding: (id: string) => void;
  resetAllKeybindings: () => void;

  // --------------------------------------------------------------- tags
  /** Tags shown in the sidebar and suggestions, with their colors and icons. */
  propertyDefinitions: Accessor<PropertyDefinition[]>;
  createProperty: (name: string, type: PropertyType, itemType?: ScalarType) => PropertyDefinition | null;
  saveProperty: (def: PropertyDefinition) => boolean;
  deleteProperty: (id: string) => void;
  setProperty: (noteId: string, id: string, value: PropertyValue | undefined) => boolean;
  addPropertyOption: (id: string, name: string) => PropertyOption | null;
  categories: Accessor<Category[]>;
  categoriesByName: Accessor<Map<string, Category>>;
  /** Display and folder settings of `name:value` tags, one per name. */
  dataTagSettings: Accessor<DataTagSetting[]>;
  dataTagSettingsByKey: Accessor<Map<string, DataTagSetting>>;
  /** User-made tag groups, in order (the OneNote group is built in). */
  tagGroups: Accessor<TagGroup[]>;
  /** Asks for a name; `members` (tag entry ids) move into the new group. */
  addTagGroup: (members?: string[]) => void;
  renameTagGroup: (id: string) => void;
  /** Its tags become ungrouped. */
  deleteTagGroup: (id: string) => void;
  /** Moves a tag entry (see `tagEntryId`) into a group, or out with null. */
  setTagGroup: (entryId: string, groupId: string | null) => void;
  moveTagGroup: (id: string, offset: number) => void;
  /** Merges into a name's settings; unset fields fall back to the defaults. */
  setDataTagSetting: (
    key: string,
    change: Partial<Omit<DataTagSetting, "key">>,
  ) => void;
  addCategory: () => void;
  removeCategory: (tag: string) => void;
  setTagAppearance: (tag: string, appearance: TagAppearance) => void;
  /** Asks first; removes the tag from every note and the sidebar. */
  deleteTag: (tag: string) => void;
  /** Asks for a new name; renames the tag on every note and the sidebar. */
  renameTag: (tag: string, onRenamed?: (tag: string) => void) => void;
  /** Renames a tag without asking. Throws a readable Error. Returns the new name. */
  renameTagTo: (tag: string, value: string) => string;
  /** Adds a tag to the sidebar without asking. Throws if it is already there. */
  addTag: (tag: string, appearance?: TagAppearance) => void;
  copiedTag: Accessor<Category | null>;
  setCopiedTag: (tag: Category | null) => void;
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
  commands: Accessor<LayoutCommand[]>;

  // ------------------------------------------------------------- Claude
  showClaude: Accessor<boolean>;
  setShowClaude: (show: boolean) => void;
  /** Claude takes over the content area, like a dedicated chat app. */
  claudeFullscreen: Accessor<boolean>;
  setClaudeFullscreen: (full: boolean) => void;
  /**
   * The conversation the Claude panel shows: the open note's, or the library
   * chat (`libraryChatId`) when no note is open. It stays on a running chat,
   * and on a finished one until the user navigates, so Claude opening notes
   * does not switch the panel away from the reply.
   */
  chatId: Accessor<string>;
  /** The note `chatId` belongs to; undefined for the library chat. */
  chatNote: Accessor<Note | undefined>;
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

  // ---------------------------------------------------------------- Git
  syncing: Accessor<boolean>;
  syncNotes: () => Promise<void>;
  gitForm: Accessor<GitSettings | null>;
  /** Last known sync state; null until first loaded. */
  gitStatus: Accessor<GitStatus | null>;
  refreshGitStatus: () => Promise<void>;
  testGit: (settings: GitRemote) => Promise<GitTestResult>;
  showGitSettings: () => Promise<void>;
  /** Lets the user pick a new notes folder; resolves to the folder in use. */
  changeLibraryFolder: () => Promise<string | null>;
  closeGitSettings: () => void;
  saveGitSettings: (settings: GitSettings) => Promise<void>;

  // ------------------------------------------------------------ OneNote
  /** Bumped after every OneNote sync so status readers refresh. */
  oneNoteSyncVersion: Accessor<number>;
  bumpOneNoteSync: () => void;
  settingsOpen: Accessor<boolean>;
  settingsSection: Accessor<SettingsSection>;
  setSettingsSection: (section: SettingsSection) => void;
  /** True when Settings was opened to start a OneNote sync right away. */
  /**
   * Sync OneNote when Settings opens: "force" re-downloads every section,
   * "pull" only downloads and uploads nothing.
   */
  settingsAutoSync: Accessor<OneNoteAutoSync>;
  openSettings: (autoSync?: OneNoteAutoSync, section?: SettingsSection) => void;
  closeSettings: () => void;
  uploadToOneNote: (noteId: string, section: OneNoteSectionTarget) => Promise<void>;
  createInOneNote: (section: OneNoteSectionTarget) => void;
  /** Asks for a title, then creates a canvas carrying `tags`. */
  createTagged: (tags: readonly string[], place: string, initial?: PropertyValues) => void;
  /** Open a notebook, group, section or page in OneNote (app, else web). */
  openInOneNote: (target: OneNoteOpenTarget) => Promise<void>;
  oneNoteExportOpen: Accessor<boolean>;
  setOneNoteExportOpen: (open: boolean) => void;
  pdfExportOpen: Accessor<boolean>;
  setPdfExportOpen: (open: boolean) => void;
  exportCanvasToPdf: (
    options: PDFExportSettings & {
      theme: "light" | "dark";
      selectedOnly: boolean;
    },
  ) => ReturnType<ItonoxBridge["exportPdf"]>;
  /** Publishes the open canvas as an image to a SharePoint section copy. */
  exportDrawingToOneNote: (
    sectionPath: string,
  ) => ReturnType<ItonoxBridge["publishDrawing"]>;
  /** Note whose OneNote delete dialog is open. */
  deleteOneNoteTarget: Accessor<Note | null>;
  closeDeleteOneNote: () => void;
  /** Deletes the local copy, or (remote) the OneNote page too. Throws with a readable message. */
  confirmDeleteOneNote: (remote: boolean) => Promise<void>;
};
