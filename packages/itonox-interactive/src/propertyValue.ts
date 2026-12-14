/** Typed properties contain scalars or flat lists of scalars. */
export function sameProperty(a: unknown, b: unknown): boolean {
  return (
    Object.is(a, b) ||
    (Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((value, i) => Object.is(value, b[i])))
  );
}
