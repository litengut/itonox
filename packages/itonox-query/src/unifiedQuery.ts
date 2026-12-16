import type { Note } from "@itonox/core/notes";
import { optionsOf, type Property, type PropertyCatalog } from "@itonox/core/properties";
import { searchTerms } from "./fuzzySearch";
import { queryPoints, type QueryOperator } from "./points";
import {
  findPropertiesByPrefix,
  findProperty,
  matchPropertyTerm,
  parsePropertyTerm,
  type PropertyOperator,
  type PropertyTerm,
} from "./query";
import { normalizeTag, parseOperator, type QueryAtom } from "./tagQuery";
import { readTags, tagSearchName } from "./tags";
import { timeBuckets } from "./timeTags";
import type { SortDirection } from "./sorting";
import { unquoteString, type SourceRange } from "./when";

export type DateBucket = "day" | "week" | "month" | "year";

export type SortDirective = {
  /** Normalized field key: "relevance" | "modified" | "created" | "opened" | "title" | property key/id. */
  field: string;
  property?: Property;
  direction?: SortDirection;
  range: SourceRange;
};

export type GroupDirective = {
  /** Normalized target: "tag" | "kind" | property key/id. */
  field: string;
  property?: Property;
  bucket?: DateBucket;
  range: SourceRange;
};

export type LimitDirective = {
  value: number;
  range: SourceRange;
};

export type QueryModifiers = {
  sorts: SortDirective[];
  groups: GroupDirective[];
  limit?: LimitDirective;
};

export type FilterNode =
  | { kind: "tag"; tag: string; range: SourceRange }
  | { kind: "property"; term: PropertyTerm; range: SourceRange }
  | { kind: "operator"; operator: QueryOperator; argument: string; range: SourceRange }
  | { kind: "not"; child: FilterNode; range: SourceRange }
  | { kind: "and"; children: FilterNode[]; range: SourceRange }
  | { kind: "or"; children: FilterNode[]; range: SourceRange };

export type TokenKind =
  | "tag"
  | "boolean"
  | "property-name"
  | "property-op"
  | "property-value"
  | "operator"
  | "modifier"
  | "text"
  | "command-prefix"
  | "error";

export type ClassifiedToken = {
  kind: TokenKind;
  raw: string;
  range: SourceRange;
  /** Accessible short label shown on focus/hover. */
  label: string;
  /** Longer human-readable explanation for tooltips / screen readers. */
  detail?: string;
  /** For `tag` tokens, the normalized tag name without `#`. */
  tagName?: string;
  /** For property tokens, the resolved property definition. */
  property?: Property;
  valid: boolean;
};

export type QuerySuggestion = {
  label: string;
  replacement: string;
  range: SourceRange;
};

export type QueryDiagnostic = {
  severity: "error" | "warning";
  message: string;
  range: SourceRange;
  suggestion?: QuerySuggestion;
};

export type ParsedUnifiedQuery = {
  raw: string;
  commandMode: boolean;
  commandQuery: string;
  filter: FilterNode | null;
  atoms: QueryAtom[];
  text: string;
  textTerms: string[];
  modifiers: QueryModifiers;
  tokens: ClassifiedToken[];
  diagnostics: QueryDiagnostic[];
  valid: boolean;
  /** True when the draft can display live candidate results while typing (e.g. `has:`, `read-:`, `priority >=`). */
  previewable: boolean;
  hasStructuredFilter: boolean;
  hasDerivedFilter: boolean;
  match: (note: Note, tags?: ReadonlySet<string>, now?: number) => boolean;
};

export type ParseUnifiedOptions = {
  /** Interpret unversioned legacy syntax where bare words are tags. */
  legacy?: boolean;
  /** Allow a leading `>` to enter command-only mode (Cmd+K). */
  allowCommandPrefix?: boolean;
};

// ------------------------------------------------------------------ lexer

type RawTokenKind = "lparen" | "rparen" | "and" | "or" | "not" | "cmp" | "word";

type RawToken = {
  kind: RawTokenKind;
  raw: string;
  start: number;
  end: number;
};

function scanTokens(source: string): { tokens: RawToken[]; diagnostics: QueryDiagnostic[] } {
  const tokens: RawToken[] = [];
  const diagnostics: QueryDiagnostic[] = [];
  let i = 0;
  const n = source.length;

  const isSpace = (ch: string) => /\s/.test(ch);
  const isBreak = (ch: string) =>
    isSpace(ch) || ch === "(" || ch === ")" || ch === "&" || ch === "|" || ch === "!";

  while (i < n) {
    if (isSpace(source[i]!)) {
      i++;
      continue;
    }
    const start = i;
    const ch = source[i]!;
    const two = source.slice(i, i + 2);

    if (ch === "(") {
      tokens.push({ kind: "lparen", raw: "(", start, end: ++i });
      continue;
    }
    if (ch === ")") {
      tokens.push({ kind: "rparen", raw: ")", start, end: ++i });
      continue;
    }
    if (two === "&&") {
      tokens.push({ kind: "and", raw: "&&", start, end: (i += 2) });
      continue;
    }
    if (ch === "&") {
      tokens.push({ kind: "and", raw: "&", start, end: ++i });
      continue;
    }
    if (two === "||") {
      tokens.push({ kind: "or", raw: "||", start, end: (i += 2) });
      continue;
    }
    if (ch === "|") {
      tokens.push({ kind: "or", raw: "|", start, end: ++i });
      continue;
    }
    if (two === "==" || two === "!=" || two === ">=" || two === "<=") {
      tokens.push({ kind: "cmp", raw: two, start, end: (i += 2) });
      continue;
    }
    if (ch === ">" || ch === "<" || ch === "=") {
      tokens.push({ kind: "cmp", raw: ch, start, end: ++i });
      continue;
    }
    if (ch === "!") {
      tokens.push({ kind: "not", raw: "!", start, end: ++i });
      continue;
    }

    // Word, tag, property:value, or quoted string.
    // A word may contain an embedded quoted segment like status:"on hold" or #"my tag".
    while (i < n) {
      const c = source[i]!;
      if (c === '"' || c === "'") {
        const quoteStart = i;
        const quote = c;
        i++;
        let closed = false;
        while (i < n) {
          if (source[i] === "\\" && i + 1 < n) {
            i += 2;
            continue;
          }
          if (source[i] === quote) {
            i++;
            closed = true;
            break;
          }
          i++;
        }
        if (!closed) {
          diagnostics.push({
            severity: "error",
            message: `Unclosed quote ${quote}.`,
            range: { start: quoteStart, end: i },
          });
        }
        continue;
      }
      // Stop before comparison operators unless we are inside a colon value like `priority:>3` or `status:!=done`.
      const sliceSoFar = source.slice(start, i);
      const inColonValue = sliceSoFar.includes(":");
      if (!inColonValue && (c === "=" || c === ">" || c === "<")) break;
      if (!inColonValue && source.slice(i, i + 2) === "!=") break;
      if (isBreak(c)) {
        // Allow `!` right after `:` for `prop:!=val`.
        if (inColonValue && source.slice(i, i + 2) === "!=") {
          i += 2;
          continue;
        }
        break;
      }
      i++;
    }

    tokens.push({
      kind: "word",
      raw: source.slice(start, i),
      start,
      end: i,
    });
  }

  return { tokens, diagnostics };
}

// ------------------------------------------------------------ fuzzy helper

function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0]!;
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j]!;
      dp[j] =
        a[i - 1] === b[j - 1]
          ? prev
          : 1 + Math.min(prev, dp[j]!, dp[j - 1]!);
      prev = temp;
    }
  }
  return dp[n]!;
}

function closestMatch(target: string, candidates: readonly string[]): string | undefined {
  const lower = target.toLowerCase();
  let best: string | undefined;
  let bestDist = Infinity;
  for (const candidate of candidates) {
    const dist = editDistance(lower, candidate.toLowerCase());
    if (dist < bestDist && dist <= Math.max(2, Math.floor(candidate.length / 2))) {
      bestDist = dist;
      best = candidate;
    }
  }
  return best;
}

// --------------------------------------------------------------- modifiers

const builtinSortFields = ["relevance", "modified", "created", "opened", "title"] as const;
const builtinGroupFields = ["tag", "tags", "kind"] as const;
const dateBuckets = new Set<DateBucket>(["day", "week", "month", "year"]);

function resolveSortTarget(
  rawField: string,
  catalog: PropertyCatalog,
): { field: string; property?: Property } | null {
  const lower = rawField.toLowerCase();
  if ((builtinSortFields as readonly string[]).includes(lower)) {
    return { field: lower };
  }
  const property = findProperty(catalog, rawField);
  if (property) return { field: property.key, property };
  return null;
}

function resolveGroupTarget(
  rawField: string,
  catalog: PropertyCatalog,
): { field: string; property?: Property } | null {
  const lower = rawField.toLowerCase();
  if (lower === "tag" || lower === "tags") return { field: "tag" };
  if (lower === "kind") return { field: "kind" };
  const property = findProperty(catalog, rawField);
  if (property) {
    if (property.id === "tags") return { field: "tag", property };
    return { field: property.key, property };
  }
  return null;
}

function parseModifierToken(
  token: RawToken,
  catalog: PropertyCatalog,
  modifiers: QueryModifiers,
  tokens: ClassifiedToken[],
  diagnostics: QueryDiagnostic[],
): boolean {
  const lower = token.raw.toLowerCase();
  const range: SourceRange = { start: token.start, end: token.end };

  if (lower.startsWith("sort:")) {
    const body = token.raw.slice(5);
    const parts = body.split(":");
    const fieldRaw = parts[0] ?? "";
    const dirRaw = parts[1]?.toLowerCase();
    if (!fieldRaw) {
      diagnostics.push({
        severity: "error",
        message: "Specify a sort field, e.g. sort:modified or sort:title:asc.",
        range,
      });
      tokens.push({
        kind: "error",
        raw: token.raw,
        range,
        label: "Incomplete sort",
        detail: "Choose a field such as modified, created, opened, title, or a property.",
        valid: false,
      });
      return true;
    }
    const target = resolveSortTarget(fieldRaw, catalog);
    if (!target) {
      const candidates = [
        ...builtinSortFields,
        ...catalog.all().map((p) => p.property.key),
      ];
      const guess = closestMatch(fieldRaw, candidates);
      diagnostics.push({
        severity: "error",
        message: guess
          ? `Unknown sort field "${fieldRaw}". Did you mean "${guess}"?`
          : `Unknown sort field "${fieldRaw}".`,
        range,
        suggestion: guess
          ? {
              label: `sort:${guess}${dirRaw ? `:${dirRaw}` : ""}`,
              replacement: `sort:${guess}${dirRaw ? `:${dirRaw}` : ""}`,
              range,
            }
          : undefined,
      });
      tokens.push({
        kind: "error",
        raw: token.raw,
        range,
        label: "Unknown sort target",
        detail: guess ? `Did you mean sort:${guess}?` : `No sortable field named "${fieldRaw}".`,
        valid: false,
      });
      return true;
    }
    let direction: SortDirection | undefined;
    if (dirRaw !== undefined && dirRaw !== "") {
      if (dirRaw === "asc" || dirRaw === "desc") {
        direction = dirRaw;
      } else {
        diagnostics.push({
          severity: "error",
          message: `Unknown sort direction "${dirRaw}". Use "asc" or "desc".`,
          range,
          suggestion: {
            label: `sort:${target.field}:desc`,
            replacement: `sort:${target.field}:desc`,
            range,
          },
        });
        tokens.push({
          kind: "error",
          raw: token.raw,
          range,
          label: "Invalid sort direction",
          detail: 'Use "asc" or "desc".',
          valid: false,
        });
        return true;
      }
    }
    modifiers.sorts.push({
      field: target.field,
      property: target.property,
      direction,
      range,
    });
    tokens.push({
      kind: "modifier",
      raw: token.raw,
      range,
      label: "Sort",
      detail: `Sort by ${target.property?.name ?? target.field}${direction ? ` (${direction})` : ""}`,
      property: target.property,
      valid: true,
    });
    return true;
  }

  if (lower.startsWith("group:")) {
    const body = token.raw.slice(6);
    const parts = body.split(":");
    const fieldRaw = parts[0] ?? "";
    const bucketRaw = parts[1]?.toLowerCase();
    if (!fieldRaw) {
      diagnostics.push({
        severity: "error",
        message: "Specify a grouping field, e.g. group:tag or group:modified:month.",
        range,
      });
      tokens.push({
        kind: "error",
        raw: token.raw,
        range,
        label: "Incomplete group",
        detail: "Choose a property, tag, or kind to group results by.",
        valid: false,
      });
      return true;
    }
    const target = resolveGroupTarget(fieldRaw, catalog);
    if (!target) {
      const candidates = [
        ...builtinGroupFields,
        ...catalog.all().map((p) => p.property.key),
      ];
      const guess = closestMatch(fieldRaw, candidates);
      diagnostics.push({
        severity: "error",
        message: guess
          ? `Unknown group field "${fieldRaw}". Did you mean "${guess}"?`
          : `Unknown group field "${fieldRaw}".`,
        range,
        suggestion: guess
          ? {
              label: `group:${guess}${bucketRaw ? `:${bucketRaw}` : ""}`,
              replacement: `group:${guess}${bucketRaw ? `:${bucketRaw}` : ""}`,
              range,
            }
          : undefined,
      });
      tokens.push({
        kind: "error",
        raw: token.raw,
        range,
        label: "Unknown group target",
        detail: guess ? `Did you mean group:${guess}?` : `No groupable field named "${fieldRaw}".`,
        valid: false,
      });
      return true;
    }
    let bucket: DateBucket | undefined;
    if (bucketRaw !== undefined && bucketRaw !== "") {
      if (dateBuckets.has(bucketRaw as DateBucket)) {
        bucket = bucketRaw as DateBucket;
      } else {
        diagnostics.push({
          severity: "error",
          message: `Unknown date bucket "${bucketRaw}". Use day, week, month, or year.`,
          range,
          suggestion: {
            label: `group:${target.field}:month`,
            replacement: `group:${target.field}:month`,
            range,
          },
        });
        tokens.push({
          kind: "error",
          raw: token.raw,
          range,
          label: "Invalid date bucket",
          detail: "Use day, week, month, or year.",
          valid: false,
        });
        return true;
      }
    }
    modifiers.groups.push({
      field: target.field,
      property: target.property,
      bucket,
      range,
    });
    tokens.push({
      kind: "modifier",
      raw: token.raw,
      range,
      label: "Group",
      detail: `Group by ${target.property?.name ?? target.field}${bucket ? ` (${bucket})` : ""}`,
      property: target.property,
      valid: true,
    });
    return true;
  }

  if (lower.startsWith("limit:")) {
    const rawValue = token.raw.slice(6);
    const num = Number(rawValue);
    if (!rawValue || !Number.isInteger(num) || num <= 0) {
      diagnostics.push({
        severity: "error",
        message: "Limit must be a positive whole number, e.g. limit:10.",
        range,
        suggestion: { label: "limit:10", replacement: "limit:10", range },
      });
      tokens.push({
        kind: "error",
        raw: token.raw,
        range,
        label: "Invalid limit",
        detail: "Provide a positive integer.",
        valid: false,
      });
      return true;
    }
    modifiers.limit = { value: num, range };
    tokens.push({
      kind: "modifier",
      raw: token.raw,
      range,
      label: "Limit",
      detail: `Show at most ${num} notes`,
      valid: true,
    });
    return true;
  }

  return false;
}

// ------------------------------------------------------------- classifiers

function normalizeCompareOp(op: string): PropertyOperator {
  if (op === "==" || op === "=") return "=";
  return op as PropertyOperator;
}

function unquoteComposite(raw: string): string {
  const match = /^([^"']*)("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')$/.exec(raw);
  if (!match) return unquoteString(raw);
  return match[1]! + unquoteString(match[2]!);
}

function emitColonPropertyTokens(
  raw: string,
  start: number,
  term: PropertyTerm,
  out: ClassifiedToken[],
) {
  const colon = raw.indexOf(":");
  if (term.kind === "prefix") {
    const names = term.properties.map((p) => p.name).join(", ");
    const isHas = term.op === "has" && raw.toLowerCase().startsWith("has:");
    if (colon <= 0) {
      out.push({
        kind: "property-name",
        raw,
        range: { start, end: start + raw.length },
        label: `Properties: ${term.prefix}*`,
        detail: `Matches: ${names}`,
        valid: true,
      });
      return;
    }
    out.push({
      kind: "property-name",
      raw: raw.slice(0, colon),
      range: { start, end: start + colon },
      label: isHas ? "Property check" : `Properties: ${term.prefix}*`,
      detail: `Matching properties: ${names}`,
      valid: true,
    });
    out.push({
      kind: "property-op",
      raw: ":",
      range: { start: start + colon, end: start + colon + 1 },
      label: "Operator",
      valid: true,
    });
    const right = raw.slice(colon + 1);
    if (right) {
      out.push({
        kind: isHas ? "property-name" : "property-value",
        raw: right,
        range: { start: start + colon + 1, end: start + raw.length },
        label: isHas ? `Prefix: ${term.prefix}*` : "Value",
        detail: isHas
          ? `Matching properties: ${names}`
          : `${names} ${term.compareOp ?? "="} ${term.value ?? term.op}`,
        valid: true,
      });
    }
    return;
  }
  if (colon <= 0) {
    out.push({
      kind: "property-name",
      raw,
      range: { start, end: start + raw.length },
      label: `Property: ${term.property.name}`,
      property: term.property,
      valid: true,
    });
    return;
  }
  const left = raw.slice(0, colon);
  const right = raw.slice(colon + 1);
  out.push({
    kind: "property-name",
    raw: left,
    range: { start, end: start + colon },
    label: term.kind === "has" ? "Property check" : `Property: ${term.property.name}`,
    detail:
      term.kind === "has"
        ? `Notes that have ${term.property.name}`
        : `Filter by ${term.property.name}`,
    property: term.property,
    valid: true,
  });
  out.push({
    kind: "property-op",
    raw: ":",
    range: { start: start + colon, end: start + colon + 1 },
    label: "Operator",
    valid: true,
  });
  if (right) {
    out.push({
      kind: term.kind === "has" ? "property-name" : "property-value",
      raw: right,
      range: { start: start + colon + 1, end: start + raw.length },
      label: term.kind === "has" ? `Property: ${term.property.name}` : "Value",
      detail:
        term.kind === "compare"
          ? `${term.property.name} ${term.op} ${term.value}`
          : term.kind === "empty"
            ? `${term.property.name} is empty`
            : term.kind === "has"
              ? `Has ${term.property.name}`
              : `${term.property.name} count ${term.op} ${term.value}`,
      property: term.property,
      valid: true,
    });
  }
}

type StructuredUnit = {
  node: FilterNode;
  atom: QueryAtom;
};

// ------------------------------------------------------------------ parser

/**
 * Parse a unified query expression in a single pass, producing:
 * - structured Boolean filter AST (`filter`, `match`, `atoms`)
 * - ordered free-text search phrase (`text`, `textTerms`)
 * - ordered display modifiers (`sort:`, `group:`, `limit:`)
 * - classified tokens with exact source ranges for highlighting and tooltips
 * - diagnostics with suggested fixes
 */
export function parseUnifiedQuery(
  raw: string,
  catalog: PropertyCatalog,
  options: ParseUnifiedOptions = {},
): ParsedUnifiedQuery {
  const { legacy = false, allowCommandPrefix = false } = options;

  // Check for Cmd+K leading `>` command-only mode.
  // `priority > 3` starts with `priority`, never `>`.
  if (allowCommandPrefix) {
    const leadMatch = /^(\s*)(>)(.*)$/s.exec(raw);
    if (leadMatch) {
      const prefixStart = leadMatch[1]!.length;
      const prefixEnd = prefixStart + 1;
      const rest = leadMatch[3] ?? "";
      const restStart = prefixEnd + (rest.length - rest.trimStart().length);
      const commandQuery = rest.trim();
      const tokens: ClassifiedToken[] = [
        {
          kind: "command-prefix",
          raw: ">",
          range: { start: prefixStart, end: prefixEnd },
          label: "Command search",
          detail: "Searches available commands only",
          valid: true,
        },
      ];
      if (commandQuery) {
        tokens.push({
          kind: "text",
          raw: commandQuery,
          range: { start: restStart, end: restStart + commandQuery.length },
          label: "Command query",
          detail: `Filter commands matching "${commandQuery}"`,
          valid: true,
        });
      }
      return {
        raw,
        commandMode: true,
        commandQuery,
        filter: null,
        atoms: [],
        text: "",
        textTerms: [],
        modifiers: { sorts: [], groups: [] },
        tokens,
        diagnostics: [],
        valid: true,
        previewable: false,
        hasStructuredFilter: false,
        hasDerivedFilter: false,
        match: () => false,
      };
    }
  }

  const { tokens: scanned, diagnostics } = scanTokens(raw);
  const classified: ClassifiedToken[] = [];
  const modifiers: QueryModifiers = { sorts: [], groups: [] };
  const atoms: QueryAtom[] = [];
  const textPieces: { raw: string; range: SourceRange }[] = [];
  let previewableErrors = 0;

  // Phase 1: strip display modifiers (`sort:`, `group:`, `limit:`) while keeping
  // all remaining tokens in order for Boolean/filter + free-text parsing.
  const stream: RawToken[] = [];
  for (const tok of scanned) {
    if (
      tok.kind === "word" &&
      !legacy &&
      parseModifierToken(tok, catalog, modifiers, classified, diagnostics)
    ) {
      continue;
    }
    stream.push(tok);
  }

  // Helper: check if stream[idx] starts a structured predicate (tag, property, operator).
  function tryConsumeStructured(idx: number): { next: number; unit: StructuredUnit } | null {
    const tok = stream[idx];
    if (!tok || tok.kind !== "word") return null;
    const range: SourceRange = { start: tok.start, end: tok.end };

    // 1. Explicit tag: `#work`, `#"my tag"`
    if (tok.raw.startsWith("#")) {
      const inner = unquoteString(tok.raw.slice(1));
      if (!inner) {
        diagnostics.push({
          severity: "error",
          message: "Enter a tag name after #.",
          range,
        });
        classified.push({
          kind: "error",
          raw: tok.raw,
          range,
          label: "Incomplete tag",
          detail: "Add a tag name after #.",
          valid: false,
        });
        return {
          next: idx + 1,
          unit: {
            node: { kind: "tag", tag: "", range },
            atom: { tag: "" },
          },
        };
      }
      const tag = normalizeTag(inner);
      classified.push({
        kind: "tag",
        raw: tok.raw,
        range,
        label: `Tag: #${inner}`,
        detail: `Notes tagged with #${inner}`,
        tagName: tag,
        valid: true,
      });
      const atom: QueryAtom = { tag };
      atoms.push(atom);
      return {
        next: idx + 1,
        unit: { node: { kind: "tag", tag, range }, atom },
      };
    }

    // 2. Infix property comparison: `priority >= 3`, `status != "on hold"`, `authors.length > 2`
    // Also supports prefix property names like `prio >= 3` or `read- == true`.
    const nextTok = stream[idx + 1];
    if (nextTok && nextTok.kind === "cmp") {
      const lenMatch = /^(.+?)(\.length)$/i.exec(tok.raw);
      const propName = lenMatch ? lenMatch[1]! : tok.raw;
      const isLength = !!lenMatch;
      const property = findProperty(catalog, propName);
      const prefixMatches = property ? null : findPropertiesByPrefix(catalog, propName);
      if (property || prefixMatches?.length) {
        const displayName = property
          ? property.name
          : prefixMatches!.map((p) => p.name).join(", ");
        const valTok = stream[idx + 2];
        const op = normalizeCompareOp(nextTok.raw);
        classified.push({
          kind: "property-name",
          raw: tok.raw,
          range,
          label: property ? `Property: ${property.name}` : `Properties: ${propName}*`,
          detail: `Compare ${displayName}`,
          property,
          valid: true,
        });
        if (!valTok || valTok.kind !== "word") {
          const errRange: SourceRange = { start: tok.start, end: nextTok.end };
          diagnostics.push({
            severity: "error",
            message: `Expected a value after "${nextTok.raw}" for ${displayName}.`,
            range: errRange,
          });
          previewableErrors++;
          classified.push({
            kind: "error",
            raw: nextTok.raw,
            range: { start: nextTok.start, end: nextTok.end },
            label: "Missing value",
            detail: `Enter a value after ${nextTok.raw}`,
            valid: false,
          });
          const previewTerm: PropertyTerm = property
            ? { kind: "has", property }
            : {
                kind: "prefix",
                prefix: propName,
                properties: prefixMatches!,
                op: "has",
              };
          return {
            next: idx + 2,
            unit: {
              node: { kind: "property", term: previewTerm, range: errRange },
              atom: { property: previewTerm },
            },
          };
        }
        const value = unquoteString(valTok.raw);
        const fullRange: SourceRange = { start: tok.start, end: valTok.end };
        classified.push({
          kind: "property-op",
          raw: nextTok.raw,
          range: { start: nextTok.start, end: nextTok.end },
          label: "Comparison",
          detail: `${displayName} ${nextTok.raw} ${value}`,
          valid: true,
        });
        let term: PropertyTerm;
        if (isLength) {
          const num = Number(value);
          if (!Number.isFinite(num)) {
            diagnostics.push({
              severity: "error",
              message: `Expected a number for ${displayName}.length.`,
              range: { start: valTok.start, end: valTok.end },
            });
            classified.push({
              kind: "error",
              raw: valTok.raw,
              range: { start: valTok.start, end: valTok.end },
              label: "Expected number",
              valid: false,
            });
            term = property
              ? { kind: "length", property, op, value: 0 }
              : {
                  kind: "prefix",
                  prefix: propName,
                  properties: prefixMatches!,
                  op: "length",
                  compareOp: op,
                  value: 0,
                };
          } else {
            classified.push({
              kind: "property-value",
              raw: valTok.raw,
              range: { start: valTok.start, end: valTok.end },
              label: "Value",
              detail: `${displayName} count ${nextTok.raw} ${num}`,
              property,
              valid: true,
            });
            term = property
              ? { kind: "length", property, op, value: num }
              : {
                  kind: "prefix",
                  prefix: propName,
                  properties: prefixMatches!,
                  op: "length",
                  compareOp: op,
                  value: num,
                };
          }
        } else {
          classified.push({
            kind: "property-value",
            raw: valTok.raw,
            range: { start: valTok.start, end: valTok.end },
            label: "Value",
            detail: `${displayName} ${nextTok.raw} ${value}`,
            property,
            valid: true,
          });
          term = property
            ? { kind: "compare", property, op, value }
            : {
                kind: "prefix",
                prefix: propName,
                properties: prefixMatches!,
                op: "compare",
                compareOp: op,
                value,
              };
        }
        const atom: QueryAtom = { property: term };
        atoms.push(atom);
        return {
          next: idx + 3,
          unit: { node: { kind: "property", term, range: fullRange }, atom },
        };
      }
    }

    // 3. Contributed operators (`in:onenote`, etc.) and colon property terms (`modified:today`, `has:deadline`, `priority:>3`, `kind:canvas`)
    if (tok.raw.includes(":")) {
      const normalized = unquoteComposite(tok.raw).replace(/^date:/i, "created:");
      const opMatch = parseOperator(normalized);
      if (opMatch) {
        classified.push({
          kind: "operator",
          raw: tok.raw,
          range,
          label: `Filter: ${opMatch.operator.prefix}`,
          detail: `Match ${opMatch.operator.prefix}:${opMatch.argument}`,
          valid: true,
        });
        const atom: QueryAtom = { operator: opMatch };
        atoms.push(atom);
        return {
          next: idx + 1,
          unit: {
            node: {
              kind: "operator",
              operator: opMatch.operator,
              argument: opMatch.argument,
              range,
            },
            atom,
          },
        };
      }

      const propTerm = parsePropertyTerm(normalized, catalog);
      if (propTerm) {
        emitColonPropertyTokens(tok.raw, tok.start, propTerm, classified);
        if (
          propTerm.kind === "compare" &&
          propTerm.property.id === "tags" &&
          propTerm.op === "="
        ) {
          const tag = normalizeTag(propTerm.value);
          const atom: QueryAtom = { tag };
          atoms.push(atom);
          return {
            next: idx + 1,
            unit: { node: { kind: "tag", tag, range }, atom },
          };
        }
        const atom: QueryAtom = { property: propTerm };
        atoms.push(atom);
        return {
          next: idx + 1,
          unit: { node: { kind: "property", term: propTerm, range }, atom },
        };
      }

      // Check for incomplete colon property like `priority:`, `read-:`, or `has:`
      const colonIdx = tok.raw.indexOf(":");
      const prefix = tok.raw.slice(0, colonIdx);
      const suffix = tok.raw.slice(colonIdx + 1);
      if (prefix.toLowerCase() === "has" && !suffix) {
        const allProps = catalog.all().map((entry) => entry.property);
        const previewTerm: PropertyTerm = {
          kind: "prefix",
          prefix: "",
          properties: allProps,
          op: "has",
        };
        diagnostics.push({
          severity: "error",
          message: "Specify a property name after has:.",
          range,
        });
        previewableErrors++;
        classified.push({
          kind: "property-name",
          raw: tok.raw,
          range,
          label: "Property check",
          detail: "Choose a property below; showing notes with matching properties.",
          valid: true,
        });
        return {
          next: idx + 1,
          unit: {
            node: { kind: "property", term: previewTerm, range },
            atom: { property: previewTerm },
          },
        };
      }
      const propKey = prefix.replace(/\.length$/i, "");
      const maybeProp = findProperty(catalog, propKey);
      const maybePrefix = maybeProp ? null : findPropertiesByPrefix(catalog, propKey);
      if ((maybeProp || maybePrefix?.length) && (!suffix || /^(>=|<=|!=|>|<|=)$/.test(suffix))) {
        const displayName = maybeProp
          ? maybeProp.name
          : maybePrefix!.map((p) => p.name).join(", ");
        const previewTerm: PropertyTerm = maybeProp
          ? { kind: "has", property: maybeProp }
          : { kind: "prefix", prefix: propKey, properties: maybePrefix!, op: "has" };
        diagnostics.push({
          severity: "error",
          message: `Expected a value for ${displayName} after "${tok.raw}".`,
          range,
        });
        previewableErrors++;
        classified.push({
          kind: "property-name",
          raw: tok.raw,
          range,
          label: maybeProp ? `Property: ${maybeProp.name}` : `Properties: ${propKey}*`,
          detail: `Enter a value for ${displayName}; showing notes with matching properties.`,
          property: maybeProp,
          valid: true,
        });
        return {
          next: idx + 1,
          unit: {
            node: { kind: "property", term: previewTerm, range },
            atom: { property: previewTerm },
          },
        };
      }
    }

    // 4. Legacy mode: bare words are tags!
    if (legacy) {
      const inner = unquoteString(tok.raw);
      const tag = normalizeTag(inner);
      classified.push({
        kind: "tag",
        raw: tok.raw,
        range,
        label: `Tag: ${inner}`,
        detail: `Legacy tag filter "${inner}"`,
        tagName: tag,
        valid: true,
      });
      const atom: QueryAtom = { tag };
      atoms.push(atom);
      return {
        next: idx + 1,
        unit: { node: { kind: "tag", tag, range }, atom },
      };
    }

    return null;
  }

  // Recursive descent over the stream:
  // At top level, free-text words can appear between structured filters;
  // inside explicit Boolean operators (`||`, `&&`, `!`, `(...)`), only structured
  // predicates are allowed — if free text appears with `||` or `!` or inside `(...)`,
  // flag it as ambiguous and never silently turn OR into AND.
  let pos = 0;

  function peek(offset = 0): RawToken | undefined {
    return stream[pos + offset];
  }

  function isStructuredAt(idx: number): boolean {
    const tok = stream[idx];
    if (!tok) return false;
    if (tok.kind === "lparen" || tok.kind === "not") return true;
    if (tok.kind !== "word") return false;
    if (tok.raw.startsWith("#")) return true;
    if (legacy) return true;
    const next = stream[idx + 1];
    if (next?.kind === "cmp") {
      const propName = tok.raw.replace(/\.length$/i, "");
      if (findProperty(catalog, propName) || findPropertiesByPrefix(catalog, propName).length)
        return true;
    }
    if (tok.raw.includes(":")) {
      const normalized = unquoteComposite(tok.raw).replace(/^date:/i, "created:");
      if (parseOperator(normalized)) return true;
      if (parsePropertyTerm(normalized, catalog)) return true;
      const prefix = tok.raw.slice(0, tok.raw.indexOf(":"));
      if (prefix.toLowerCase() === "has" && tok.raw.endsWith(":")) return true;
      const keyName = prefix.replace(/\.length$/i, "");
      if (findProperty(catalog, keyName) || findPropertiesByPrefix(catalog, keyName).length)
        return true;
    }
    return false;
  }

  function parsePrimary(inBooleanContext: boolean): FilterNode | null {
    const tok = peek();
    if (!tok) return null;

    if (tok.kind === "not") {
      pos++;
      classified.push({
        kind: "boolean",
        raw: tok.raw,
        range: { start: tok.start, end: tok.end },
        label: "Exclude (NOT)",
        detail: "Exclude matching notes",
        valid: true,
      });
      const child = parsePrimary(true);
      if (!child) {
        diagnostics.push({
          severity: "error",
          message: 'Expected a tag or filter after "!".',
          range: { start: tok.start, end: tok.end },
        });
        return null;
      }
      return {
        kind: "not",
        child,
        range: { start: tok.start, end: child.range.end },
      };
    }

    if (tok.kind === "lparen") {
      pos++;
      classified.push({
        kind: "boolean",
        raw: "(",
        range: { start: tok.start, end: tok.end },
        label: "Group start",
        valid: true,
      });
      const inner = parseOr(true);
      const close = peek();
      if (close?.kind === "rparen") {
        pos++;
        classified.push({
          kind: "boolean",
          raw: ")",
          range: { start: close.start, end: close.end },
          label: "Group end",
          valid: true,
        });
      } else {
        diagnostics.push({
          severity: "error",
          message: 'Missing closing ")".',
          range: { start: tok.start, end: inner?.range.end ?? tok.end },
        });
      }
      if (!inner) {
        diagnostics.push({
          severity: "error",
          message: "Empty parentheses group.",
          range: { start: tok.start, end: close?.end ?? tok.end },
        });
      }
      return inner;
    }

    const structured = tryConsumeStructured(pos);
    if (structured) {
      pos = structured.next;
      return structured.unit.node;
    }

    if (inBooleanContext && tok.kind === "word") {
      // Free text appeared where a structured predicate was expected (e.g. `#work || neural networks` or `!neural`).
      const start = tok.start;
      const words: string[] = [];
      while (peek()?.kind === "word" && !isStructuredAt(pos)) {
        const w = stream[pos++]!;
        words.push(w.raw);
        classified.push({
          kind: "error",
          raw: w.raw,
          range: { start: w.start, end: w.end },
          label: "Ambiguous text in Boolean group",
          detail: "Text search applies to the whole query; put it outside Boolean OR/NOT groups.",
          valid: false,
        });
      }
      const end = stream[pos - 1]!.end;
      diagnostics.push({
        severity: "error",
        message: `Text search "${words.join(" ")}" applies to the whole query and cannot be combined with Boolean operators. Wrap filters in parentheses instead.`,
        range: { start, end },
      });
      return null;
    }

    return null;
  }

  function parseAnd(inBooleanContext: boolean): FilterNode | null {
    const first = parsePrimary(inBooleanContext);
    if (!first) return null;
    const children: FilterNode[] = [first];

    while (pos < stream.length) {
      const tok = peek()!;
      if (tok.kind === "and") {
        pos++;
        classified.push({
          kind: "boolean",
          raw: tok.raw,
          range: { start: tok.start, end: tok.end },
          label: "AND",
          detail: "Both filters must match",
          valid: true,
        });
        const next = parsePrimary(true);
        if (!next) {
          diagnostics.push({
            severity: "error",
            message: `Expected a filter after "${tok.raw}".`,
            range: { start: tok.start, end: tok.end },
          });
          break;
        }
        children.push(next);
        continue;
      }
      // Implicit AND between adjacent structured predicates
      if (isStructuredAt(pos)) {
        const next = parsePrimary(inBooleanContext);
        if (!next) break;
        children.push(next);
        continue;
      }
      break;
    }

    if (children.length === 1) return children[0]!;
    return {
      kind: "and",
      children,
      range: {
        start: children[0]!.range.start,
        end: children[children.length - 1]!.range.end,
      },
    };
  }

  function parseOr(inBooleanContext: boolean): FilterNode | null {
    const first = parseAnd(inBooleanContext);
    if (!first) return null;
    const children: FilterNode[] = [first];

    while (peek()?.kind === "or") {
      const op = stream[pos++]!;
      classified.push({
        kind: "boolean",
        raw: op.raw,
        range: { start: op.start, end: op.end },
        label: "OR",
        detail: "Either filter may match",
        valid: true,
      });
      const next = parseAnd(true);
      if (!next) {
        diagnostics.push({
          severity: "error",
          message: `Expected a filter after "${op.raw}".`,
          range: { start: op.start, end: op.end },
        });
        break;
      }
      children.push(next);
    }

    if (children.length === 1) return children[0]!;
    return {
      kind: "or",
      children,
      range: {
        start: children[0]!.range.start,
        end: children[children.length - 1]!.range.end,
      },
    };
  }

  const topFilters: FilterNode[] = [];

  while (pos < stream.length) {
    const tok = peek()!;

    if (isStructuredAt(pos)) {
      const node = parseOr(false);
      if (node) topFilters.push(node);
      continue;
    }

    if (tok.kind === "or" || tok.kind === "and") {
      pos++;
      diagnostics.push({
        severity: "error",
        message:
          tok.kind === "or"
            ? `Unexpected "${tok.raw}". Text search cannot be combined with OR; wrap filters in parentheses.`
            : `Unexpected "${tok.raw}" without a preceding filter.`,
        range: { start: tok.start, end: tok.end },
      });
      classified.push({
        kind: "error",
        raw: tok.raw,
        range: { start: tok.start, end: tok.end },
        label: "Unexpected operator",
        valid: false,
      });
      continue;
    }

    if (tok.kind === "rparen") {
      pos++;
      diagnostics.push({
        severity: "error",
        message: 'Unexpected ")".',
        range: { start: tok.start, end: tok.end },
      });
      classified.push({
        kind: "error",
        raw: ")",
        range: { start: tok.start, end: tok.end },
        label: "Unmatched )",
        valid: false,
      });
      continue;
    }

    if (tok.kind === "cmp") {
      pos++;
      diagnostics.push({
        severity: "error",
        message: `Unexpected comparison "${tok.raw}".`,
        range: { start: tok.start, end: tok.end },
      });
      classified.push({
        kind: "error",
        raw: tok.raw,
        range: { start: tok.start, end: tok.end },
        label: "Unexpected comparison",
        valid: false,
      });
      continue;
    }

    // Free-text word(s): group contiguous free-text words into a single highlight span.
    const start = tok.start;
    let end = tok.end;
    const words: string[] = [unquoteString(tok.raw)];
    pos++;
    while (pos < stream.length) {
      const next = peek()!;
      if (next.kind !== "word" || isStructuredAt(pos)) break;
      words.push(unquoteString(next.raw));
      end = next.end;
      pos++;
    }
    const phraseRaw = raw.slice(start, end);
    textPieces.push({ raw: words.join(" "), range: { start, end } });
    classified.push({
      kind: "text",
      raw: phraseRaw,
      range: { start, end },
      label: "Search phrase",
      detail: "Matched with lexical and local semantic search",
      valid: true,
    });
  }

  classified.sort((a, b) => a.range.start - b.range.start);

  const filter: FilterNode | null =
    topFilters.length === 0
      ? null
      : topFilters.length === 1
        ? topFilters[0]!
        : {
            kind: "and",
            children: topFilters,
            range: {
              start: topFilters[0]!.range.start,
              end: topFilters[topFilters.length - 1]!.range.end,
            },
          };

  const text = textPieces.map((p) => p.raw).join(" ").trim();
  const textTerms = searchTerms(text);
  const errorCount = diagnostics.filter((d) => d.severity === "error").length;
  const valid = errorCount === 0;
  const previewable = valid || (previewableErrors > 0 && previewableErrors === errorCount);

  const hasDerivedFilter = atoms.some((atom) => {
    if (atom.operator) return true;
    if (!atom.property) return false;
    if (atom.property.kind === "prefix") {
      return atom.property.properties.some((p) => !!catalog.get(p.id)?.read);
    }
    return !!catalog.get(atom.property.property.id)?.read;
  });

  function evalFilter(
    node: FilterNode,
    note: Note,
    tags: ReadonlySet<string>,
    now: number,
  ): boolean {
    switch (node.kind) {
      case "tag":
        return (
          tags.has(node.tag) ||
          readTags(note).some(
            (t) => normalizeTag(t) === node.tag || tagSearchName(t) === node.tag,
          )
        );
      case "property":
        return matchPropertyTerm(node.term, note, catalog, now);
      case "operator":
        return node.operator.match(note, node.argument);
      case "not":
        return !evalFilter(node.child, note, tags, now);
      case "and":
        return node.children.every((child) => evalFilter(child, note, tags, now));
      case "or":
        return node.children.some((child) => evalFilter(child, note, tags, now));
    }
  }

  const match = (note: Note, tags?: ReadonlySet<string>, now = Date.now()) => {
    if (!valid && !previewable) return false;
    if (!filter) return true;
    const tagSet = tags ?? new Set(readTags(note).map(normalizeTag));
    return evalFilter(filter, note, tagSet, now);
  };

  return {
    raw,
    commandMode: false,
    commandQuery: "",
    filter,
    atoms,
    text,
    textTerms,
    modifiers,
    tokens: classified,
    diagnostics,
    valid,
    previewable,
    hasStructuredFilter: filter !== null,
    hasDerivedFilter,
    match,
  };
}

// -------------------------------------------------- expression sync helpers

function spliceRanges(
  source: string,
  removals: readonly SourceRange[],
  addition?: string,
): string {
  const sorted = [...removals].sort((a, b) => b.start - a.start);
  let next = source;
  for (const range of sorted) {
    next = next.slice(0, range.start) + next.slice(range.end);
  }
  next = next.replace(/\s{2,}/g, " ").trim();
  if (addition) {
    next = next ? `${next} ${addition}` : addition;
  }
  return next;
}

/**
 * Synchronize the `sort:...` modifier in a query expression while preserving
 * all unrelated filters, text, and other modifiers.
 */
export function withSortModifier(
  expression: string,
  catalog: PropertyCatalog,
  sort: { field: string; direction?: SortDirection } | null,
): string {
  const parsed = parseUnifiedQuery(expression, catalog);
  const ranges = parsed.modifiers.sorts.map((s) => s.range);
  const addition = sort
    ? `sort:${sort.field}${sort.direction ? `:${sort.direction}` : ""}`
    : undefined;
  return spliceRanges(expression, ranges, addition);
}

/**
 * Synchronize the `group:...` modifier in a query expression while preserving
 * all unrelated filters, text, and other modifiers.
 */
export function withGroupModifier(
  expression: string,
  catalog: PropertyCatalog,
  group: { field: string; bucket?: DateBucket } | null,
): string {
  const parsed = parseUnifiedQuery(expression, catalog);
  const ranges = parsed.modifiers.groups.map((g) => g.range);
  const addition = group
    ? `group:${group.field}${group.bucket ? `:${group.bucket}` : ""}`
    : undefined;
  return spliceRanges(expression, ranges, addition);
}

/**
 * Convert an unversioned v1 saved query expression to syntaxVersion 2:
 * - bare tags become `#tag`
 * - `&` / `|` become `&&` / `||`
 * - optional legacy `groupBy` property key is appended as `group:<key>` if not already present.
 */
export function convertLegacyExpression(
  expression: string,
  catalog: PropertyCatalog,
  groupByKey?: string,
): string {
  const parsed = parseUnifiedQuery(expression, catalog, { legacy: true });
  if (!parsed.tokens.length) {
    return groupByKey ? `group:${groupByKey}` : "";
  }
  let out = "";
  let cursor = 0;
  for (const token of parsed.tokens) {
    if (token.range.start > cursor) {
      out += expression.slice(cursor, token.range.start);
    }
    if (token.kind === "tag" && !token.raw.startsWith("#")) {
      out += `#${token.raw}`;
    } else if (token.kind === "boolean" && token.raw === "&") {
      out += "&&";
    } else if (token.kind === "boolean" && token.raw === "|") {
      out += "||";
    } else {
      out += token.raw;
    }
    cursor = token.range.end;
  }
  if (cursor < expression.length) out += expression.slice(cursor);
  let result = out.trim();
  if (groupByKey && !parsed.modifiers.groups.some((g) => g.field === groupByKey)) {
    result = result ? `${result} group:${groupByKey}` : `group:${groupByKey}`;
  }
  return result;
}

/** Returns all available autocomplete suggestions at a given cursor offset. */
export type QueryCompletion = {
  label: string;
  insertText: string;
  kind: "tag" | "property" | "operator" | "modifier";
  detail?: string;
  replaceRange: SourceRange;
};

export function queryCompletions(
  source: string,
  cursor: number,
  catalog: PropertyCatalog,
  tagNames: readonly string[],
): QueryCompletion[] {
  const before = source.slice(0, cursor);
  const match = /[^\s&|!()]+$/.exec(before);
  const prefix = match ? match[0] : "";
  const replaceRange: SourceRange = {
    start: cursor - prefix.length,
    end: cursor,
  };
  const lower = prefix.toLowerCase();
  const out: QueryCompletion[] = [];

  // 1. Tag completions (when typing `#...` or empty)
  if (lower.startsWith("#")) {
    const needle = lower.slice(1);
    for (const tag of tagNames) {
      if (!needle || tag.toLowerCase().includes(needle)) {
        const formatted = /\s/.test(tag) ? `#"${tag}"` : `#${tag}`;
        out.push({
          label: `#${tag}`,
          insertText: formatted,
          kind: "tag",
          detail: "Tag filter",
          replaceRange,
        });
      }
    }
    return out.slice(0, 12);
  }

  // 2. `has:<prefix>` property completions (includes all registered properties, even hidden/read-only)
  if (lower.startsWith("has:")) {
    const needle = lower.slice(4);
    const props = catalog.all().map((entry) => entry.property);
    const prefixMatches: QueryCompletion[] = [];
    const subMatches: QueryCompletion[] = [];
    for (const prop of props) {
      const keyLower = prop.key.toLowerCase();
      const nameLower = prop.name.toLowerCase();
      if (!needle || keyLower.startsWith(needle) || nameLower.startsWith(needle)) {
        prefixMatches.push({
          label: `has:${prop.key}`,
          insertText: `has:${prop.key}`,
          kind: "property",
          detail: prop.name,
          replaceRange,
        });
      } else if (keyLower.includes(needle) || nameLower.includes(needle)) {
        subMatches.push({
          label: `has:${prop.key}`,
          insertText: `has:${prop.key}`,
          kind: "property",
          detail: prop.name,
          replaceRange,
        });
      }
    }
    return [...prefixMatches, ...subMatches].slice(0, 12);
  }

  // 3. Modifier completions (`sort:`, `group:`, `limit:`) — include all registered properties
  if (lower.startsWith("sort:")) {
    const fieldNeedle = lower.slice(5);
    const fields = [
      ...builtinSortFields,
      ...catalog.all().map((p) => p.property.key),
    ];
    for (const field of fields) {
      if (!fieldNeedle || field.toLowerCase().includes(fieldNeedle)) {
        out.push({
          label: `sort:${field}`,
          insertText: `sort:${field}`,
          kind: "modifier",
          detail: `Sort by ${field}`,
          replaceRange,
        });
      }
    }
    return out.slice(0, 12);
  }

  if (lower.startsWith("group:")) {
    const fieldNeedle = lower.slice(6);
    const fields = [
      "tag",
      "kind",
      ...catalog
        .all()
        .map((p) => p.property.key)
        .filter((k) => k !== "tags"),
    ];
    for (const field of fields) {
      if (!fieldNeedle || field.toLowerCase().includes(fieldNeedle)) {
        out.push({
          label: `group:${field}`,
          insertText: `group:${field}`,
          kind: "modifier",
          detail: `Group by ${field}`,
          replaceRange,
        });
      }
    }
    return out.slice(0, 12);
  }

  // 4. `<property>:<valuePrefix>` completions (works for exact OR prefix property names like `read-:`)
  const colonIdx = prefix.indexOf(":");
  if (colonIdx > 0) {
    const propKey = prefix.slice(0, colonIdx);
    const valNeedle = prefix.slice(colonIdx + 1).toLowerCase();
    const exact = findProperty(catalog, propKey);
    const matchedProps = exact ? [exact] : findPropertiesByPrefix(catalog, propKey);
    if (matchedProps.length) {
      for (const prop of matchedProps) {
        const candidates: { val: string; detail?: string }[] = [];
        if (catalog.isTypeOf(prop.type, "datetime")) {
          for (const bucket of timeBuckets) candidates.push({ val: bucket, detail: prop.name });
        }
        if (catalog.isTypeOf(prop.type, "checkbox")) {
          candidates.push({ val: "true", detail: prop.name }, { val: "false", detail: prop.name });
        }
        for (const opt of optionsOf(prop.type)) {
          const formatted = /\s/.test(opt.name) ? JSON.stringify(opt.name) : opt.name;
          candidates.push({ val: formatted, detail: prop.name });
        }
        candidates.push({ val: "empty", detail: `No ${prop.name}` });
        for (const c of candidates) {
          if (!valNeedle || c.val.toLowerCase().includes(valNeedle)) {
            out.push({
              label: `${prop.key}:${c.val}`,
              insertText: `${prop.key}:${c.val}`,
              kind: "property",
              detail: c.detail,
              replaceRange,
            });
          }
        }
      }
      return out.slice(0, 12);
    }
  }

  if (!prefix) return [];

  // 5. Contributed operators
  for (const op of queryPoints.operators.items()) {
    for (const val of op.suggest?.() ?? []) {
      const full = `${op.prefix}:${val}`;
      if (full.toLowerCase().includes(lower)) {
        out.push({
          label: full,
          insertText: full,
          kind: "operator",
          detail: `Filter (${op.prefix})`,
          replaceRange,
        });
      }
    }
  }

  // 6. Property keys and modifiers matching prefix
  if ("has:".startsWith(lower)) {
    out.push({
      label: "has:",
      insertText: "has:",
      kind: "property",
      detail: "Filter notes that have a property",
      replaceRange,
    });
  }
  for (const mod of ["sort:modified", "sort:created", "sort:opened", "sort:title", "group:tag", "group:kind", "limit:10"]) {
    if (mod.includes(lower)) {
      out.push({
        label: mod,
        insertText: mod,
        kind: "modifier",
        detail: "Display modifier",
        replaceRange,
      });
    }
  }

  for (const { property } of catalog.all()) {
    if (property.id === "tags") continue;
    if (property.key.toLowerCase().includes(lower) || property.name.toLowerCase().includes(lower)) {
      out.push({
        label: `${property.key}:`,
        insertText: `${property.key}:`,
        kind: "property",
        detail: property.name,
        replaceRange,
      });
      out.push({
        label: `has:${property.key}`,
        insertText: `has:${property.key}`,
        kind: "property",
        detail: `Has ${property.name}`,
        replaceRange,
      });
    }
  }

  return out.slice(0, 12);
}
