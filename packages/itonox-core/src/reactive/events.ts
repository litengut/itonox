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

export function createEventBus(): EventBus {
  const listeners = new Map<string, Set<{ fn: (payload: never) => void }>>();
  return {
    on(event, fn) {
      const entry = { fn: fn as (payload: never) => void };
      let set = listeners.get(event);
      if (!set) listeners.set(event, (set = new Set()));
      set.add(entry);
      return () => {
        set.delete(entry);
      };
    },
    emit(event, payload) {
      for (const { fn } of [...(listeners.get(event) ?? [])]) {
        try {
          fn(payload as never);
        } catch (error) {
          console.error(`Listener for "${event}" failed`, error);
        }
      }
    },
  };
}
