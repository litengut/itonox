import type { Accessor, Component } from "solid-js";
import type { IconNode } from "@nox/ui/Icon";
import type { Note, NoteId } from "../notes/types";
import type { Json } from "../properties/types";

export type PageId = string;

/** What a tab shows. Serialized as `note:<id>` / `page:<id>`. */
export type TabRef =
  | { type: "note"; id: NoteId }
  | { type: "page"; id: PageId; state?: Json }; // state: e.g. which chat
/** The serialized form of a TabRef; what lists store. */
export type TabKey = string;

/** Owner → per-space data. Packages augment it (`@nox/query` adds `query`). */
export interface SpaceData {}

/** Opaque look; the sidebar package defines and validates it. */
export type SpaceLook = {
  theme: string; // palette name, owned by @nox/sidebar
  appearance?: "auto" | "light" | "dark";
  custom?: Record<string, number>; // color/grain knobs
};

export type Space = {
  id: string;
  name: string;
  /** Icon name; the sidebar maps and validates it. */
  icon: string;
  look: SpaceLook;
  /** Kept tabs, in order. */
  tabs: TabKey[];
  /** Replaced by the next single-click open. */
  preview: TabKey | null;
  /** Stay when closed. */
  pinned: TabKey[];
  /** Data packages keep per space, by owner. Opaque to core. */
  data?: { [Owner in keyof SpaceData]?: SpaceData[Owner] };
  /** null = All notes. */
  active: TabKey | null;
};

export type SpacesState = {
  version: 2;
  spaces: Space[];
  activeId: string;
  /** Shared by every space. */
  essentials: TabKey[];
};

/** Back/forward history of one space; in memory. */
export type History = { stack: (TabKey | null)[]; index: number };

export type PageSpec = {
  id: PageId; // "claude", "ai-activity"
  title: (state?: Json) => string;
  icon: IconNode;
  view: Component<{ state?: Json; active: boolean }>;
  /** One instance per space (Claude), or many with different state. */
  singleton?: boolean;
};

/** What the sidebar renders; resolved from a TabRef, never stored. */
export type Tab = {
  key: TabKey;
  ref: TabRef;
  title: string;
  icon: IconNode;
  view: Component<{ active: boolean }>;
};

export type SpacesService = {
  state: Accessor<SpacesState>;
  /** The shown space. */
  active: Accessor<Space>;
  /** The active space's shown tab key: `note:<id>`, `page:<id>`, or null for All notes. */
  activeKey: Accessor<TabKey | null>;
  /** The currently shown tab, if any. */
  activeTab: Accessor<Tab | undefined>;
  /** The note shown in the active tab, if any. */
  activeNote: Accessor<Note | undefined>;
  /** Open tabs of the active space (kept, then preview). */
  tabs: Accessor<Tab[]>;
  /** Pinned tabs of the active space. */
  pinned: Accessor<Tab[]>;
  essentials: Accessor<Tab[]>;
  /** The preview tab of the active space, unless it is also kept. */
  previewKey: Accessor<TabKey | null>;
  /** Resolve a tab key to a rendered Tab, if its note or page exists. */
  tabOf: (key: TabKey) => Tab | undefined;
  /**
   * Shows a tab; `null` shows All notes. `focus` scrolls the canvas to and
   * selects that element. `keep` keeps the tab instead of using the preview tab.
   */
  open: (ref: TabRef | null, opts?: { keep?: boolean; focus?: string }) => void;
  close: (key: TabKey) => void;
  keep: (key: TabKey) => void;
  move: (key: TabKey, targetKey: TabKey, after: boolean, spaceId?: string) => void;
  /** Moves a note's tab from the active space to another space and switches there. */
  moveToSpace: (key: TabKey, spaceId: string) => void;
  /** Moves a tab between any two spaces (optionally before/after a target tab) without switching active space. */
  moveBetweenSpaces: (
    key: TabKey,
    fromSpaceId: string,
    toSpaceId: string,
    targetKey?: TabKey,
    after?: boolean,
  ) => void;
  togglePin: (key: TabKey) => void;
  toggleEssential: (key: TabKey) => void;
  reopenClosed: () => void;
  /** Back/forward through the notes shown in this space. */
  back: () => void;
  forward: () => void;
  canGoBack: Accessor<boolean>;
  canGoForward: Accessor<boolean>;
  switchTo: (spaceId: string) => void;
  /** Switch to the neighbouring space (-1 left, +1 right). False at the ends. */
  switchBy: (delta: number) => boolean;
  add: (space: Partial<Space> & { name: string }) => Space;
  /**
   * Adds a space and switches to it. It takes the first theme and icon no
   * space uses yet, with a random custom look, unless `icon` says otherwise.
   */
  create: (options?: { name?: string; icon?: string }) => void;
  edit: (spaceId: string, change: (space: Space) => Space) => void;
  /** Changes the shown space; the change adds no history entry. */
  editActive: (change: (space: Space) => Space) => void;
  /** Asks first. The last space can't be deleted. */
  remove: (spaceId: string) => void;
  reorder: (spaceId: string, toIndex: number) => void;
  /** Moves a space before (or, with `after`, behind) another one. */
  moveSpace: (spaceId: string, targetId: string, after: boolean) => void;
  /** Change a package's per-space data (the query package's folders…). */
  setData: <O extends keyof SpaceData>(
    spaceId: string,
    owner: O,
    change: (data: SpaceData[O] | undefined) => SpaceData[O] | undefined,
  ) => void;
  /** The spaces, always up to date (not the signal): includes unflushed writes. */
  latest: () => SpacesState;
  /** The open note's ID, always up to date (not the signal). */
  latestActiveNoteId: () => NoteId | null;
};
