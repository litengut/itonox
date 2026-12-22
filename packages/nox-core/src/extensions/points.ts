import type { Accessor, Component } from "solid-js";
import { createRegistry, type Disposer } from "../reactive/registry";
import type { Note, NoteKindSpec } from "../notes/types";
import type {
  PropertyContribution,
  AnyPropertyTypeSpec,
} from "../properties/types";
import type { PageSpec } from "../spaces/types";
import type {
  CommandSpec,
  ContextKeySpec,
  KeybindingSpec,
  MenuItemSpec,
} from "../commands/types";
import type {
  ConflictActionsEntry,
  DialogEntry,
  ExportTarget,
  FileImporter,
  NoteDeleter,
  SettingsSectionSpec,
  SyncLink,
  SyncProvider,
} from "./contributions";

/**
 * `Owned` marks points whose items' ids are checked against the contributing
 * extension's id at compile time (commands, pages, settings sections); the
 * host checks every point with an id at run time.
 */
export type ExtensionPoint<T, Owned extends boolean = false> = {
  id: string;
  /** Type-only marker for `Owned`; never set. */
  owned?: Owned;
  items: Accessor<readonly T[]>;
  /** Validate a contribution (e.g. unique ids). Throws to reject it. */
  validate?: (item: T, existing: readonly T[]) => void;
  /** Adds an item. Only `contributeTo` (the extension host) calls this. */
  register: (item: T) => Disposer;
};

export function defineExtensionPoint<T, Owned extends boolean = false>(
  id: string,
  options: { validate?: ExtensionPoint<T>["validate"] } = {},
): ExtensionPoint<T, Owned> {
  const registry = createRegistry<T>();
  const point: ExtensionPoint<T, Owned> = {
    id,
    items: registry.items,
    validate: options.validate,
    register: (item) => {
      point.validate?.(item, registry.current());
      return registry.register(item);
    },
  };
  return point;
}

/** Adds `item` to `point` on behalf of `owner`. Used by the extension host. */
export function contributeTo<T, Owned extends boolean>(
  point: ExtensionPoint<T, Owned>,
  item: T,
  owner: string,
): Disposer {
  const dispose = point.register(item);
  if ((typeof item === "object" && item !== null) || typeof item === "function")
    contributors.set(item, owner);
  return dispose;
}

const contributors = new WeakMap<object, string>();

/** The extension that contributed `item` (undefined for items registered directly). */
export function contributorOf(item: object): string | undefined {
  return contributors.get(item);
}

/** Rejects an item whose `field` value another item already has. */
export function unique<T>(
  field: string,
  get: (item: T) => unknown,
): (item: T, existing: readonly T[]) => void {
  return (item, existing) => {
    const value = get(item);
    if (value !== undefined && existing.some((other) => get(other) === value))
      throw new Error(`Duplicate ${field} "${String(value)}"`);
  };
}

export const points = {
  // notes
  noteKinds: defineExtensionPoint<NoteKindSpec>("noteKinds", {
    validate: unique("kind", (item) => item.kind),
  }),
  noteBanners: defineExtensionPoint<Component<{ note: Note }>>("noteBanners"),
  /** Panels below a note's content (Backlinks…); each renders nothing when it doesn't apply. */
  noteFooters: defineExtensionPoint<Component<{ note: Note }>>("noteFooters"),
  noteDeleters: defineExtensionPoint<NoteDeleter>("noteDeleters"),
  /** What shared UI must know about notes a sync source links (see `SyncLink`). */
  syncLinks: defineExtensionPoint<SyncLink>("syncLinks", {
    validate: unique("sync link source", (item) => item.source),
  }),
  conflictActions:
    defineExtensionPoint<ConflictActionsEntry>("conflictActions"),
  importers: defineExtensionPoint<FileImporter>("importers", {
    validate: unique("id", (item) => item.id),
  }),
  exporters: defineExtensionPoint<ExportTarget>("exporters", {
    validate: unique("id", (item) => item.id),
  }),
  // properties
  properties: defineExtensionPoint<PropertyContribution>("properties", {
    validate: unique("property id", (item) => item.property.id),
  }),
  propertyTypes: defineExtensionPoint<AnyPropertyTypeSpec>("propertyTypes", {
    validate: unique("property type id", (item) => item.id),
  }),
  // workbench
  pages: defineExtensionPoint<PageSpec, true>("pages", {
    validate: unique("page id", (item) => item.id),
  }),
  commands: defineExtensionPoint<CommandSpec, true>("commands", {
    validate: (item, existing) => {
      unique<CommandSpec>("command id", (entry) => entry.id)(item, existing);
      unique<CommandSpec>("agent tool name", (entry) =>
        entry.agent ? (entry.agent.name ?? entry.id) : undefined,
      )(item, existing);
    },
  }),
  keybindings: defineExtensionPoint<KeybindingSpec>("keybindings"),
  menus: defineExtensionPoint<MenuItemSpec>("menus"),
  contextKeys: defineExtensionPoint<ContextKeySpec>("contextKeys", {
    validate: unique("context key", (item) => item.key),
  }),
  dialogs: defineExtensionPoint<DialogEntry>("dialogs"),
  settingsSections: defineExtensionPoint<SettingsSectionSpec, true>(
    "settingsSections",
    { validate: unique("settings section id", (item) => item.id) },
  ),
  syncProviders: defineExtensionPoint<SyncProvider>("syncProviders", {
    validate: unique("sync provider id", (item) => item.id),
  }),
} as const;
