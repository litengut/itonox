/** Strips Electron's "Error invoking remote method" wrapper. */
export function readableError(error: unknown) {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(
    /^(?:Error: )?Error invoking remote method '[^']+': (?:Error: )?/,
    "",
  );
}
