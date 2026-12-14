import { createSignal, untrack, type Accessor } from "solid-js";
import { resolveProperty, propertyKey } from "@itonox/tags/properties/model";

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
  send: (ref: string, value: unknown) => void,
) {
  let latest: Record<string, unknown> = {};
  const slots = new Map<string, Slot>();
  const [keys, setKeys] = createSignal<string[]>([], { equals: same });

  const slot = (key: string) => {
    let found = slots.get(key);
    if (!found) {
      const [get, set] = createSignal<unknown>(
        Object.hasOwn(latest, key) ? latest[key] : undefined,
        { equals: same },
      );
      found = { get, set: (value) => set(() => value) };
      slots.set(key, found);
    }
    return found;
  };

  /** The property's key: blocks may also use its display name or ID. */
  const knownKey = (name: string) => {
    const key = propertyKey(name);
    if (Object.hasOwn(latest, key) || key === "title") return key;
    return resolveProperty(name)?.key;
  };

  const read = (name: string) =>
    slot(knownKey(name) ?? propertyKey(name)).get();

  const write = (name: string, value: unknown) => {
    const key = knownKey(name);
    const next = value === undefined || value === "" ? null : value;
    // Use the future stable key locally, but let the host keep the user's label.
    slot(key ?? propertyKey(name)).set(next ?? undefined);
    send(key ?? name.trim(), next);
  };

  /** New values from the host: only the properties that changed update. */
  const receive = (values: Record<string, unknown>) => {
    latest = values;
    for (const [key, item] of slots)
      item.set(Object.hasOwn(values, key) ? values[key] : undefined);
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
