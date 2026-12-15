import { sameProperty } from "../propertyValue";
import { createSignal } from "solid-js";

/**
 * A note's properties inside the sandbox. Reading
 * `properties.rating` (or `itonox.useProperty("rating")`) only re-runs when
 * rating changes.
 *
 * Soft writes stay in this frame until committed or cancelled.
 * Hard writes are optimistic: the value changes here at once, then the host saves
 * it and sends the note's values back to every frame of the note (other
 * blocks, the interactive note, its canvas embeds), which also corrects a
 * write the host rejected.
 */

// Keep each read independent. Moving between stars only changes the visible
// value. A remote edit during hover only changes the underlying shared value.
function createSlot(initial: unknown) {
  const [get, set] = createSignal<unknown>(initial, { equals: sameProperty });
  const [shared, setShared] = createSignal<unknown>(initial, {
    equals: sameProperty,
  });
  const [previewing, setPreviewing] = createSignal(false);
  // Commands can run together before Solid flushes the signal reads.
  let current = initial;
  let draft: { value: unknown; ref: string } | undefined;

  function updateShared(value: unknown) {
    current = value;
    setShared(() => value);
  }

  function endPreview() {
    if (!draft) return;
    draft = undefined;
    setPreviewing(false);
  }

  return {
    get,
    set,
    shared,
    previewing,
    revision: 0,
    preview(ref: string, value: unknown) {
      if (!draft) setPreviewing(true);
      draft = { ref, value };
    },
    pending: () => draft,
    cancel() {
      if (!draft) return;
      endPreview();
      set(() => current);
    },
    accept(value: unknown) {
      updateShared(value);
      if (!draft) set(() => value);
    },
    publish(value: unknown) {
      endPreview();
      updateShared(value);
    },
  };
}

type Slot = ReturnType<typeof createSlot>;
type Update<T> = T | null | ((previous: T | undefined) => T | null);

/** A property's query name from text: lowercase words joined with dashes. */
const propertyKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, "-");

export function createPropertySignals(
  send: (ref: string, value: unknown, revision: number) => void,
  /** The key of the property a name, display name or ID refers to. */
  resolveKey: (name: string) => string | undefined = () => undefined,
) {
  let revision = 0;
  let latest: Record<string, unknown> = {};
  const slots = new Map<string, Slot>();
  const [keys, setKeys] = createSignal<string[]>([], { equals: sameProperty });

  const slot = (key: string) => {
    let found = slots.get(key);
    if (!found) {
      found = createSlot(Object.hasOwn(latest, key) ? latest[key] : undefined);
      slots.set(key, found);
    }
    return found;
  };

  /** The property's key: blocks may also use its display name or ID. */
  const knownKey = (name: string) => {
    const key = propertyKey(name);
    if (Object.hasOwn(latest, key) || key === "title") return key;
    return resolveKey(name);
  };

  const fieldFor = (name: string) => slot(knownKey(name) ?? propertyKey(name));
  const read = (name: string) => fieldFor(name).get();

  function publish(field: Slot, ref: string, value: unknown) {
    field.publish(value);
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
    if (soft) field.preview(ref, value);
    else publish(field, ref, value);
    return next;
  }

  function commit(name: string) {
    const field = slots.get(knownKey(name) ?? propertyKey(name));
    const draft = field?.pending();
    if (field && draft) publish(field, draft.ref, draft.value);
  }

  function cancel(name: string) {
    const field = slots.get(knownKey(name) ?? propertyKey(name));
    field?.cancel();
  }

  function preview(name: string, value: unknown) {
    update(String(name), () => value, true);
  }

  const write = Object.assign(
    (name: string, value: unknown) => {
      update(String(name), () => value, false);
    },
    {
      preview,
      soft: preview,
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
      field.accept(Object.hasOwn(values, key) ? values[key] : undefined);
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
  const target: Record<string, unknown> = {};
  const proxy = new Proxy(target, {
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
    const get = Object.assign(() => read(name) as T | undefined, {
      shared: () => fieldFor(name).shared() as T | undefined,
      previewing: () => fieldFor(name).previewing(),
    });
    const preview = (value: Update<T>) => apply(value, true);
    const set = Object.assign((value: Update<T>) => apply(value, false), {
      preview,
      soft: preview,
      commit: () => commit(name),
      cancel: () => cancel(name),
    });
    return [get, set] as const;
  };

  function reset(values: Record<string, unknown>) {
    for (const field of slots.values()) field.cancel();
    receive(values);
  }

  return { proxy, read, write, receive, reset, use };
}

export type UseProperty = ReturnType<typeof createPropertySignals>["use"];
