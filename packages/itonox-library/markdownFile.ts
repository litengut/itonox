import { isRecord } from "@itonox/core/guards";
import type { Note } from "@itonox/core/notes/types";
import type { Json } from "@itonox/core/properties/types";

/** Convert a note title to a filesystem-safe slug with dashes instead of spaces. */
export function titleSlug(title: unknown): string {
  const raw = typeof title === "string" ? title.trim() : "";
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, " ")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 100)
    .replace(/-+$/, "");
  return cleaned || "Untitled";
}

/** Short deterministic suffix derived from a note ID for collision disambiguation. */
export function shortIdOf(id: string): string {
  const clean = id.replace(/[^A-Za-z0-9_-]/g, "");
  return (clean || "note").slice(0, 6);
}

/** Preferred filename for a non-interactive note (`.md` for Markdown, `.excalidraw.json` for Canvas). */
export function preferredNoteFilename(
  note: Pick<Note, "id" | "properties">,
  disambiguate = false,
): string {
  const slug = titleSlug(note.properties.title);
  const stem = disambiguate ? `${slug}--${shortIdOf(note.id)}` : slug;
  const kind = note.properties.kind;
  if (kind === "markdown") return `${stem}.md`;
  if (kind === "canvas") return `${stem}.excalidraw.json`;
  return `${stem}.json`;
}

// ---------------------------------------------------------------------------
// YAML frontmatter serializer & parser (zero dependencies, YAML 1.2 compliant)
// ---------------------------------------------------------------------------

const safeYamlKey = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const yamlKeyword = /^(?:true|false|null|~|yes|no|on|off)$/i;
const yamlNumber = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;

function formatYamlKey(key: string): string {
  return safeYamlKey.test(key) ? key : JSON.stringify(key);
}

function formatYamlScalar(value: string | number | boolean | null): string {
  if (value === null) return "null";
  if (typeof value === "boolean" || typeof value === "number") {
    return String(value);
  }
  if (
    value === "" ||
    value.trim() !== value ||
    yamlKeyword.test(value) ||
    yamlNumber.test(value) ||
    /[\n\r\t:#"'[\]{},&*?|>!%@`\\]/.test(value) ||
    value.startsWith("-")
  ) {
    return JSON.stringify(value);
  }
  return value;
}

function serializeYamlValue(value: Json, indent: number): string[] {
  const pad = " ".repeat(indent);
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return [formatYamlScalar(value)];
  }
  if (Array.isArray(value)) {
    if (!value.length) return ["[]"];
    const lines: string[] = [];
    for (const item of value) {
      if (
        item === null ||
        typeof item === "string" ||
        typeof item === "number" ||
        typeof item === "boolean"
      ) {
        lines.push(`${pad}- ${formatYamlScalar(item)}`);
      } else {
        // Inline compact JSON for complex objects inside arrays (valid YAML 1.2).
        lines.push(`${pad}- ${JSON.stringify(item)}`);
      }
    }
    return lines;
  }
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  if (!entries.length) return ["{}"];
  const lines: string[] = [];
  for (const [k, v] of entries) {
    const key = formatYamlKey(k);
    if (
      v === null ||
      typeof v === "string" ||
      typeof v === "number" ||
      typeof v === "boolean"
    ) {
      lines.push(`${pad}${key}: ${formatYamlScalar(v)}`);
    } else if (Array.isArray(v) && v.length === 0) {
      lines.push(`${pad}${key}: []`);
    } else if (isRecord(v) && Object.keys(v).length === 0) {
      lines.push(`${pad}${key}: {}`);
    } else {
      lines.push(`${pad}${key}:`);
      lines.push(...serializeYamlValue(v, indent + 2));
    }
  }
  return lines;
}

const keyPriority = ["title", "created", "modified", "tags"];

/** Serialize a Markdown note as a `.md` file with YAML frontmatter (`--- ... ---`). */
export function serializeMarkdownNote(note: Note): string {
  const props: Record<string, Json> = {};
  const rawProps = JSON.parse(JSON.stringify(note.properties)) as Record<string, Json>;

  const orderedKeys = [
    ...keyPriority.filter((k) => k in rawProps),
    ...Object.keys(rawProps)
      .filter((k) => k !== "kind" && !keyPriority.includes(k))
      .sort(),
  ];

  const frontmatter: string[] = ["---", `id: ${formatYamlScalar(note.id)}`];
  for (const k of orderedKeys) {
    props[k] = rawProps[k];
  }
  if (Object.keys(props).length) {
    frontmatter.push(...serializeYamlValue(props, 0));
  }
  frontmatter.push("---");

  const body =
    typeof (note as { text?: unknown }).text === "string"
      ? (note as { text: string }).text
      : "";
  const normalizedBody = body ? (body.endsWith("\n") ? body : body + "\n") : "";
  return frontmatter.join("\n") + "\n\n" + normalizedBody;
}

function parseYamlKey(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    if (trimmed.startsWith('"')) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (typeof parsed === "string") return parsed;
      } catch {}
    }
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

function parseYamlScalar(raw: string): Json {
  const trimmed = raw.trim();
  if (trimmed === "" || trimmed === "null" || trimmed === "~") return null;
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (trimmed === "[]") return [];
  if (trimmed === "{}") return {};
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]")) ||
    (trimmed.startsWith("{") && trimmed.endsWith("}"))
  ) {
    try {
      return JSON.parse(trimmed) as Json;
    } catch {
      return trimmed;
    }
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  if (yamlNumber.test(trimmed)) {
    const n = Number(trimmed);
    if (Number.isFinite(n)) return n;
  }
  return trimmed;
}

/** Find the colon separating key and value in a YAML mapping line (ignoring colons inside quotes). */
function findKeyColon(line: string): number {
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === "\\" && quote === '"') {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === ":" && (i + 1 === line.length || line[i + 1] === " " || line[i + 1] === "\t")) {
      return i;
    }
  }
  return -1;
}

function parseYamlBlock(
  lines: string[],
  startIndex: number,
  minIndent: number,
): { value: Json; nextIndex: number } {
  let i = startIndex;
  while (i < lines.length && !lines[i].trim()) i++;
  if (i >= lines.length) return { value: {}, nextIndex: i };

  const firstIndent = lines[i].search(/\S/);
  if (firstIndent < minIndent) return { value: {}, nextIndex: i };

  // Block sequence (array)
  if (lines[i].trimStart().startsWith("- ") || lines[i].trim() === "-") {
    const arr: Json[] = [];
    while (i < lines.length) {
      const trimmed = lines[i].trim();
      if (!trimmed) {
        i++;
        continue;
      }
      const indent = lines[i].search(/\S/);
      if (indent < firstIndent) break;
      if (indent > firstIndent) {
        i++;
        continue;
      }
      if (!trimmed.startsWith("-")) break;
      const rest = trimmed.slice(1).trim();
      arr.push(parseYamlScalar(rest));
      i++;
    }
    return { value: arr, nextIndex: i };
  }

  // Block mapping (object)
  const obj: Record<string, Json> = {};
  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith("#")) {
      i++;
      continue;
    }
    const indent = lines[i].search(/\S/);
    if (indent < firstIndent) break;
    if (indent > firstIndent) {
      i++;
      continue;
    }
    const colon = findKeyColon(trimmed);
    if (colon === -1) {
      i++;
      continue;
    }
    const key = parseYamlKey(trimmed.slice(0, colon));
    const rest = trimmed.slice(colon + 1).trim();
    i++;
    if (rest !== "") {
      obj[key] = parseYamlScalar(rest);
    } else {
      const nested = parseYamlBlock(lines, i, firstIndent + 1);
      obj[key] = nested.value;
      i = nested.nextIndex;
    }
  }
  return { value: obj, nextIndex: i };
}

/** Parse a `.md` file with YAML frontmatter (`--- ... ---`) into a Nox Markdown note. */
export function parseMarkdownNote(
  content: string,
  filename?: string,
): { note: Note; migrated: boolean } | null {
  const normalized = content.replace(/\r\n/g, "\n");
  const now = Date.now();
  const fallbackId = filename ? filename.replace(/\.md$/i, "") : "";

  if (!normalized.startsWith("---\n")) {
    if (!fallbackId) return null;
    return {
      note: {
        id: fallbackId,
        properties: {
          kind: "markdown",
          title: fallbackId.replace(/-/g, " "),
          created: now,
          modified: now,
        },
        text: normalized,
      } as Note,
      migrated: true,
    };
  }

  const endMarker = normalized.indexOf("\n---", 4);
  if (endMarker === -1) return null;

  const headerLines = normalized.slice(4, endMarker).split("\n");
  const afterEnd = endMarker + 4;
  let body = normalized.slice(afterEnd);
  if (body.startsWith("\n")) body = body.slice(1);
  if (body.startsWith("\n")) body = body.slice(1);

  const parsed = parseYamlBlock(headerLines, 0, 0).value;
  if (!isRecord(parsed)) return null;

  const rawId = typeof parsed.id === "string" && parsed.id.trim() ? parsed.id.trim() : fallbackId;
  if (!rawId) return null;

  const properties: Record<string, Json> = {};
  for (const [k, v] of Object.entries(parsed)) {
    if (k === "id" || v === null) continue;
    properties[k] = v;
  }
  properties.kind = "markdown";
  if (typeof properties.created !== "number") properties.created = now;
  if (typeof properties.modified !== "number") properties.modified = now;

  return {
    note: {
      id: rawId,
      properties,
      text: body,
    } as Note,
    migrated: typeof parsed.id !== "string",
  };
}
