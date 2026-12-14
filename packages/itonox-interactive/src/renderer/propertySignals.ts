import { sameProperty } from "../propertyValue";
import { createSignal, type Accessor, type Setter } from "solid-js";
import { resolveProperty, propertyKey } from "@itonox/tags/properties/model";

/**
 * A note's properties inside the sandbox, one signal per property: reading
 * `properties.rating` (or `itonox.useProperty("rating")`) only re-runs when
 * rating changes.
 *
 * Soft writes stay in this frame until committed or cancelled.
 * Hard writes are optimistic: the value changes here at once, then the host saves
 * it and sends the note's values back to every frame of the note (other
 * blocks, the interactive note, its canvas embeds), which also corrects a
 * write the host rejected.
 */

type Slot = {
  get: Accessor<unknown>;
  set: Setter<unknown>;
  revision: number;
  shared: unknown;
  preview?: { value: unknown; ref: string };
};

type Update<T> = T | null | ((previous: T | undefined) => T | null);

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
      const shared = Object.hasOwn(latest, key) ? latest[key] : undefined;
      const [get, set] = createSignal<unknown>(shared, {
        equals: sameProperty,
      });
      found = { get, set, revision: 0, shared };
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

  function publish(field: Slot, ref: string, value: unknown) {
    field.preview = undefined;
    field.shared = value;
    field.revision = ++revision;
    send(ref, value ?? null, revision);
  }

  // Solid passes the pending value to functional setters, including earlier
  // previews in the same batch. Commit must work before the next flush too.
  function update<T>(
    name: string,
    compute: (previous: T | undefined) => T | null,
    soft: boolean,
  ) {
    const key = knownKey(name);
    const field = slot(key ?? propertyKey(name));
    const ref = key ?? name.trim();
    let next!: T | null;
    const value = field.set((previous: unknown) => {
      next = compute(previous as T | undefined);
      return next === null || next === "" ? undefined : next;
    });
    if (soft) field.preview = { value, ref };
    else publish(field, ref, value);
    return next;
  }

  function commit(name: string) {
    const field = slots.get(knownKey(name) ?? propertyKey(name));
    if (field?.preview) publish(field, field.preview.ref, field.preview.value);
  }

  function cancel(name: string) {
    const field = slots.get(knownKey(name) ?? propertyKey(name));
    if (!field?.preview) return;
    field.preview = undefined;
    field.set(() => field.shared);
  }

  const write = Object.assign(
    (name: string, value: unknown) => {
      update(String(name), () => value, false);
    },
    {
      soft(name: string, value: unknown) {
        update(String(name), () => value, true);
      },
      commit,
      cancel,
    },
  );

  /** New values from the host: only the properties that changed update. */
  // A fast drag or hover can issue several writes before the first answer
  // arrives. Apply that answer only to fields without a newer local write.
  const receive = (
    values: Record<string, unknown>,
    partial = false,
    acknowledged = revision,
  ) => {
    function accept(key: string, field: Slot) {
      if (field.revision > acknowledged) return;
      field.shared = Object.hasOwn(values, key) ? values[key] : undefined;
      if (!field.preview) field.set(() => field.shared);
    }
    if (partial) {
      for (const key of Object.keys(values)) {
        latest[key] = values[key];
        const field = slots.get(key);
        if (field) accept(key, field);
      }
      return;
    }
    latest = values;
    for (const [key, field] of slots) accept(key, field);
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
  const use = <T = unknown>(name: string) => {
    const apply = (value: Update<T>, soft: boolean) =>
      update<T>(
        name,
        typeof value === "function"
          ? (value as (previous: T | undefined) => T | null)
          : () => value,
        soft,
      );
    const set = Object.assign((value: Update<T>) => apply(value, false), {
      soft: (value: Update<T>) => apply(value, true),
      commit: () => commit(name),
      cancel: () => cancel(name),
    });
    return [() => read(name) as T | undefined, set] as const;
  };

  function reset(values: Record<string, unknown>) {
    for (const field of slots.values()) field.preview = undefined;
    receive(values);
  }

  return { proxy, read, write, receive, reset, use };
}

export type UseProperty = ReturnType<typeof createPropertySignals>["use"];
