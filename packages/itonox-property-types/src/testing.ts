import { createRoot, createSignal, flush } from "solid-js";
import { points } from "@itonox/core/extensions";
import {
  createPropertyCatalog,
  type CustomPropertyType,
  type PropertyContribution,
  type AnyPropertyTypeSpec,
  type SavedProperty,
} from "@itonox/core/properties";
import { builtinPropertyTypes } from "./index";
import { builtinProperties } from "./properties";

/**
 * A catalog over the built-in types and properties, for tests, with extra
 * contributions and saved (user-defined) properties. `dispose` unregisters it all.
 */
export function createTestCatalog(
  options: {
    saved?: readonly SavedProperty[];
    contributions?: readonly PropertyContribution[];
    types?: readonly AnyPropertyTypeSpec[];
    customTypes?: readonly CustomPropertyType[];
  } = {},
) {
  const disposers = [
    ...builtinPropertyTypes.map((type) => points.propertyTypes.register(type)),
    ...(options.types ?? []).map((type) => points.propertyTypes.register(type)),
    ...builtinProperties.map((item) => points.properties.register(item)),
    ...(options.contributions ?? []).map((item) => points.properties.register(item)),
  ];
  let disposeRoot = () => {};
  const catalog = createRoot((dispose) => {
    disposeRoot = dispose;
    const [saved, setSaved] = createSignal<readonly SavedProperty[]>(options.saved ?? []);
    return createPropertyCatalog({
      saved,
      customTypes: () => options.customTypes ?? [],
      save: (next) => setSaved(next),
      locked: () => false,
      notes: () => [],
      commit: () => {},
      noteLabel: (note) => note.id,
    });
  });
  // Registrations are signal writes: apply them so the first read sees them.
  flush();
  return {
    catalog,
    dispose: () => {
      disposeRoot();
      for (const dispose of disposers) dispose();
    },
  };
}
