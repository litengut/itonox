import type { Component } from "solid-js";
import type { ZodType } from "zod";
import { z } from "zod";
import type {
  AnyPropertyTypeSpec,
  ConfigOf,
  CustomPropertyType,
  PropertyRenderProps,
  PropertyType,
  PropertyTypeSpec,
} from "./types";

/** The only helper: keeps `id` and `config` literal so the type can be read back. */
export function definePropertyType<K extends string, C extends object>(
  spec: PropertyTypeSpec<K, C>,
) {
  return spec;
}

/**
 * The settings schema of an extended type: the base's, or both intersected.
 * The one cast here: zod cannot express that `B["config"]` outputs
 * `ConfigOf<B>`, which holds by the definition of `ConfigOf`.
 */
function extendConfig<B extends AnyPropertyTypeSpec, C extends object>(
  base: B,
  extra: ZodType<C> | undefined,
): ZodType<ConfigOf<B> & C> {
  const merged: ZodType<object> = extra
    ? z.intersection(base.config, extra)
    : base.config;
  return merged as ZodType<ConfigOf<B> & C>;
}

/** A type that reuses a base type's value, parsing, sorting and queries. */
export function extendPropertyType<
  B extends AnyPropertyTypeSpec,
  K extends string,
  C extends object = object,
>(
  base: B,
  spec: { id: K; label: string; config?: ZodType<C> } & Partial<
    Omit<PropertyTypeSpec<K, ConfigOf<B> & C>, "id" | "label" | "config">
  >,
): PropertyTypeSpec<K, ConfigOf<B> & C> & { base: B["id"] } {
  return {
    ...base,
    ...spec,
    config: extendConfig(base, spec.config),
    base: base.id,
  };
}

/** True when `type` is `typeId` or extends it (walks the `base` chain). */
export function isTypeOf(
  type: { id: string },
  typeId: string,
  lookup: (id: string) => { base?: string } | undefined,
): boolean {
  const seen = new Set<string>();
  let id: string | undefined = type.id;
  while (id !== undefined && !seen.has(id)) {
    if (id === typeId) return true;
    seen.add(id);
    id = lookup(id)?.base;
  }
  return false;
}

/**
 * Turn a user-made type into a spec: its base type's spec with the settings
 * fixed. Undefined when the base type is not registered.
 */
export function customTypeToSpec(
  custom: CustomPropertyType,
  lookupSpec: (id: string) => AnyPropertyTypeSpec | undefined,
): (AnyPropertyTypeSpec & { base: string }) | undefined {
  const base = lookupSpec(custom.base.id);
  if (!base) return undefined;
  const { id: _id, ...fixed } = custom.base;
  const withFixed = <T extends { id: string }>(type: T) => ({
    ...type,
    ...fixed,
  });
  const render: Component<PropertyRenderProps> = (props) =>
    base.render(
      new Proxy(props, {
        get(target, key, receiver) {
          if (key === "property") {
            const current = target.property;
            return { ...current, type: withFixed(current.type) as PropertyType };
          }
          return Reflect.get(target, key, receiver);
        },
      }),
    );
  return {
    ...base,
    id: custom.id,
    label: custom.name,
    // Settings are fixed on the custom type itself, not repeated on each property.
    config: z.object({}),
    parse: (raw, type) => base.parse(raw, withFixed(type)),
    toText: (value, type) => base.toText(value, withFixed(type)),
    ...(base.convert && {
      convert: (value, from, to) => base.convert!(value, from, withFixed(to)),
    }),
    render,
    base: base.id,
  };
}
