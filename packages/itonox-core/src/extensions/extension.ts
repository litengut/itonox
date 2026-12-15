import { createRoot, createSignal } from "solid-js";
import {
  extensionBridge,
  registerAgentTools,
  registerCommands,
  type AgentTool,
  type CommandFactory,
} from "../extensions";
import { registerShortcut, type ShortcutDefinition } from "../keybindings";
import type { ExtensionApp } from "./app";
import { readPreference, writePreference } from "../preferences";
import type { EventBus, CoreEvents } from "../reactive/events";
import type { Disposer } from "../reactive/registry";
import type { PreferenceStore } from "../storage/contract";
import { contributeTo, type ExtensionPoint } from "./points";
import type { Services } from "./services";

export type ExtensionBridge = ReturnType<typeof extensionBridge>;

export type Logger = {
  debug: (message: string, ...details: unknown[]) => void;
  info: (message: string, ...details: unknown[]) => void;
  warn: (message: string, ...details: unknown[]) => void;
  error: (message: string, ...details: unknown[]) => void;
};

export type Extension = {
  /** Also the owner of its properties, its channel and its command prefix. */
  id: string;
  name: string;
  description?: string;
  /** Whether a fresh install has it on. Default true. */
  defaultEnabled?: boolean;
  /** Always on and not listed in Settings (built-in property types, note kinds). */
  locked?: boolean;
  /** Ids of extensions this one needs active (activation order + disable cascade). */
  requires?: string[];
  activate: (ext: ExtensionContext) => void;
};

export type ExtensionContext = {
  id: string;
  contribute: <T>(point: ExtensionPoint<T>, item: T) => Disposer;
  on: <E extends keyof CoreEvents>(
    event: E,
    fn: (payload: CoreEvents[E]) => void,
  ) => Disposer;
  /** Any disposer (an effect, a timer, a package-owned registration). */
  track: (dispose: Disposer) => Disposer;
  services: Services;
  /** Offer a service under a name a package added to `Services`; removed on disable. */
  provide: <N extends keyof Services>(name: N, service: Services[N]) => Disposer;
  /** Per-extension preferences, namespaced under `ext.<id>.`. */
  preferences: PreferenceStore;
  /** Calls into this extension's main-process half. */
  main: ExtensionBridge;
  log: Logger;
  /** @deprecated Transitional narrow app API; removed in phase 6 when services replace it. */
  app: ExtensionApp;
  /** @deprecated Transitional: command factories until commands are contributions (phase 6). */
  registerCommands: (factory: CommandFactory) => Disposer;
  /** @deprecated Transitional: agent tools until commands are agent tools (phase 6). */
  registerAgentTools: (tools: readonly AgentTool[]) => Disposer;
  /** @deprecated Transitional: shortcuts until keybindings are contributions (phase 6). */
  registerShortcut: (def: ShortcutDefinition, before?: string) => Disposer;
};

export function defineExtension(extension: Extension): Extension {
  return extension;
}

export type ExtensionHost = {
  install: (
    extensions: readonly Extension[],
    services: Services,
    opts?: {
      /** Transitional: the narrow app API handed to extensions as `ext.app`. */
      app?: ExtensionApp;
      onError?: (id: string, error: unknown) => void;
    },
  ) => Disposer;
  /** The user's on/off choice (always true for locked extensions). Reactive. */
  enabled: (id: string) => boolean;
  /** Whether the extension is running now (enabled and its requirements are). Reactive. */
  active: (id: string) => boolean;
  setEnabled: (id: string, on: boolean) => void;
  list: () => readonly Extension[];
  /** Emit a core event to the extensions' listeners (`ext.on`). */
  emit: EventBus["emit"];
};

/** The preference key holding `{ [extensionId]: boolean }`. */
export const extensionsPreferenceKey = "extensions";

const defaultPreferences: PreferenceStore = {
  get: <T>(key: string) => readPreference<T>(key),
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

export function createExtensionHost(options: {
  events: EventBus;
  preferences?: PreferenceStore;
  main?: (id: string) => ExtensionBridge;
}): ExtensionHost {
  const { events } = options;
  const preferences = options.preferences ?? defaultPreferences;
  const bridge = options.main ?? ((id: string) => extensionBridge(id));

  let installed: readonly Extension[] = [];
  let sharedServices: Services | undefined;
  let sharedApp: ExtensionApp | undefined;
  let onError: (id: string, error: unknown) => void = () => {};
  const running = new Map<string, Disposer>();
  const [enabledState, setEnabledState] = createSignal<Record<string, boolean>>(
    {},
    { ownedWrite: true },
  );
  const [activeState, setActiveState] = createSignal<ReadonlySet<string>>(
    new Set(),
    { ownedWrite: true },
  );

  function readEnabled(): Record<string, boolean> {
    const saved = preferences.get<unknown>(extensionsPreferenceKey);
    return saved && typeof saved === "object" && !Array.isArray(saved)
      ? { ...(saved as Record<string, boolean>) }
      : {};
  }

  function isEnabled(extension: Extension) {
    if (extension.locked) return true;
    return enabledState()[extension.id] ?? extension.defaultEnabled ?? true;
  }

  function activate(extension: Extension, services: Services) {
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
          services[name] = service;
          return track(() => {
            if (services[name] === service) delete (services as Partial<Services>)[name];
          });
        },
        preferences: namespacedPreferences(preferences, extension.id),
        main: bridge(extension.id),
        log: createLogger(extension.id),
        app: sharedApp as ExtensionApp,
        registerCommands: (factory) => track(registerCommands(factory)),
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

  function deactivate(id: string) {
    const dispose = running.get(id);
    if (!dispose) return;
    running.delete(id);
    dispose();
  }

  function shouldRun(extension: Extension) {
    return (
      isEnabled(extension) &&
      (extension.requires ?? []).every((id) => running.has(id))
    );
  }

  function reconcile() {
    if (!sharedServices) return;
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
      installed = extensions;
      sharedServices = services;
      sharedApp = opts?.app;
      onError = opts?.onError ?? (() => {});
      setEnabledState(readEnabled());
      reconcile();
      return () => {
        for (const extension of [...installed].reverse()) deactivate(extension.id);
        installed = [];
        sharedServices = undefined;
        sharedApp = undefined;
        setActiveState(new Set<string>());
      };
    },
    enabled(id) {
      const extension = installed.find((item) => item.id === id);
      enabledState();
      return extension ? isEnabled(extension) : false;
    },
    active: (id) => activeState().has(id),
    setEnabled(id, on) {
      const extension = installed.find((item) => item.id === id);
      if (!extension || extension.locked) return;
      const next = { ...readEnabled(), [id]: on };
      preferences.set(extensionsPreferenceKey, next);
      setEnabledState(next);
      reconcile();
    },
    list: () => installed,
    emit: events.emit,
  };
}
