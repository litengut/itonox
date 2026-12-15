import { createRoot, createSignal } from "solid-js";
import { points } from "@itonox/core/extensions";
import {
  createPropertyCatalog,
  type PropertyCatalog,
  type PropertyValues,
  type SavedProperty,
} from "@itonox/core/properties";
import { builtinPropertyTypes } from "@itonox/property-types";

/**
 * The properties a note shows, as plain data a frame can receive. The sandbox
 * has no store: it rebuilds a catalog from this snapshot (derived properties
 * arrive as stored values, already read into each note's copy).
 */
export function propertySnapshot(catalog: PropertyCatalog): SavedProperty[] {
  return catalog.visible().map(({ property }): SavedProperty => ({
    id: property.id,
    name: property.name,
    key: property.key,
    type: property.type,
    access: property.access,
    owner: property.owner,
    ...(property.icon !== undefined && { icon: property.icon }),
    ...(property.showOnCard !== undefined && { showOnCard: property.showOnCard }),
    ...(property.hideWhenEmpty !== undefined && { hideWhenEmpty: property.hideWhenEmpty }),
  }));
}

/** Only public stored values and the fields required by the SDK cross the frame boundary. */
export function sandboxProperties(catalog: PropertyCatalog, values: PropertyValues): PropertyValues {
  return Object.fromEntries(Object.entries(values).filter(([id]) => {
    if (id === "title" || id === "interactive:permissions") return true;
    const entry = catalog.get(id);
    return entry && !entry.read && entry.property.access !== "hidden";
  }));
}

/** A read-only catalog over the latest published snapshot, for the sandbox. */
export function createSnapshotCatalog() {
  return createRoot((dispose) => {
    const [saved, publish] = createSignal<SavedProperty[]>([], { ownedWrite: true });
    const existing = new Set(points.propertyTypes.items().map((type) => type.id));
    const unregister = builtinPropertyTypes
      .filter((type) => !existing.has(type.id))
      .map((type) => points.propertyTypes.register(type));
    const catalog = createPropertyCatalog({
      saved,
      customTypes: () => [],
      save: () => {},
      locked: () => true,
      notes: () => [],
      commit: () => {},
      noteLabel: (note) => note.id,
      snapshot: true,
    });
    return {
      catalog,
      saved,
      publish,
      dispose: () => {
        for (const remove of unregister) remove();
        dispose();
      },
    };
  });
}
