import { createRoot, createSignal } from "solid-js";
import { z } from "zod";
import {
  extensionBridge,
} from "../extensions";
import { readPreference, writePreference } from "../preferences";
import type { EventBus, CoreEvents } from "../reactive/events";
import type { Disposer } from "../reactive/registry";
import type { PreferenceStore } from "../storage/contract";
import { contributeTo, type ExtensionPoint } from "./points";
import type { Register } from "../register";
import type { Services, ServicesFor } from "./services";

export type ExtensionBridge = ReturnType<typeof extensionBridge>;

export type Logger = {
  debug: (message: string, ...details: unknown[]) => void;
  info: (message: string, ...details: unknown[]) => void;
  warn: (message: string, ...details: unknown[]) => void;
  error: (message: string, ...details: unknown[]) => void;
};

/** The ids an extension may use for what it contributes: its own, or prefixed by it. */
export type OwnerId<Id extends string, Locked extends boolean> = Locked extends true
  ? string
  : Id | `${Id}.${string}` | `${Id}:${string}`;

/** Requires an owned point's item id (or its property's id) to be one the owner may use. */
export type OwnerConstraint<T, Owner extends string> = T extends {
  property: { id: string };
}
  ? { property: { id: Owner } }
  : T extends { id: string }
    ? { id: Owner }
    : unknown;

export type Extension<
  Id extends string = string,
  Requires extends readonly string[] = readonly string[],
  Locked extends boolean = boolean,
> = {
  /** Also the owner of its properties, its channel and its command prefix. */
  id: Id;
  name: string;
  description?: string;
  /** Whether a fresh install has it on. Default true. */
  defaultEnabled?: boolean;
  /** Always on and not listed in Settings (built-in property types, note kinds). May contribute any id. */
  locked?: Locked;
  /**
   * Ids of extensions this one needs active (activation order + disable cascade).
   * They must come earlier in the app's list; `checkExtensions` verifies that.
   */
  requires?: Requires;
  /**
   * Contributions that explain data already saved in notes (a sync link, an
   * embed's code block). They stay while the extension is off, because the
   * notes still hold that data. No services: nothing here may do work.
   */
  always?(ext: Pick<ExtensionContext<Id, Locked>, "id" | "contribute">): void;
  activate(ext: ExtensionContext<Id, Locked, ServicesFor<Requires>>): void;
};

/** Any extension, whatever its id and requirements. */
export type AnyExtension = Extension;

export type ExtensionContext<
  Id extends string = string,
  Locked extends boolean = boolean,
  Available extends Partial<Services> = Partial<Services>,
> = {
  id: Id;
  /** Items with an `id` must use the extension's id as owner prefix (unless it is locked). */
  contribute<T, Owned extends boolean>(
    point: ExtensionPoint<T, Owned>,
    item: NoInfer<T> &
      (Owned extends true ? OwnerConstraint<NoInfer<T>, OwnerId<Id, Locked>> : unknown),
  ): Disposer;
  on: <E extends keyof CoreEvents>(
    event: E,
    fn: (payload: CoreEvents[E]) => void,
  ) => Disposer;
  /** Any disposer (an effect, a timer, a package-owned registration). */
  track: (dispose: Disposer) => Disposer;
  /** The services provided so far: a package's own appear once its extension has activated. */
  services: Available;
  /** Offer a service under a name a package added to `Services`; removed on disable. */
  provide<N extends keyof Services>(name: N, service: Services[N]): Disposer;
  /** Per-extension preferences, namespaced under `ext.<id>.`. */
  preferences: PreferenceStore;
  /** Calls into this extension's main-process half. */
  main: ExtensionBridge;
  log: Logger;
};

/** Keeps the literal id and requirements, so the app's list can be checked. */
export function defineExtension<
  const Id extends string,
  const Requires extends readonly string[] = [],
  const Locked extends boolean = false,
>(
  extension: Extension<Id, Requires, Locked>,
): Extension<Id, Requires, Locked> {
  return extension;
}

type MissingRequirements<E extends AnyExtension, Before extends string> = Exclude<
  NonNullable<E["requires"]>[number],
  Before
>;

/** What `CheckOrder` resolves to when an extension needs one that is not listed before it. */
export type ExtensionOrderError<Id extends string, Missing extends string> = {
  error: `Extension "${Id}" requires "${Missing}", which must be listed before it`;
  extension: Id;
  missing: Missing;
};

/**
 * The list itself when every `requires` id appears earlier in it, otherwise an
 * `ExtensionOrderError` naming the extension and the missing id.
 */
export type CheckOrder<
  List extends readonly AnyExtension[],
  Before extends string = never,
> = List extends readonly [
  infer Head extends AnyExtension,
  ...infer Rest extends readonly AnyExtension[],
]
  ? [MissingRequirements<Head, Before>] extends [never]
    ? CheckOrder<Rest, Before | Head["id"]> extends infer Checked
      ? Checked extends ExtensionOrderError<string, string>
        ? Checked
        : List
      : never
    : ExtensionOrderError<Head["id"], MissingRequirements<Head, Before>>
  : List;

/** Returns the list unchanged; a requirement listed after (or without) its extension is a type error. */
export function checkExtensions<const List extends readonly AnyExtension[]>(
  list: List & CheckOrder<List>,
): List {
  return list;
}

/** The app's extension list, as registered with `Register["extensions"]`. */
export type RegisteredExtensions = Register extends {
  extensions: infer List extends readonly AnyExtension[];
}
  ? List
  : readonly AnyExtension[];

/** The ids of the registered extensions (`string` until the app registers its list). */
export type ExtensionId = RegisteredExtensions[number]["id"];

export type ExtensionHost<List extends readonly AnyExtension[] = RegisteredExtensions> = {
  install: (
    extensions: List | readonly [],
    services: Partial<Services>,
    opts?: {
      onError?: (id: string, error: unknown) => void;
    },
  ) => Disposer;
  /** The user's on/off choice (always true for locked extensions). Reactive. */
  enabled: (id: List[number]["id"]) => boolean;
  /** Whether the extension is running now (enabled and its requirements are). Reactive. */
  active: (id: List[number]["id"]) => boolean;
  setEnabled: (id: List[number]["id"], on: boolean) => void;
  list: () => List | readonly [];
  /** Emit a core event to the extensions' listeners (`ext.on`). */
  emit: EventBus["emit"];
};

/** The preference key holding `{ [extensionId]: boolean }`. */
export const extensionsPreferenceKey = "extensions";
const enabledSchema = z.record(z.string(), z.boolean());

const defaultPreferences: PreferenceStore = {
  get: (key) => readPreference(key),
  set: (key, value) => writePreference(key, value),
};

export function namespacedPreferences(
  store: PreferenceStore,
  id: string,
): PreferenceStore {
  const prefix = `ext.${id}.`;
  return {
    get: (key) => store.get(prefix + key),
    set: (key, value) => store.set(prefix + key, value),
  };
}

function createLogger(id: string): Logger {
  const tag = `[ext:${id}]`;
  return {
    debug: (message, ...details) => console.debug(tag, message, ...details),
    info: (message, ...details) => console.info(tag, message, ...details),
    warn: (message, ...details) => console.warn(tag, message, ...details),
    error: (message, ...details) => console.error(tag, message, ...details),
  };
}

function ownerOf(item: unknown): string | undefined {
  if (!item || typeof item !== "object") return undefined;
  const record = item as { id?: unknown; property?: { id?: unknown } };
  if (typeof record.id === "string") return record.id;
  if (typeof record.property?.id === "string") return record.property.id;
  return undefined;
}

function checkPrefix(extensionId: string, point: string, item: unknown) {
  const id = ownerOf(item);
  if (id === undefined) return;
  if (
    id === extensionId ||
    id.startsWith(`${extensionId}.`) ||
    id.startsWith(`${extensionId}:`)
  )
    return;
  throw new Error(
    `Extension "${extensionId}" cannot contribute "${id}" to ${point}: ids must be "${extensionId}" or start with "${extensionId}." or "${extensionId}:"`,
  );
}

export function createExtensionHost<
  List extends readonly AnyExtension[] = RegisteredExtensions,
>(options: {
  events: EventBus;
  preferences?: PreferenceStore;
  main?: (id: string) => ExtensionBridge;
}): ExtensionHost<List> {
  const { events } = options;
  const preferences = options.preferences ?? defaultPreferences;
  const bridge = options.main ?? ((id: string) => extensionBridge(id));

  let registered: List | readonly [] = [];
  let installed: readonly AnyExtension[] = [];
  let sharedServices: Partial<Services> | undefined;
  let onError: (id: string, error: unknown) => void = () => {};
  const running = new Map<string, Disposer>();
  /** Registrations made by `always`, kept until the host is uninstalled. */
  const permanent: Disposer[] = [];
  const [enabledState, setEnabledState] = createSignal<Record<string, boolean>>(
    {},
    { ownedWrite: true },
  );
  const [activeState, setActiveState] = createSignal<ReadonlySet<string>>(
    new Set(),
    { ownedWrite: true },
  );

  function readEnabled(): Record<string, boolean> {
    const saved = enabledSchema.safeParse(preferences.get(extensionsPreferenceKey));
    return saved.success ? { ...saved.data } : {};
  }

  function isEnabled(extension: AnyExtension, enabled: Record<string, boolean>) {
    if (extension.locked) return true;
    return enabled[extension.id] ?? extension.defaultEnabled ?? true;
  }

  function activate(extension: AnyExtension, services: Partial<Services>) {
    // Each activation gets its own root, so memos and effects it creates are
    // disposed together with its registrations.
    createRoot((disposeRoot) => {
      const disposers: Disposer[] = [];
      const track = (disposer: Disposer) => {
        disposers.push(disposer);
        return disposer;
      };
      const ext: ExtensionContext = {
        id: extension.id,
        track,
        contribute: (point, item) => {
          if (!extension.locked) checkPrefix(extension.id, point.id, item);
          return track(contributeTo(point, item, extension.id));
        },
        on: (event, fn) => track(events.on(event, fn)),
        services,
        provide: (name, service) => {
          if (services[name] !== undefined)
            throw new Error(`Service "${String(name)}" is already provided.`);
          services[name] = service;
          return track(() => {
            if (services[name] === service) delete services[name];
          });
        },
        preferences: namespacedPreferences(preferences, extension.id),
        main: bridge(extension.id),
        log: createLogger(extension.id),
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
      running.set(extension.id, dispose);
      try {
        extension.activate(ext);
      } catch (error) {
        console.error(`Extension ${extension.id}: activate failed`, error);
        running.delete(extension.id);
        dispose();
        onError(extension.id, error);
      }
    });
  }

  function contributeAlways(extension: AnyExtension) {
    try {
      extension.always?.({
        id: extension.id,
        contribute: (point, item) => {
          if (!extension.locked) checkPrefix(extension.id, point.id, item);
          const dispose = contributeTo(point, item, extension.id);
          permanent.push(dispose);
          return dispose;
        },
      });
    } catch (error) {
      console.error(`Extension ${extension.id}: always failed`, error);
      onError(extension.id, error);
    }
  }

  function deactivate(id: string) {
    const dispose = running.get(id);
    if (!dispose) return;
    running.delete(id);
    dispose();
  }

  function reconcile(enabled: Record<string, boolean>) {
    if (!sharedServices) return;
    setEnabledState(enabled);
    const shouldRun = (extension: AnyExtension) =>
      isEnabled(extension, enabled) &&
      (extension.requires ?? []).every((id) => running.has(id));
    // Deactivate (dependents first) until nothing running has lost a requirement.
    for (let changed = true; changed; ) {
      changed = false;
      for (const extension of [...installed].reverse())
        if (running.has(extension.id) && !shouldRun(extension)) {
          deactivate(extension.id);
          changed = true;
        }
    }
    for (const extension of installed)
      if (!running.has(extension.id) && shouldRun(extension))
        activate(extension, sharedServices);
    setActiveState(new Set<string>(running.keys()));
  }

  return {
    install(extensions, services, opts) {
      registered = extensions;
      installed = extensions;
      sharedServices = services;
      onError = opts?.onError ?? (() => {});
      for (const extension of installed) contributeAlways(extension);
      reconcile(readEnabled());
      return () => {
        for (const extension of [...installed].reverse()) deactivate(extension.id);
        for (const dispose of permanent.splice(0).reverse()) dispose();
        registered = [];
        installed = [];
        sharedServices = undefined;
        setActiveState(new Set<string>());
      };
    },
    enabled(id) {
      const extension = installed.find((item) => item.id === id);
      return extension ? isEnabled(extension, enabledState()) : false;
    },
    active: (id) => activeState().has(id),
    setEnabled(id, on) {
      const extension = installed.find((item) => item.id === id);
      if (!extension || extension.locked) return;
      const next = { ...readEnabled(), [id]: on };
      preferences.set(extensionsPreferenceKey, next);
      reconcile(next);
    },
    list: () => registered,
    emit: events.emit,
  };
}
