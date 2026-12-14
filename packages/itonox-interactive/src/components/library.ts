import { createMemo, createRoot, createSignal } from "solid-js";
import { hasBridge, itonox } from "@itonox/core/bridge";
import { trustSource } from "../renderer/trust";
import {
  componentJson,
  componentNameProblem,
  parseComponentJson,
  type ComponentFile,
} from "./model";

/**
 * The component library in the app window: loaded from
 * `notes/components/` once, written back through the bridge, and reloaded
 * after Git sync (`reloadComponents`).
 */

const [components, setComponents] = createSignal<ComponentFile[]>([]);
const [loaded, setLoaded] = createSignal(false);
let loading: Promise<void> | undefined;

export const componentTrustKey = (name: string) => `component:${name}`;

/** Loads the library; later calls reuse the first load. */
export function loadComponents() {
  if (!hasBridge()) {
    setLoaded(true);
    return Promise.resolve();
  }
  return (loading ??= reloadComponents());
}

/** Reads the components from disk again (after Git sync). */
export async function reloadComponents() {
  if (!hasBridge()) return;
  try {
    const stored = await itonox.components.load();
    setComponents(
      stored.map(({ name, source, json }) => ({
        name,
        source,
        ...parseComponentJson(json),
      })),
    );
  } catch (error) {
    console.error("Could not load the component library", error);
  } finally {
    setLoaded(true);
  }
}

/** Every component, by name (reactive). Starts loading on first use. */
export const componentList = () => {
  void loadComponents();
  return components();
};

const byName = createRoot(() =>
  createMemo(() => new Map(components().map((item) => [item.name, item]))),
);
export const componentsByName = () => {
  void loadComponents();
  return byName();
};
export const componentsLoaded = loaded;

/**
 * Saves a component (created or edited on this device, so its code is
 * approved to run here). Renaming moves its folder; usages keep the old name.
 */
export async function saveComponent(
  component: Omit<ComponentFile, "updated">,
  previousName?: string,
) {
  const problem = componentNameProblem(component.name);
  if (problem) throw new Error(problem);
  if (
    component.name !== previousName &&
    components().some((item) => item.name === component.name)
  )
    throw new Error(`A component named ${component.name} already exists.`);
  const saved: ComponentFile = { ...component, updated: Date.now() };
  trustSource(componentTrustKey(saved.name), saved.source);
  if (hasBridge()) {
    await itonox.components.save({
      name: saved.name,
      source: saved.source,
      json: componentJson(saved),
    });
    if (previousName && previousName !== saved.name)
      await itonox.components.remove(previousName);
  }
  setComponents((list) =>
    [
      ...list.filter(
        (item) => item.name !== saved.name && item.name !== previousName,
      ),
      saved,
    ].sort((a, b) => (a.name < b.name ? -1 : 1)),
  );
  return saved;
}

export async function removeComponent(name: string) {
  if (hasBridge()) await itonox.components.remove(name);
  setComponents((list) => list.filter((item) => item.name !== name));
}

/** Replaces the library in memory (tests). */
export function setComponentLibrary(list: ComponentFile[]) {
  setComponents(list);
  setLoaded(true);
}
