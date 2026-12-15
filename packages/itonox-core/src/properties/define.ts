import type { ZodType } from "zod";
import { z } from "zod";
import type {
  ConfigOf,
  CustomPropertyType,
  PropertyTypeSpec,
} from "./types";

/** The only helper: keeps `id` and `config` literal so the type can be read back. */
export function definePropertyType<K extends string, C extends object>(
  spec: PropertyTypeSpec<K, C>,
) {
  return spec;
}

/** A type that reuses a base type's value, parsing, sorting and queries. */
export function extendPropertyType<
  B extends PropertyTypeSpec<any, any>,
  K extends string,
  C extends object = {},
>(
  base: B,
  spec: { id: K; label: string; config?: ZodType<C> } & Partial<
    Omit<PropertyTypeSpec<K, ConfigOf<B> & C>, "id" | "label" | "config">
  >,
): PropertyTypeSpec<K, ConfigOf<B> & C> & { base: B["id"] } {
  const config = (
    spec.config
      ? z.intersection(base.config as ZodType, spec.config as ZodType)
      : base.config
  ) as ZodType<ConfigOf<B> & C>;
  return { ...base, ...spec, config, base: base.id } as PropertyTypeSpec<
    K,
    ConfigOf<B> & C
  > & { base: B["id"] };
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
  lookupSpec: (id: string) => PropertyTypeSpec<any, any> | undefined,
): (PropertyTypeSpec<any, any> & { base: string }) | undefined {
  const base = lookupSpec(custom.base.id);
  if (!base) return undefined;
  const { id: _id, ...fixed } = custom.base as { id: string } & object;
  const withFixed = <T extends { id: string }>(type: T) => ({
    ...type,
    ...fixed,
  });
  const spec = extendPropertyType(base, {
    id: custom.id,
    label: custom.name,
    config: z.object({}) as ZodType<{}>,
    parse: (raw: unknown, type: any) => base.parse(raw, withFixed(type)),
    toText: (value: any, type: any) => base.toText(value, withFixed(type)),
  });
  return spec as PropertyTypeSpec<any, any> & { base: string };
}

