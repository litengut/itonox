import type { Accessor } from "solid-js";
import type { ZodObject } from "zod";
import type { IconNode } from "@itonox/ui/Icon";
import type { NoteKind } from "../notes/types";
import type { PropertyId } from "../properties/types";
import type { PageId } from "../spaces/types";

/** Command id → argument type. Packages augment it for typed `execute`. */
export interface CommandArgs {
  "workbench.palette": void;
  "notes.new": { kind: NoteKind };
  "tabs.switchTo": { index: number };
}

export type CommandChoice = {
  title: string;
  args: unknown;
  icon?: IconNode;
  /** An option's look, drawn by its property's renderer. */
  look?: { property: PropertyId; option: string };
};

/** Who ran the command. Packages augment `CommandSources`. */
export interface CommandSources {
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
  /** Free string; groups the palette. */
  category?: string;
  icon?: IconNode;
  /** Shown/runnable only when true (context expression). */
  when?: string;
  /** Greyed out when false. */
  enabled?: string;
  /** Arguments as a zod schema. Required for commands the agent may call. */
  args?: ZodObject<any>;
  /** Makes the command an agent tool, named by its id. */
  agent?: {
    /** What the model reads to decide when to call it. */
    description: string;
    /** Past-tense step label in the chat, e.g. "Created note". */
    label: string;
    /** Arguments shown next to the label. */
    detail?: readonly string[];
  };
  /** The result goes back to the agent as the tool result; ignored elsewhere. */
  run: (
    args: Id extends keyof CommandArgs ? CommandArgs[Id] : unknown,
    ctx: CommandContext,
  ) => unknown;
  /** Sub-choices the palette lists after the title. */
  choices?: () => readonly CommandChoice[];
  /** Hidden from the palette (only keys/menus/agent run it). */
  palette?: false;
};

export type CommandService = {
  all: Accessor<readonly CommandSpec[]>;
  execute: <Id extends keyof CommandArgs>(
    id: Id,
    args?: CommandArgs[Id],
  ) => Promise<void>;
  isEnabled: (id: string) => boolean;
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
};

/** Persisted user overrides. */
export type KeybindingOverride =
  | { command: string; key: string; args?: unknown; when?: string } // add
  | { command: string; key: string; remove: true }; // unbind a default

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
}

export type ContextKeySpec<K extends keyof ContextKeys = keyof ContextKeys> = {
  key: K;
  value: Accessor<ContextKeys[K]>;
};

/** Reads a context key; unknown keys are undefined. */
export type ContextReader = (key: string) => unknown;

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
