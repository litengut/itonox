import type { NoteId } from "../notes/types";
import type { TabKey } from "../spaces/types";
import type { Disposer } from "./registry";

/** Open interface: packages add their own events by augmentation. */
export interface CoreEvents {
  "notes.saved": { ids: NoteId[] };
  "notes.changed": {
    upserts: NoteId[];
    removed: NoteId[];
    origin: "user" | "sync" | "agent";
  };
  "library.loaded": {};
  "library.reloaded": {};
  "space.switched": { from: string; to: string };
  "tab.opened": { key: TabKey };
}

export type EventBus = {
  on: <E extends keyof CoreEvents>(
    event: E,
    fn: (payload: CoreEvents[E]) => void,
  ) => Disposer;
  emit: <E extends keyof CoreEvents>(event: E, payload: CoreEvents[E]) => void;
};

type Listener<E extends keyof CoreEvents> = (payload: CoreEvents[E]) => void;

/**
 * The listeners of one event, created on first use. The map is keyed by event
 * name only, so the single cast here restates that each key's set holds
 * listeners for that key's payload.
 */
function listenersOf<E extends keyof CoreEvents>(
  map: Map<keyof CoreEvents, Set<Listener<keyof CoreEvents>>>,
  event: E,
): Set<Listener<E>> {
  let set = map.get(event);
  if (!set) map.set(event, (set = new Set()));
  return set as Set<Listener<E>>;
}

export function createEventBus(): EventBus {
  const listeners = new Map<keyof CoreEvents, Set<Listener<keyof CoreEvents>>>();
  return {
    on(event, fn) {
      const set = listenersOf(listeners, event);
      set.add(fn);
      return () => {
        set.delete(fn);
      };
    },
    emit(event, payload) {
      for (const fn of [...listenersOf(listeners, event)]) {
        try {
          fn(payload);
        } catch (error) {
          console.error(`Listener for "${event}" failed`, error);
        }
      }
    },
  };
}
