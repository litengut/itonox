import type { Accessor } from "solid-js";
import type { ZodObject, ZodRawShape } from "zod";
import type { IconNode } from "@nox/ui/Icon";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { Note, NoteKind } from "../notes/types";
import type { PropertyId, PropertyValue } from "../properties/types";
import type { PageId } from "../spaces/types";

/** Command id → argument type. Packages augment it for typed `execute`. */
export interface CommandArgs {
  "workbench.palette": void;
  "notes.new": { kind: NoteKind };
  "tabs.switchTo": { index: number };
}

export type CommandChoice = {
  title: string;
  /**
   * The title when the palette lists this choice on its own, outside its
   * command (root search suggestions). Default: "<command title>: <title>".
   */
  searchTitle?: string;
  args: unknown;
  icon?: IconNode;
  /** An option's look, drawn by its property's renderer. */
  look?: { property: PropertyId; option: string };
};

/**
 * What a command run by the agent can use: the running chat and its helpers.
 * Defined here so packages below the agent can write agent tools.
 */
export type AgentTurn = {
  chatId: string;
  /** Runs `task` once the agent's reply has finished (e.g. work that pauses editing). */
  afterTurn: (task: () => void) => void;
  /** The note with this ID, else the open note; throws when there is none. Marks it as used by the chat. */
  note: (id?: string) => Note;
  /** Marks a note the command created or changed as used by the chat. */
  touch: (noteId: string) => void;
  /** Opens a canvas if needed and resolves with its live API. */
  canvas: (noteId: string) => Promise<ExcalidrawImperativeAPI>;
  /** Applies property values (by property ID or key) to a note, as create_note does. */
  withProperties: (note: Note, values?: Record<string, PropertyValue>) => Note;
};

/** Who ran the command. Packages augment `CommandSources`. */
export interface CommandSources {
  agent: AgentTurn;
  palette: {};
  key: { key: string };
  menu: { target: unknown };
  api: {};
}
export type CommandContext = {
  [S in keyof CommandSources]: { source: S } & CommandSources[S];
}[keyof CommandSources];

export type CommandSpec<Id extends string = string> = {
  /** Namespaced by owner: "git.sync". */
  id: Id;
  title: string;
  /** Hidden words the palette also matches ("trash" for "Delete note"). */
  keywords?: readonly string[];
  /** Free string; groups the palette. */
  category?: string;
  icon?: IconNode;
  /** Shown/runnable only when true (context expression). */
  when?: string;
  /** Greyed out when false. */
  enabled?: string;
  /** Arguments as a zod schema. Required for commands the agent may call. */
  args?: ZodObject<ZodRawShape>;
  /** Makes the command an agent tool, named by its id unless `name` says otherwise. */
  agent?: {
    /** The tool name the model sees. Defaults to the command id. */
    name?: string;
    /** What the model reads to decide when to call it. */
    description: string;
    /** Past-tense step label in the chat, e.g. "Created note". */
    label: string;
    /** Arguments shown next to the label. */
    detail?: readonly string[];
  };
  /**
   * The result goes back to the agent as the tool result; ignored elsewhere.
   * A method, so a command whose handler takes its schema's output fits the erased spec.
   */
  run(
    args: Id extends keyof CommandArgs ? CommandArgs[Id] : unknown,
    ctx: CommandContext,
  ): unknown;
  /** Sub-choices the palette lists after the title. */
  choices?: () => readonly CommandChoice[];
  /** Hidden from the palette (only keys/menus/agent run it). */
  palette?: false;
};

export type CommandService = {
  all: Accessor<readonly CommandSpec[]>;
  /**
   * Runs a command (when its `when` holds) and resolves with its result
   * (undefined when it did not run). `ctx` defaults to the api source.
   */
  execute: {
    <Id extends keyof CommandArgs>(
      id: Id,
      args?: CommandArgs[Id],
      ctx?: CommandContext,
    ): Promise<unknown>;
    (id: string, args?: unknown, ctx?: CommandContext): Promise<unknown>;
  };
  isEnabled: (id: string) => boolean;
  /** Whether a context expression holds now (empty = true). */
  holds: (when?: string) => boolean;
  /** Effective keybindings: contributed defaults with the user's overrides applied. */
  bindings: Accessor<readonly KeybindingSpec[]>;
  /** Label of the command's first effective key ("⌘K"), or "". */
  keyLabel: (id: string) => string;
};

export type KeybindingSpec = {
  /** Canonical combo: "Mod+Shift+J". */
  key: string;
  command: string;
  args?: unknown;
  when?: string;
  /** User overrides beat extensions, which beat builtins. */
  weight?: "builtin" | "extension" | "user";
  /**
   * Situations in which the key still runs. By default it is ignored while a
   * dialog is open ("modal"), while the library syncs ("syncing") and for
   * held-key repeats ("repeat"). The key is still swallowed when ignored.
   */
  allow?: readonly ("modal" | "syncing" | "repeat")[];
};

/** Persisted user overrides. */
export type KeybindingOverride =
  | { command: string; key: string; args?: unknown; when?: string } // add
  | { command: string; key: string; remove: true }; // unbind a default

/** The user's keybinding overrides: read, change and reset them. */
export type KeybindingOverrides = {
  /** The overrides, persisted. */
  overrides: Accessor<KeybindingOverride[]>;
  /** Replaces the command's default keys with `combo` ("" unbinds it). */
  set: (command: string, combo: string) => void;
  /** Back to the command's default keys. */
  reset: (command: string) => void;
  resetAll: () => void;
  /** Whether the user changed the command's keys. */
  isCustomized: (command: string) => boolean;
};

/** Context key → value type. Augmented by packages. */
export interface ContextKeys {
  modalOpen: boolean;
  paletteOpen: boolean;
  settingsOpen: boolean;
  inputFocused: boolean;
  activeTab: "note" | "page" | "none";
  activeNoteKind: string | undefined;
  activePage: PageId | undefined;
  spaceCount: number;
  /** The library has loaded. */
  libraryReady: boolean;
  /** A status message is showing. */
  hasMessage: boolean;
}

export type ContextKeySpec<K extends keyof ContextKeys = keyof ContextKeys> = {
  key: K;
  value: Accessor<ContextKeys[K]>;
};

/** Reads a context key; unknown keys are undefined. */
export type ContextReader = (key: string) => unknown;

/** Evaluates a `when` context expression against a live context reader. */
export type WhenEvaluator = (
  expression: string | undefined,
  read: ContextReader,
) => boolean;

export type MenuId =
  | "note/context"
  | "tab/context"
  | "space/context"
  | "sidebar/new"
  | "titlebar"
  | (string & {});

export type MenuItemSpec = {
  menu: MenuId;
  command: string;
  /** The note/tab/branch the menu opened on → command args. */
  args?: (target: unknown) => unknown;
  /** Separators between groups. */
  group?: string;
  order?: number;
  when?: string;
};
