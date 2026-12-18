import type { Accessor, Component } from "solid-js";
import type { IconNode } from "@itonox/ui/Icon";
import type { NoteId } from "../notes/types";
import type { Json } from "../properties/types";

export type PageId = string;

/** What a tab shows. Serialized as `note:<id>` / `page:<id>`. */
export type TabRef =
  | { type: "note"; id: NoteId }
  | { type: "page"; id: PageId; state?: Json }; // state: e.g. which chat
/** The serialized form of a TabRef; what lists store. */
export type TabKey = string;

/** Owner → per-space data. Packages augment it (`@itonox/query` adds `query`). */
export interface SpaceData {}

/** Opaque look; the sidebar package defines and validates it. */
export type SpaceLook = {
  theme: string; // palette name, owned by @itonox/sidebar
  appearance?: "auto" | "light" | "dark";
  custom?: Record<string, number>; // color/grain knobs
  wallpaper?: string; // line pattern name, owned by @itonox/sidebar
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
  active: Accessor<Space>;
  activeTab: Accessor<Tab | undefined>;
  tabs: Accessor<Tab[]>;
  pinned: Accessor<Tab[]>;
  essentials: Accessor<Tab[]>;
  open: (ref: TabRef | null, opts?: { keep?: boolean; focus?: string }) => void;
  close: (key: TabKey) => void;
  keep: (key: TabKey) => void;
  move: (key: TabKey, targetKey: TabKey, after: boolean, spaceId?: string) => void;
  moveToSpace: (key: TabKey, spaceId: string) => void;
  togglePin: (key: TabKey) => void;
  toggleEssential: (key: TabKey) => void;
  reopenClosed: () => void;
  back: () => void;
  forward: () => void;
  switchTo: (spaceId: string) => void;
  switchBy: (delta: number) => boolean;
  add: (space: Partial<Space> & { name: string }) => Space;
  edit: (spaceId: string, change: (space: Space) => Space) => void;
  remove: (spaceId: string) => void;
  reorder: (spaceId: string, toIndex: number) => void;
  /** Change a package's per-space data (the query package's folders…). */
  setData: <O extends keyof SpaceData>(
    spaceId: string,
    owner: O,
    change: (data: SpaceData[O] | undefined) => SpaceData[O] | undefined,
  ) => void;
};
