/**
 * Built-in extensions: a static list of features the user can turn on and off
 * in Settings. Nothing is loaded dynamically. An extension's `activate` calls
 * the `register*` functions it needs; each returns a disposer that the
 * extension's context collects, so disabling the extension undoes everything
 * it registered and enabling it calls `activate` again.
 *
 * Registries are reactive lists; core and the feature packages only read them
 * (`settingsSections()`, `syncProviders()`, …). Registries owned by a feature
 * package (tags, sidebar, …) live in that package and are used through
 * `ext.track(registerX(...))`.
 */
import { createRoot, createSignal, type Accessor, type Component } from "solid-js";
import type { IconNode } from "@itonox/ui/Icon";
import { itonox } from "./bridge";
import { registerShortcut, type ShortcutDefinition } from "./keybindings";
import { readPreference, writePreference } from "./preferences";
import type { AppStore } from "./register";
import type { ActiveScene } from "./scene";
import type { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import type { BinaryFiles, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { z } from "zod";

export type Disposer = () => void;

// -------------------------------------------------------------- IPC bridge

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ApiMethods = Record<string, (...args: any[]) => Promise<unknown>>;

/**
 * Calls an extension's main-process handlers (`ext.handle` in its
 * `activateMain`) and listens to its events, over `ext:<id>:<name>` channels.
 */
export function extensionBridge<Api extends ApiMethods>(id: string) {
  return {
    invoke<K extends keyof Api & string>(
      method: K,
      ...args: Parameters<Api[K]>
    ): ReturnType<Api[K]> {
      return itonox.ext.invoke(id, method, ...args) as ReturnType<Api[K]>;
    },
    on<T>(event: string, listener: (payload: T) => void): Disposer {
      return itonox.ext.on(id, event, listener as (payload: unknown) => void);
    },
  };
}

// ------------------------------------------------------------------ registry

/** A reactive list that `register` adds to and whose disposer removes the entry again. */
export function createRegistry<T>() {
  // App setup and teardown register and dispose entries inside Solid owners.
  const [items, setItems] = createSignal<readonly T[]>([], { ownedWrite: true });
  function register(item: T): Disposer {
    // Wrap so registering the same value twice yields two removable entries.
    const entry = { item };
    entries.push(entry);
    setItems(() => entries.map((e) => e.item));
    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      const index = entries.indexOf(entry);
      if (index >= 0) entries.splice(index, 1);
      setItems(() => entries.map((e) => e.item));
    };
  }
  const entries: { item: T }[] = [];
  return { items: items as Accessor<readonly T[]>, register };
}

// ------------------------------------------------------------ narrow app API

type AppNote = AppStore extends { notes: () => readonly (infer N)[] } ? N : never;

/**
 * What an extension may do to the app. Deliberately small: extensions read
 * notes and change them through these calls, never through store internals.
 */
/** The app's one-field dialog. */
export type ExtensionForm = {
  title: string;
  /** Field label; an empty label shows a confirmation without a field. */
  label: string;
  value: string;
  detail?: string;
  confirmLabel?: string;
  destructive?: boolean;
  /** Throw an Error to show its message and keep the dialog open. */
  confirm: (value: string) => void;
  cancel?: () => void;
};

/** Elements to create, as `convertToExcalidrawElements` takes them. */
export type CanvasElementSkeletons = NonNullable<
  Parameters<typeof convertToExcalidrawElements>[0]
>;

export type ExtensionApp = {
  /** The notes (reactive). */
  notes: () => readonly AppNote[];
  /** The notes as of now, including writes not yet flushed (not reactive). */
  latestNotes: () => AppNote[];
  activeNote: () => AppNote | undefined;
  /** The open canvas's live scene. */
  activeScene: () => ActiveScene;
  /** The open canvas's theme and selected element ids (reactive where the canvas is). */
  canvasView: () => { theme: "light" | "dark"; selectedIds: Readonly<Record<string, boolean>> };
  /**
   * Adds elements to the open canvas, or to a new canvas titled `title` when
   * no canvas is open, and shows them. `elements` are laid out from (0, 0):
   * they are moved to `at`, or to the right of the canvas's content. Returns
   * the number of elements added.
   */
  insertCanvasElements: (options: {
    title: string;
    elements: CanvasElementSkeletons;
    files?: BinaryFiles;
    at?: { x: number; y: number };
  }) => number;
  /** Replace a note with `change(note)`; no-op for unknown ids. */
  updateNote: (id: string, change: (note: AppNote) => AppNote) => void;
  /** Remove a note from this device without asking, closing its tab. */
  removeNote: (id: string) => void;
  /** Replace the whole note list (bulk changes such as a sync) and save it. */
  commitNotes: (notes: AppNote[]) => void;
  /** Show a note changed outside the editor in its open canvas; `linksOnly` copies just customData. */
  reloadCanvas: (noteId: string, linksOnly?: boolean) => void;
  /** Open a note in the editor; `keep` keeps its tab instead of previewing it. */
  openNote: (id: string, elementId?: string, keep?: boolean) => void;
  /** Ask the user for a line of text (or, with an empty label, to confirm). */
  ask: (form: ExtensionForm) => void;
  showMessage: (text: string) => void;
  settingsOpen: () => boolean;
  openSettings: (section?: string) => void;
  closeSettings: () => void;
  /** True once the library has loaded. */
  ready: () => boolean;
  /** True while an operation holds the library lock (editing is paused). */
  libraryBusy: () => boolean;
  /**
   * Runs `task` with editing paused and every pending save written first.
   * Resolves to undefined without running it while another operation runs.
   */
  withLibraryLock: <T>(task: () => Promise<T>) => Promise<T | undefined>;
  /** Reads notes, spaces and tags from disk again, after the files changed underneath. */
  reloadLibrary: () => Promise<void>;
  /** Waits for pending note saves; false when the last one failed. */
  savesSettled: () => Promise<boolean>;
  /** The label of a shortcut's current keys (e.g. "⌘⇧G"), for a command's `shortcutLabel`. */
  shortcutLabel: (shortcutId: string) => string | undefined;
};

// ---------------------------------------------------- core-owned registries

export type SettingsSectionEntry = {
  id: string;
  label: string;
  /** Short line under the label in the Library's settings list. */
  hint: string;
  /** Longer line under the title at the top of the settings page. */
  description: string;
  icon: IconNode;
  /** The section body. `setBusy(true)` keeps Escape from closing Settings. */
  component: Component<{ setBusy: (busy: boolean) => void }>;
};
const settingsSectionRegistry = createRegistry<SettingsSectionEntry>();
export const extensionSettingsSections = settingsSectionRegistry.items;
export const registerSettingsSection = settingsSectionRegistry.register;

export type SyncStatus = {
  label: string;
  /** Tooltip for the footer. */
  title: string;
  icon: IconNode;
  busy: boolean;
  /** A dot instead of the icon: unsynced changes, or a failed sync. */
  dot?: "warning" | "danger";
};

/** A sync backend shown in the sidebar's sync footer (Git, extensions). */
export type SyncProvider = {
  id: string;
  label: string;
  /**
   * How strongly this provider speaks for the open note (or the library when
   * no note is open). The footer reports the highest; 0 means not at all.
   */
  relevance: (note: AppNote | undefined) => number;
  status: Accessor<SyncStatus>;
  sync: () => Promise<void> | void;
  /** Rows in the sync popover; `active` is true for the provider the footer reports. */
  Actions?: Component<{ active: boolean; close: () => void }>;
  /** Popover body (history, log) when this provider is the one reported. */
  Details?: Component<{ close: () => void }>;
};
/**
 * The provider the sync footer reports for the open note (or the library):
 * the most relevant one, the first registered on a tie.
 */
export function pickSyncProvider(
  providers: readonly SyncProvider[],
  note: AppNote | undefined,
): SyncProvider | undefined {
  let best: SyncProvider | undefined;
  let bestScore = -Infinity;
  for (const provider of providers) {
    const score = provider.relevance(note);
    if (score > bestScore) {
      best = provider;
      bestScore = score;
    }
  }
  return best;
}

const syncProviderRegistry = createRegistry<SyncProvider>();
export const syncProviders = syncProviderRegistry.items;
export const registerSyncProvider = syncProviderRegistry.register;

type AppCommand = AppStore extends { commands: () => readonly (infer C)[] } ? C : never;
/** Command palette entries; the factory runs inside the commands memo. */
export type CommandFactory = () => readonly AppCommand[];
const commandRegistry = createRegistry<CommandFactory>();
export const commandFactories = commandRegistry.items;
export const registerCommands = commandRegistry.register;

/** Shown above a note (canvas and Markdown). Renders nothing when it does not apply. */
export type NoteBanner = Component<{ note: AppNote }>;
const noteBannerRegistry = createRegistry<NoteBanner>();
export const noteBanners = noteBannerRegistry.items;
export const registerNoteBanner = noteBannerRegistry.register;

/** A button a source adds to the conflict banner (see `registerConflictActions`). */
export type ConflictAction = {
  label: string;
  primary?: boolean;
  run: () => void | Promise<void>;
};
type ConflictActionsEntry = {
  source: string;
  actions: (note: AppNote, other: AppNote | undefined) => ConflictAction[];
};
const conflictActionRegistry = createRegistry<ConflictActionsEntry>();
export const conflictActionEntries = conflictActionRegistry.items;
/** Extra banner actions for conflict copies made by `source`; `other` is the counterpart note. */
export const registerConflictActions = (
  source: string,
  actions: ConflictActionsEntry["actions"],
) => conflictActionRegistry.register({ source, actions });

/** An app-level dialog; `open` blocks the app's keyboard shortcuts while true. */
export type DialogEntry = { component: Component; open?: Accessor<boolean> };
const dialogRegistry = createRegistry<DialogEntry>();
export const dialogs = dialogRegistry.items;
export const registerDialog = dialogRegistry.register;

/** Called after notes were saved to disk (e.g. to schedule a commit). */
export type SavedListener = () => void;
const savedRegistry = createRegistry<SavedListener>();
export const savedListeners = savedRegistry.items;
export const registerOnSaved = savedRegistry.register;

/**
 * Takes over deleting a note, e.g. to offer deleting it at its source too.
 * Returns true when it handled the note; otherwise the app asks as usual.
 */
export type NoteDeleter = (note: AppNote) => boolean;
const noteDeleterRegistry = createRegistry<NoteDeleter>();
export const noteDeleters = noteDeleterRegistry.items;
export const registerNoteDeleter = noteDeleterRegistry.register;

/** Somewhere a canvas can be exported to (the agent's export_note lists these). */
export type ExportTarget = { id: string; label: string; run: () => void };
const exportTargetRegistry = createRegistry<ExportTarget>();
export const exportTargets = exportTargetRegistry.items;
export const registerExportTarget = exportTargetRegistry.register;

/**
 * Imports files of a type the app doesn't read itself (from the import
 * command, or dropped on a canvas). `at` is the drop point in scene
 * coordinates. Errors are shown to the user.
 */
export type FileImporter = {
  id: string;
  /** File name extensions, with the dot (".pdf"), for the file picker. */
  extensions: readonly string[];
  /** MIME types it reads, besides the extensions. */
  mimeTypes?: readonly string[];
  import: (file: File, at?: { x: number; y: number }) => Promise<void>;
};
const fileImporterRegistry = createRegistry<FileImporter>();
export const fileImporters = fileImporterRegistry.items;
export const registerFileImporter = fileImporterRegistry.register;

/** The registered importer for `file`, by MIME type or name extension. */
export function fileImporterFor(file: File, importers = fileImporters()) {
  const name = file.name.toLowerCase();
  return importers.find(
    (importer) =>
      (!!file.type && importer.mimeTypes?.includes(file.type)) ||
      importer.extensions.some((extension) => name.endsWith(extension.toLowerCase())),
  );
}

/** What an agent tool's handler may use besides the narrow app API. */
export type AgentToolContext = {
  app: ExtensionApp;
  /** Runs `task` once the agent's reply has finished (e.g. work that pauses editing). */
  afterTurn: (task: () => void) => void;
  /** The note with this ID, else the open note; throws when there is none. Marks it as used by the chat. */
  note: (id?: string) => AppNote;
  /** Marks a note the tool created or changed as used by the chat. */
  touch: (noteId: string) => void;
  /** Opens a canvas if needed and resolves with its live API. */
  canvas: (noteId: string) => Promise<ExcalidrawImperativeAPI>;
  /** Applies property values (by property ID or key) to a note, as create_note does. */
  withProperties: (note: AppNote, values?: Record<string, unknown>) => AppNote;
};

/**
 * A tool the AI agent can call. The schema and texts also travel to the main
 * process with each agent request (as JSON Schema, see `agentToolSpecs`) so it
 * can build the MCP server; the handler stays here and runs on a tool call.
 */
export type AgentTool<Shape extends z.ZodRawShape = z.ZodRawShape> = {
  name: string;
  description: string;
  /** Past-tense step label, e.g. "Created note". */
  label: string;
  /** Arguments shown next to the label: the first string one, else counts of the list ones. */
  detail?: readonly string[];
  /** A command-palette command ID this tool does instead when `run_command` runs that command. */
  commandId?: string;
  inputSchema: Shape;
  run: (args: z.output<z.ZodObject<Shape>>, ctx: AgentToolContext) => unknown;
};

/** Defines an agent tool with its handler's arguments typed by the schema. */
export function defineAgentTool<Shape extends z.ZodRawShape>(tool: AgentTool<Shape>): AgentTool {
  return tool as unknown as AgentTool;
}

/** Parses `args` with the tool's schema and runs it; throws for an unknown tool. */
export function callAgentTool(name: string, args: unknown, ctx: AgentToolContext) {
  const tool = agentTools().find((item) => item.name === name);
  if (!tool) throw new Error(`No tool named ${name}.`);
  return tool.run(z.object(tool.inputSchema).parse(args ?? {}), ctx);
}

/** A tool as the main process receives it: texts plus the schema as JSON Schema. */
export type AgentToolSpec = Pick<AgentTool, "name" | "description" | "label" | "detail"> & {
  inputSchema: Record<string, unknown>;
};

const agentToolRegistry = createRegistry<AgentTool>();
export const agentTools = agentToolRegistry.items;
export function registerAgentTools(tools: readonly AgentTool[]): Disposer {
  const disposers = tools.map((tool) => agentToolRegistry.register(tool));
  return () => disposers.forEach((dispose) => dispose());
}

/** The registered tools in a form that can cross to the main process. */
export function agentToolSpecs(tools = agentTools()): AgentToolSpec[] {
  return tools.map(({ name, description, label, detail, inputSchema }) => ({
    name,
    description,
    label,
    detail,
    inputSchema: (({ $schema: _, ...schema }) => schema)(
      z.toJSONSchema(z.object(inputSchema), { io: "input" }) as Record<string, unknown>,
    ),
  }));
}

// ---------------------------------------------------------------- extensions

export type ExtensionContext = {
  /** Collect a disposer (e.g. from a package-owned `registerX`); it runs on disable. */
  track: (disposer: Disposer) => Disposer;
  registerSettingsSection: (entry: SettingsSectionEntry) => Disposer;
  registerSyncProvider: (provider: SyncProvider) => Disposer;
  registerCommands: (factory: CommandFactory) => Disposer;
  registerNoteBanner: (banner: NoteBanner) => Disposer;
  registerConflictActions: (source: string, actions: ConflictActionsEntry["actions"]) => Disposer;
  registerDialog: (entry: DialogEntry) => Disposer;
  registerExportTarget: (target: ExportTarget) => Disposer;
  registerOnSaved: (listener: SavedListener) => Disposer;
  registerFileImporter: (importer: FileImporter) => Disposer;
  registerNoteDeleter: (deleter: NoteDeleter) => Disposer;
  registerAgentTools: (tools: readonly AgentTool[]) => Disposer;
  registerShortcut: (def: ShortcutDefinition, before?: string) => Disposer;
};

export type Extension = {
  id: string;
  name: string;
  description?: string;
  /** Whether a fresh install has it on. Default true. */
  defaultEnabled?: boolean;
  activate: (ext: ExtensionContext, app: ExtensionApp) => void;
};

export function defineExtension(extension: Extension): Extension {
  return extension;
}

const preferenceKey = "extensions";

function readEnabled(): Record<string, boolean> {
  const saved = readPreference<unknown>(preferenceKey);
  return saved && typeof saved === "object" && !Array.isArray(saved)
    ? { ...(saved as Record<string, boolean>) }
    : {};
}

type Active = { dispose: Disposer };

let installed: readonly Extension[] = [];
let installedApp: ExtensionApp | undefined;
const active = new Map<string, Active>();
const [enabledState, setEnabledState] = createSignal<Record<string, boolean>>({}, {
  ownedWrite: true,
});

function activate(extension: Extension, app: ExtensionApp) {
  if (active.has(extension.id)) return;
  // Each activation gets its own root, so memos and effects it creates are
  // disposed together with its registrations.
  createRoot((disposeRoot) => {
    const disposers: Disposer[] = [];
    const track = (disposer: Disposer) => {
      disposers.push(disposer);
      return disposer;
    };
    const ext: ExtensionContext = {
      track,
      registerSettingsSection: (entry) => track(registerSettingsSection(entry)),
      registerSyncProvider: (provider) => track(registerSyncProvider(provider)),
      registerCommands: (factory) => track(registerCommands(factory)),
      registerNoteBanner: (banner) => track(registerNoteBanner(banner)),
      registerConflictActions: (source, actions) =>
        track(registerConflictActions(source, actions)),
      registerDialog: (entry) => track(registerDialog(entry)),
      registerExportTarget: (target) => track(registerExportTarget(target)),
      registerOnSaved: (listener) => track(registerOnSaved(listener)),
      registerFileImporter: (importer) => track(registerFileImporter(importer)),
      registerNoteDeleter: (deleter) => track(registerNoteDeleter(deleter)),
      registerAgentTools: (tools) => track(registerAgentTools(tools)),
      registerShortcut: (def, before) => track(registerShortcut(def, before)),
    };
    const dispose = () => {
      for (const disposer of disposers.splice(0).reverse()) {
        try {
          disposer();
        } catch (error) {
          console.error(`Extension ${extension.id}: dispose failed`, error);
        }
      }
      disposeRoot();
    };
    active.set(extension.id, { dispose });
    try {
      extension.activate(ext, app);
    } catch (error) {
      console.error(`Extension ${extension.id}: activate failed`, error);
      active.delete(extension.id);
      dispose();
    }
  });
}

function deactivate(id: string) {
  const entry = active.get(id);
  if (!entry) return;
  active.delete(id);
  entry.dispose();
}

export function isExtensionEnabled(extension: Extension) {
  return enabledState()[extension.id] ?? extension.defaultEnabled ?? true;
}

/**
 * Activate the enabled built-in extensions. Call once at startup, before the
 * library loads, so their migrations and hooks are in place first. Returns a
 * disposer that deactivates them all.
 */
export function installExtensions(extensions: readonly Extension[], app: ExtensionApp): Disposer {
  installed = extensions;
  installedApp = app;
  const enabled = readEnabled();
  setEnabledState(enabled);
  for (const extension of extensions)
    if (enabled[extension.id] ?? extension.defaultEnabled ?? true) activate(extension, app);
  return () => {
    for (const id of [...active.keys()]) deactivate(id);
    installed = [];
    installedApp = undefined;
  };
}

/** The built-in extensions, for the Extensions section in Settings. */
export function builtinExtensions(): readonly Extension[] {
  enabledState();
  return installed;
}

export function setExtensionEnabled(id: string, enabled: boolean) {
  const extension = installed.find((item) => item.id === id);
  if (!extension) return;
  const next = { ...readEnabled(), [id]: enabled };
  writePreference(preferenceKey, next);
  setEnabledState(next);
  if (enabled && installedApp) activate(extension, installedApp);
  else if (!enabled) deactivate(id);
}

/** True while an extension's dialog is open (blocks the app's shortcuts). */
export function extensionDialogOpen() {
  return dialogs().some((entry) => entry.open?.() ?? false);
}
