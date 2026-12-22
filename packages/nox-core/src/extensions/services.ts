import { createContext, useContext, type Accessor } from "solid-js";
import type {
  ChangeOrigin,
  Note,
  NoteId,
  NoteKind,
  NoteKinds,
  NoteOf,
  SearchPart,
} from "../notes/types";
import type {
  Property,
  PropertyCatalog,
  PropertyId,
  PropertyOption,
  PropertyType,
  PropertyValue,
  PropertyValues,
} from "../properties/types";
import type { SpacesService } from "../spaces/types";
import type { CommandService, KeybindingOverrides } from "../commands/types";
import type { Appearance } from "../register";
import type { SettingsSection } from "../settingsSections";
import type { AnyExtension } from "./extension";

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

export type NoteService = {
  all: Accessor<readonly Note[]>;
  byId: Accessor<ReadonlyMap<NoteId, Note>>;
  get: (id: NoteId) => Note | undefined;
  /** Untracked; includes unflushed writes. */
  latest: () => readonly Note[];
  /** Apply initial fields over the kind's defaults and set kind, created and modified. */
  create: <K extends NoteKind>(
    kind: K,
    init?: { properties?: PropertyValues } & Partial<NoteKinds[K]>,
  ) => NoteOf<K>;
  /**
   * A new note of `kind` with its defaults, shown in its own tab. Does nothing
   * before the library has loaded. `create` makes a note without showing it.
   */
  createAndOpen: (kind: NoteKind) => void;
  /**
   * A new note with a copy of a template note's content, shown in its own tab.
   * Does nothing before the library has loaded.
   */
  createFromTemplate: (templateId: NoteId) => void;
  /** Asks for a title, then creates a canvas carrying `tags`. */
  createTagged: (
    tags: readonly string[],
    place: string,
    initial?: PropertyValues,
  ) => void;
  /** The user's own edit of a note, from its editor or a control: like `update`, and keeps its preview tab open. */
  edit: (id: NoteId, change: (note: Note) => Note) => void;
  /** Any change, including owner-written hidden properties; bumps `modified`. */
  update: (
    id: NoteId,
    change: (note: Note) => Note,
    origin?: ChangeOrigin,
  ) => void;
  /** The user/agent path: refuses readonly and hidden properties. */
  setProperty: (
    id: NoteId,
    prop: PropertyId,
    value: PropertyValue | undefined,
  ) => boolean;
  rename: (id: NoteId, title: string) => void;
  /** Deletes the note without asking, or asks first (an extension's note deleter may take over) with `ask`. */
  remove: (id: NoteId, opts?: { ask?: boolean }) => void;
  /** Asks first; deletes every note carrying the tag from this device. */
  removeTagged: (tag: string) => void;
  /** Asks first; deletes every untitled note without content from this device. */
  removeEmpty: () => void;
  /** Bulk change (sync). */
  commit: (next: readonly Note[], origin: ChangeOrigin) => void;
  /** Waits for pending saves; false when the last one failed. */
  saved: () => Promise<boolean>;
  /** "Saved locally", "Saving…", "Save failed". */
  saveStatus: Accessor<string>;
  /** When each note was last opened, by id. */
  lastOpened: Accessor<Record<NoteId, number>>;
  /** Bumps only when a note's `opened:` time-tag bucket changes. */
  openedBucket: Accessor<number>;
  /** Today's date string; changes at midnight (time tags depend on it). */
  today: Accessor<string>;
};

/**
 * The property edits the UI and the agent make, on top of the catalog
 * (`properties`). The catalog throws readable Errors; here they become a
 * message and a refusal.
 */
export type PropertyActions = {
  /** Defines a property of the user's. `preset` fixes the id (synced state). Null with a message when refused. */
  createProperty: (
    name: string,
    type: PropertyType,
    preset?: Pick<Property, "id" | "key" | "icon" | "showOnCard" | "hideWhenEmpty">,
  ) => Property | null;
  saveProperty: (property: Property) => boolean;
  deleteProperty: (id: PropertyId) => void;
  /** The user/agent write path: refuses readonly and hidden properties. */
  setProperty: (
    noteId: NoteId,
    id: PropertyId,
    value: PropertyValue | undefined,
  ) => boolean;
  addPropertyOption: (id: PropertyId, name: string) => PropertyOption | null;
};

/** The All notes view: its filter and the notes that match it. */
export type OverviewService = {
  filter: Accessor<string>;
  setFilter: (filter: string) => void;
  results: Accessor<{ note: Note; match?: SearchPart }[]>;
};

export type UiService = {
  /** The shown space's appearance, else the app's. */
  appearance: Accessor<Appearance>;
  setAppearance: (appearance: Appearance) => void;
  /** The open text prompt dialog, if any. */
  form: Accessor<Form | null>;
  ask: (form: Form) => void;
  closeForm: () => void;
  /** Shows `text` in the floating status pill; an empty text clears it. */
  message: (text: string) => void;
  /** Transient status shown in the floating status pill. */
  messageText: Accessor<string>;
  paletteOpen: Accessor<boolean>;
  setPaletteOpen: (open: boolean) => void;
  paletteQuery: Accessor<string>;
  setPaletteQuery: (query: string) => void;
  /** Open Settings at `section`, or at the section last shown. */
  openSettings: (section?: SettingsSection) => void;
  closeSettings: () => void;
  settingsOpen: Accessor<boolean>;
  settingsSection: Accessor<SettingsSection>;
  /** The open Markdown note shows its preview instead of the editor. */
  markdownPreview: Accessor<boolean>;
  setMarkdownPreview: (preview: boolean) => void;
};

export type LibraryService = {
  ready: Accessor<boolean>;
  /** True while an operation (a sync) rewrites the library; editing is paused. */
  busy: Accessor<boolean>;
  /** Runs `task` with editing paused; undefined without running while another operation runs. */
  withLock: <T>(task: () => Promise<T>) => Promise<T | undefined>;
  reload: () => Promise<void>;
  /** Lets the user pick a new notes folder; resolves to the folder in use. */
  changeFolder: () => Promise<string | null>;
  /** Migrates every note file in the library to the latest format on disk. */
  migrate: () => Promise<void>;
};

/**
 * The part of Claude's chat that packages below the agent use. The agent
 * package adds the rest of the chat's surface to this interface.
 */
export interface ChatService {
  setShowClaude: (show: boolean) => void;
  /** The chat Claude is answering in, if any. */
  runningChat: Accessor<string | null>;
  /** Sends `text` as a prompt, without attachments and with the default effort. */
  prompt: (text: string) => Promise<void>;
}

/** One run of the AI index, or one chat turn, as the activity log lists it. */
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

/**
 * The AI index (summaries and tags Claude writes for the notes) and its
 * activity log. The agent package provides it. Declared here because the
 * Library page and the Overview, which sit beside the agent, show it.
 */
export type AiIndexService = {
  indexing: Accessor<boolean>;
  indexProgress: Accessor<string | null>;
  /** Indexes every note that needs it, or just `noteId`; `auto` marks a run the app started itself. */
  buildIndex: (noteId?: string, auto?: boolean) => Promise<void>;
  autoIndex: Accessor<boolean>;
  setAutoIndex: (on: boolean) => void;
  autoTag: Accessor<boolean>;
  setAutoTag: (on: boolean) => void;
  indexLog: Accessor<IndexLogEntry[]>;
  clearIndexLog: () => void;
  /** Opens the AI activity page as a kept tab. */
  showActivity: () => void;
};

/**
 * The part of the sidebar's layout that packages beside it (the agent, which
 * changes the layout on request) use. The sidebar package adds the rest of its
 * surface to this interface.
 */
export interface SidebarService {
  mode: Accessor<"expanded" | "compact">;
  setMode: (mode: "expanded" | "compact") => void;
  /** Collapsed: the sidebar is a narrow icon rail. */
  collapsed: Accessor<boolean>;
  setCollapsed: (collapsed: boolean) => void;
  /** What a collapsed sidebar leaves: the icon rail, or nothing (hover the edge). */
  collapsedStyle: Accessor<"rail" | "hidden">;
  setCollapsedStyle: (style: "rail" | "hidden") => void;
  tabLayout: Accessor<"vertical" | "horizontal">;
  setTabLayout: (layout: "vertical" | "horizontal") => void;
}

/**
 * The part of the extension engine the app reads: which extensions exist and which are on.
 * Method signatures, so the host's narrower registered ids stay assignable.
 */
export interface ExtensionsService {
  /** The user's on/off choice (always true for locked extensions). Reactive. */
  enabled(id: string): boolean;
  /** Whether the extension is running now (enabled and its requirements are). Reactive. */
  active(id: string): boolean;
  setEnabled(id: string, on: boolean): void;
  list(): readonly AnyExtension[];
}

/** Open interface: packages add their own services by augmentation. */
export interface Services {
  notes: NoteService;
  properties: PropertyCatalog;
  propertyActions: PropertyActions;
  spaces: SpacesService;
  commands: CommandService;
  keybindings: KeybindingOverrides;
  ui: UiService;
  library: LibraryService;
  overview: OverviewService;
  /** The extension engine: which extensions exist and which are on (Settings > Extensions). */
  extensions: ExtensionsService;
  chat: ChatService;
  aiIndex: AiIndexService;
  sidebar: SidebarService;
}

/**
 * The services the app provides before any extension activates, as `name: true`
 * entries. Open: packages that declare a service the app provides add theirs in
 * their `augment.ts`. These are present, not optional, in `useServices()`.
 */
export interface AppProvidedServices {
  notes: true;
  properties: true;
  propertyActions: true;
  spaces: true;
  commands: true;
  keybindings: true;
  ui: true;
  library: true;
  overview: true;
  extensions: true;
  chat: true;
  aiIndex: true;
  sidebar: true;
}

/** Names of the services the app provides before any extension activates. */
export type CoreProvidedServices = Extract<keyof AppProvidedServices, keyof Services>;

/**
 * The services object provided to the app (`ServicesContext` / `useServices()`):
 * the services the app provides are present; extension-provided services are
 * optional because their extension may be disabled.
 */
export type CoreServices = Pick<Services, CoreProvidedServices> & Partial<Services>;

/**
 * Service name -> id of the extension that provides it. A package that adds a
 * service to `Services` also adds its owner here (in its `augment.ts`), so the
 * service is required, not optional, for extensions that `requires` the owner.
 */
export interface ServiceOwners {}

type OwnedServiceNames<Requires extends readonly string[]> = {
  [N in Extract<keyof ServiceOwners, keyof Services>]: ServiceOwners[N] extends Requires[number] ? N : never;
}[Extract<keyof ServiceOwners, keyof Services>];

/**
 * What `ext.services` holds for an extension that requires `Requires`: the
 * core services the app provides, plus the services of required extensions;
 * everything else is optional. Plain `Partial<Services>` when not specific.
 */
export type ServicesFor<Requires extends readonly string[]> = string extends Requires[number]
  ? Partial<Services>
  : Pick<Services, CoreProvidedServices> & Partial<Services> & Pick<Services, OwnedServiceNames<Requires>>;

export const ServicesContext = createContext<CoreServices>();

export function useServices(): CoreServices {
  const services = useContext(ServicesContext);
  if (!services) throw new Error("useServices() outside a ServicesContext");
  return services;
}

/** The note shown in the active tab, if any. */
export function activeNoteOf(
  services: Pick<Services, "notes" | "spaces">,
): Note | undefined {
  const tab = services.spaces.activeTab();
  return tab?.ref.type === "note" ? services.notes.get(tab.ref.id) : undefined;
}
