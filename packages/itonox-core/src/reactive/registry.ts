import { createSignal, type Accessor } from "solid-js";

export type Disposer = () => void;

/** A reactive list that `register` adds to and whose disposer removes the entry again. */
export function createRegistry<T>() {
  // App setup and teardown register and dispose entries inside Solid owners.
  const [items, setItems] = createSignal<readonly T[]>([], { ownedWrite: true });
  const entries: { item: T }[] = [];
  const current = () => entries.map((entry) => entry.item);
  function register(item: T): Disposer {
    // Wrap so registering the same value twice yields two removable entries.
    const entry = { item };
    entries.push(entry);
    setItems(current);
    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      const index = entries.indexOf(entry);
      if (index >= 0) entries.splice(index, 1);
      setItems(current);
    };
  }
  return { items: items as Accessor<readonly T[]>, current, register };
}
