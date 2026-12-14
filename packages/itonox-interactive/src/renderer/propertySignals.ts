import { createSignal, untrack, type Accessor } from "solid-js";
import {
  propertyDefinitions,
  propertyKey,
} from "@itonox/tags/properties/model";

/**
 * A note's properties inside the sandbox, one signal per property: reading
 * `properties.rating` (or `itonox.useProperty("rating")`) only re-runs when
 * rating changes.
 *
 * Writes are optimistic: the value changes here at once, then the host saves
 * it and sends the note's values back to every frame of the note (other
 * blocks, the interactive note, its canvas embeds), which also corrects a
 * write the host rejected.
 */

type Slot = { get: Accessor<unknown>; set: (value: unknown) => void };

const same = (a: unknown, b: unknown) =>
  a === b || JSON.stringify(a) === JSON.stringify(b);

export function createPropertySignals(
  send: (key: string, value: unknown) => void,
) {
  let latest: Record<string, unknown> = {};
  const slots = new Map<string, Slot>();
  const [keys, setKeys] = createSignal<string[]>([], { equals: same });

  const slot = (key: string) => {
    let found = slots.get(key);
    if (!found) {
      const [get, set] = createSignal<unknown>(latest[key], { equals: same });
      found = { get, set: (value) => set(() => value) };
      slots.set(key, found);
    }
    return found;
  };

  /** The property's key: blocks may also use its display name or ID. */
  const keyOf = (name: string) => {
    const lower = name.trim().toLowerCase();
    if (lower in latest || lower === "title") return lower;
    const def = propertyDefinitions().find(
      (item) =>
        item.id === name ||
        item.key === lower ||
        item.name.toLowerCase() === lower,
    );
    // A new property: the host adds it under this key.
    return def?.key ?? propertyKey(name);
  };

  const read = (name: string) => slot(keyOf(name)).get();

  const write = (name: string, value: unknown) => {
    const key = keyOf(name);
    const next = value === undefined || value === "" ? null : value;
    slot(key).set(next ?? undefined);
    send(key, next);
  };

  /** New values from the host: only the properties that changed update. */
  const receive = (values: Record<string, unknown>) => {
    latest = values;
    for (const [key, item] of slots) item.set(values[key]);
    setKeys(Object.keys(values));
  };

  const readOnly = () => {
    throw new Error(
      "properties is read-only; use setProperty(name, value) or itonox.useProperty(name).",
    );
  };
  /**
   * The `properties` global: read-only, each field its own signal. The
   * target stays extensible (and empty) so `Object.keys(properties)` works.
   */
  const proxy = new Proxy({} as Record<string, unknown>, {
    get: (_, key) => (typeof key === "string" ? read(key) : undefined),
    has: (_, key) => typeof key === "string" && keys().includes(key),
    ownKeys: () => keys(),
    getOwnPropertyDescriptor: (_, key) =>
      typeof key === "string" && keys().includes(key)
        ? { enumerable: true, configurable: true, value: read(key) }
        : undefined,
    set: readOnly,
    defineProperty: readOnly,
    deleteProperty: readOnly,
  });

  /** `const [rating, setRating] = itonox.useProperty("rating")`. */
  const use = <T = unknown>(name: string) =>
    [
      () => read(name) as T | undefined,
      (value: T | null | ((previous: T | undefined) => T | null)) => {
        const next =
          typeof value === "function"
            ? (value as (previous: T | undefined) => T | null)(
                untrack(() => read(name)) as T | undefined,
              )
            : value;
        write(name, next);
        return next;
      },
    ] as const;

  return { proxy, read, write, receive, use };
}
