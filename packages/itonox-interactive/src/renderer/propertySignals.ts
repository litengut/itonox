import { sameProperty } from "../propertyValue";
import { createSignal, type Accessor, type Setter } from "solid-js";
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

type Slot = { get: Accessor<unknown>; set: Setter<unknown>; revision: number };

export function createPropertySignals(
  send: (ref: string, value: unknown, revision: number) => void,
) {
  let revision = 0;
  let latest: Record<string, unknown> = {};
  const slots = new Map<string, Slot>();
  const [keys, setKeys] = createSignal<string[]>([], { equals: sameProperty });

  const slot = (key: string) => {
    let found = slots.get(key);
    if (!found) {
      const [get, set] = createSignal<unknown>(
        Object.hasOwn(latest, key) ? latest[key] : undefined,
        { equals: sameProperty },
      );
      found = { get, set, revision: 0 };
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

  // Let Solid pass the pending value to functional setters. Reading the
  // accessor here would lose earlier changes in the same batch.
  function update<T>(
    name: string,
    compute: (previous: T | undefined) => T | null,
  ) {
    const key = knownKey(name);
    let next!: T | null;
    const field = slot(key ?? propertyKey(name));
    field.set((previous: unknown) => {
      next = compute(previous as T | undefined);
      return next === null || next === "" ? undefined : next;
    });
    // The host needs the original label when creating a new definition.
    field.revision = ++revision;
    send(
      key ?? name.trim(),
      next === undefined || next === "" ? null : next,
      revision,
    );
    return next;
  }

  const write = (name: string, value: unknown) => {
    update(name, () => value);
  };

  /** New values from the host: only the properties that changed update. */
  // A fast drag or hover can issue several writes before the first answer
  // arrives. Apply that answer only to fields without a newer local write.
  const receive = (
    values: Record<string, unknown>,
    partial = false,
    acknowledged = revision,
  ) => {
    if (partial) {
      for (const key of Object.keys(values)) {
        latest[key] = values[key];
        const field = slots.get(key);
        if (field && field.revision <= acknowledged) field.set(values[key]);
      }
      return;
    }
    latest = values;
    for (const [key, item] of slots)
      if (item.revision <= acknowledged)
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
        return update<T>(
          name,
          typeof value === "function"
            ? (value as (previous: T | undefined) => T | null)
            : () => value,
        );
      },
    ] as const;

  return { proxy, read, write, receive, use };
}
