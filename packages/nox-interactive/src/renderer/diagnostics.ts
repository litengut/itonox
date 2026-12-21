/** Error text for diagnostics: the message plus the note-code stack frames. */
export function describeError(error: unknown) {
  if (error instanceof Error) {
    const frames = (error.stack ?? "")
      .split("\n")
      .slice(1)
      .filter((line) => line.includes("blob:"))
      .slice(0, 4)
      .map((line) => line.trim().replace(/blob:[^)\s]+/g, "index.js"));
    return [`${error.name}: ${error.message}`, ...frames].join("\n");
  }
  return String(error);
}
