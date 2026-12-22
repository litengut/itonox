import { createMemo, createRoot, createSignal, type Accessor } from "solid-js";
import type { NoteService } from "@nox/core/extensions";
import {
  assembleNote,
  isKind,
  newNoteId,
  type Note,
} from "@nox/core/notes";
import { prop, withProp } from "@nox/core/properties";
import { trustSource } from "../renderer/trust";
import {
  componentFromNote,
  componentNameProblem,
  type ComponentFile,
  type ComponentMeta,
} from "./model";

/**
 * The component library: the interactive notes marked `meta.component`,
 * found among the app's notes (see `componentFromNote`). Git sync and every
 * other note feature carry them like any note.
 */

const none = { notes: (): readonly Note[] => [] };
const [source, setSource] = createSignal(none, { ownedWrite: true });

/** Reads the library's notes from `notes` until the returned disposer runs. */
export function provideComponentNotes(notes: Accessor<readonly Note[]>) {
  const mine = { notes };
  setSource(mine);
  return () => {
    if (source() === mine) setSource(none);
  };
}

export const componentTrustKey = (name: string) => `component:${name}`;

const list = createRoot(() =>
  createMemo(() =>
    source()
      .notes()
      .flatMap((note) => componentFromNote(note) ?? [])
      .sort((a, b) => (a.name < b.name ? -1 : 1)),
  ),
);
const byName = createRoot(() =>
  createMemo(() => {
    const map = new Map<string, ComponentFile>();
    // The first of two notes with one title is the one in use.
    for (const item of list()) if (!map.has(item.name)) map.set(item.name, item);
    return map;
  }),
);

/** Every component, by name (reactive). */
export const componentList = () => list();
/** Every component by name (reactive). */
export const componentsByName = () => byName();

/**
 * Saves a component as a note: creates it, or updates the note `id`
 * (renaming moves the title; usages keep the old name). It was created or
 * edited on this device, so its code is approved to run here.
 */
export function saveComponent(
  notes: Pick<NoteService, "latest" | "edit" | "commit">,
  component: { name: string; source: string; meta: ComponentMeta },
  id?: string,
) {
  const problem = componentNameProblem(component.name);
  if (problem) throw new Error(problem);
  if (list().some((item) => item.name === component.name && item.id !== id))
    throw new Error(`A component named ${component.name} already exists.`);
  const props = component.meta.props?.length
    ? { props: component.meta.props }
    : {};
  const now = Date.now();
  const apply = (note: Note): Note => {
    const existingMeta = isKind(note, "interactive") ? note.meta : {};
    const meta = { ...existingMeta, component: props };
    let updated = withProp(note, "title", component.name);
    updated = withProp(updated, "modified", now);
    updated = withProp(
      updated,
      "description",
      component.meta.description || undefined,
    );
    return assembleNote(updated.id, updated.properties, {
      ...(isKind(note, "interactive") && note.assets ? { assets: note.assets } : {}),
      source: component.source,
      meta,
    });
  };
  const current = id && notes.latest().find((note) => note.id === id);
  if (id && !current) throw new Error("This component no longer exists.");
  const base =
    current ||
    assembleNote(
      newNoteId(),
      { title: component.name, kind: "interactive", created: now, modified: now },
      { source: component.source, meta: {} },
    );
  const saved = apply(base);
  if (current) notes.edit(saved.id, () => saved);
  else notes.commit([saved, ...notes.latest()], "user");
  trustSource(componentTrustKey(component.name), component.source);
  trustSource(saved.id, component.source, prop(saved, "interactive:permissions"));
  return componentFromNote(saved)!;
}
