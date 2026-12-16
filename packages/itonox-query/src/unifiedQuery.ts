import type { Note } from "@itonox/core/notes";
import { optionsOf, type Property, type PropertyCatalog } from "@itonox/core/properties";
import { searchTerms } from "./fuzzySearch";
import { queryPoints, type QueryOperator } from "./points";
import {
  findProperty,
  matchingProperties,
  matchPropertyTerm,
  parsePropertyTerms,
  type PropertyOperator,
  type PropertyTerm,
} from "./query";
import { normalizeTag, parseOperator, type QueryAtom } from "./atoms";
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
    // Apostrophes inside ordinary words (e.g. `don't`, `John's`) stay part of the word;
    // single quotes only open a quoted literal at the start of a token or right after `:` / `#`.
    while (i < n) {
      const c = source[i]!;
      const canStartSingleQuote =
        c === "'" &&
        (i === start || source[i - 1] === ":" || source[i - 1] === "#");
      if (c === '"' || canStartSingleQuote) {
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

function propertyFilterNode(
  terms: PropertyTerm[],
  all: boolean,
  range: SourceRange,
): FilterNode {
  if (terms.length === 1) return { kind: "property", term: terms[0]!, range };
  return {
    kind: all ? "and" : "or",
    children: terms.map((term) => ({ kind: "property", term, range })),
    range,
  };
}

function emitColonPropertyTokens(
  raw: string,
  start: number,
  terms: readonly PropertyTerm[],
  isPrefix: boolean,
  out: ClassifiedToken[],
) {
  const first = terms[0]!;
  const names = terms.map((t) => t.property.name).join(", ");
  const colon = raw.indexOf(":");
  const isHas = first.kind === "has" && raw.toLowerCase().startsWith("has:");
  if (colon <= 0) {
    out.push({
      kind: "property-name",
      raw,
      range: { start, end: start + raw.length },
      label: isPrefix ? `Properties: ${raw}` : `Property: ${first.property.name}`,
      detail: names,
      property: isPrefix ? undefined : first.property,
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
    label: isHas
      ? "Property check"
      : isPrefix
        ? `Properties: ${left}*`
        : `Property: ${first.property.name}`,
    detail: `Filter by ${names}`,
    property: isPrefix ? undefined : first.property,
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
      kind: isHas ? "property-name" : "property-value",
      raw: right,
      range: { start: start + colon + 1, end: start + raw.length },
      label: isHas ? (isPrefix ? `Prefix: ${right}*` : `Property: ${first.property.name}`) : "Value",
      detail: isHas ? `Matching properties: ${names}` : `${names}: ${right}`,
      property: isPrefix ? undefined : first.property,
      valid: true,
    });
  }
}

type StructuredMatch =
  | { kind: "tag"; next: number }
  | { kind: "infix"; next: number; propName: string; isLength: boolean; exact?: Property; props: Property[] }
  | { kind: "operator"; next: number; opMatch: NonNullable<ReturnType<typeof parseOperator>> }
  | { kind: "colonProp"; next: number; parsed: NonNullable<ReturnType<typeof parsePropertyTerms>> }
  | { kind: "legacyTag"; next: number };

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

  const wordClassification = new Map<number, StructuredMatch | null>();

  /** Classify a word token once and cache the result for both lookahead and consumption. */
  function classifyWord(idx: number): StructuredMatch | null {
    if (wordClassification.has(idx)) return wordClassification.get(idx)!;
    const tok = stream[idx];
    let result: StructuredMatch | null = null;
    if (tok?.kind === "word") {
      if (tok.raw.startsWith("#")) {
        result = { kind: "tag", next: idx + 1 };
      } else {
        const nextTok = stream[idx + 1];
        if (nextTok?.kind === "cmp") {
          const lenMatch = /^(.+?)(\.length)$/i.exec(tok.raw);
          const propName = lenMatch ? lenMatch[1]! : tok.raw;
          const exact = findProperty(catalog, propName);
          const props = exact ? [exact] : matchingProperties(catalog, propName);
          if (props.length) {
            result = { kind: "infix", next: idx + 3, propName, isLength: !!lenMatch, exact, props };
          }
        }
        if (!result && tok.raw.includes(":")) {
          const normalized = unquoteComposite(tok.raw).replace(/^date:/i, "created:");
          const opMatch = parseOperator(normalized);
          if (opMatch) {
            result = { kind: "operator", next: idx + 1, opMatch };
          } else {
            const parsed = parsePropertyTerms(normalized, catalog);
            if (parsed) result = { kind: "colonProp", next: idx + 1, parsed };
          }
        }
        if (!result && legacy) {
          result = { kind: "legacyTag", next: idx + 1 };
        }
      }
    }
    wordClassification.set(idx, result);
    return result;
  }

  function tryConsumeStructured(idx: number): { next: number; node: FilterNode } | null {
    const match = classifyWord(idx);
    const tok = stream[idx];
    if (!match || !tok) return null;
    const range: SourceRange = { start: tok.start, end: tok.end };

    if (match.kind === "tag") {
      const inner = unquoteString(tok.raw.slice(1));
      if (!inner) {
        // Open-ended `#` matches all tagged notes (live preview alongside `#tag` completions).
        classified.push({
          kind: "tag",
          raw: tok.raw,
          range,
          label: "Tag filter",
          detail: "Notes with any matching tag",
          tagName: "",
          valid: true,
        });
        return { next: idx + 1, node: { kind: "tag", tag: "", range } };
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
      atoms.push({ tag });
      return { next: idx + 1, node: { kind: "tag", tag, range } };
    }

    if (match.kind === "infix") {
      const { propName, isLength, exact, props } = match;
      const nextTok = stream[idx + 1]!;
      const valTok = stream[idx + 2];
      const displayName = props.map((p) => p.name).join(", ");
      const op = normalizeCompareOp(nextTok.raw);
      classified.push({
        kind: "property-name",
        raw: tok.raw,
        range,
        label: exact ? `Property: ${exact.name}` : `Properties: ${propName}*`,
        detail: `Compare ${displayName}`,
        property: exact,
        valid: true,
      });
      if (!valTok || valTok.kind !== "word") {
        const errRange: SourceRange = { start: tok.start, end: nextTok.end };
        diagnostics.push({
          severity: "error",
          message: `Expected a value after "${nextTok.raw}" for ${displayName}.`,
          range: errRange,
        });
        classified.push({
          kind: "error",
          raw: nextTok.raw,
          range: { start: nextTok.start, end: nextTok.end },
          label: "Missing value",
          detail: `Enter a value after ${nextTok.raw}`,
          valid: false,
        });
        const terms: PropertyTerm[] = props.map((property) => ({ kind: "has", property }));
        return { next: idx + 2, node: propertyFilterNode(terms, false, errRange) };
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
      let terms: PropertyTerm[];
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
          terms = props.map((property) => ({ kind: "length", property, op, value: 0 }));
        } else {
          classified.push({
            kind: "property-value",
            raw: valTok.raw,
            range: { start: valTok.start, end: valTok.end },
            label: "Value",
            detail: `${displayName} count ${nextTok.raw} ${num}`,
            property: exact,
            valid: true,
          });
          terms = props.map((property) => ({ kind: "length", property, op, value: num }));
        }
      } else {
        classified.push({
          kind: "property-value",
          raw: valTok.raw,
          range: { start: valTok.start, end: valTok.end },
          label: "Value",
          detail: `${displayName} ${nextTok.raw} ${value}`,
          property: exact,
          valid: true,
        });
        terms = props.map((property) => ({ kind: "compare", property, op, value }));
      }
      for (const term of terms) atoms.push({ property: term });
      return { next: idx + 3, node: propertyFilterNode(terms, op === "!=", fullRange) };
    }

    if (match.kind === "operator") {
      const { opMatch } = match;
      classified.push({
        kind: "operator",
        raw: tok.raw,
        range,
        label: `Filter: ${opMatch.operator.prefix}`,
        detail: `Match ${opMatch.operator.prefix}:${opMatch.argument}`,
        valid: true,
      });
      atoms.push({ operator: opMatch });
      return {
        next: idx + 1,
        node: {
          kind: "operator",
          operator: opMatch.operator,
          argument: opMatch.argument,
          range,
        },
      };
    }

    if (match.kind === "colonProp") {
      const { parsed: parsedProps } = match;
      emitColonPropertyTokens(
        tok.raw,
        tok.start,
        parsedProps.terms,
        parsedProps.isPrefix,
        classified,
      );
      const first = parsedProps.terms[0]!;
      if (
        !parsedProps.isPrefix &&
        first.kind === "compare" &&
        first.property.id === "tags" &&
        first.op === "="
      ) {
        const tag = normalizeTag(first.value);
        atoms.push({ tag });
        return { next: idx + 1, node: { kind: "tag", tag, range } };
      }
      for (const term of parsedProps.terms) atoms.push({ property: term });
      return {
        next: idx + 1,
        node: propertyFilterNode(parsedProps.terms, parsedProps.all, range),
      };
    }

    // Legacy mode: bare words are tags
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
    atoms.push({ tag });
    return { next: idx + 1, node: { kind: "tag", tag, range } };
  }

  let pos = 0;

  function peek(offset = 0): RawToken | undefined {
    return stream[pos + offset];
  }

  function isStructuredAt(idx: number): boolean {
    const tok = stream[idx];
    if (!tok) return false;
    if (tok.kind === "lparen" || tok.kind === "not") return true;
    return classifyWord(idx) !== null;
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
      return structured.node;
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

    // Free-text word(s): group contiguous free-text words into a single highlight span,
    // stopping if a stripped modifier (non-whitespace) sits between them in `raw`.
    const start = tok.start;
    let end = tok.end;
    const words: string[] = [unquoteString(tok.raw)];
    pos++;
    while (pos < stream.length) {
      const next = peek()!;
      if (next.kind !== "word" || isStructuredAt(pos)) break;
      if (!/^\s*$/.test(raw.slice(end, next.start))) break;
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
  const valid = diagnostics.every((d) => d.severity !== "error");

  const hasDerivedFilter = atoms.some(
    (atom) =>
      !!atom.operator ||
      (!!atom.property && !!catalog.get(atom.property.property.id)?.read),
  );

  const knownTagNames = new Set(
    (() => {
      const tagsProp = catalog.get("tags")?.property;
      if (!tagsProp) return [] as string[];
      return optionsOf(tagsProp.type).flatMap((opt) => [
        normalizeTag(opt.name),
        tagSearchName(opt.name),
      ]);
    })(),
  );

  function evalFilter(
    node: FilterNode,
    note: Note,
    tags: ReadonlySet<string>,
    now: number,
  ): boolean {
    switch (node.kind) {
      case "tag": {
        if (legacy) {
          return tags.has(node.tag);
        }
        const own = readTags(note);
        // Open-ended `#` matches any tagged note.
        if (!node.tag) return own.length > 0;
        if (
          tags.has(node.tag) ||
          own.some(
            (t) => normalizeTag(t) === node.tag || tagSearchName(t) === node.tag,
          )
        ) {
          return true;
        }
        // Prefix matching while typing `#wo` (only when `wo` is not already an exact known tag).
        if (!knownTagNames.has(node.tag)) {
          return own.some(
            (t) =>
              normalizeTag(t).startsWith(node.tag) ||
              tagSearchName(t).startsWith(node.tag),
          );
        }
        return false;
      }
      case "property":
        return matchPropertyTerm(node.term, note, catalog, now);
      case "operator": {
        if (node.operator.match(note, node.argument)) return true;
        if (!legacy && node.operator.suggest) {
          const arg = node.argument.trim().toLowerCase();
          const suggestions = node.operator.suggest();
          const hasExact = arg !== "" && suggestions.some((s) => s.toLowerCase() === arg);
          if (!hasExact) {
            const matchingArgs = suggestions.filter(
              (s) => !arg || s.toLowerCase().startsWith(arg),
            );
            return matchingArgs.some((s) => node.operator.match(note, s));
          }
        }
        return false;
      }
      case "not":
        return !evalFilter(node.child, note, tags, now);
      case "and":
        return node.children.every((child) => evalFilter(child, note, tags, now));
      case "or":
        return node.children.some((child) => evalFilter(child, note, tags, now));
    }
  }

  const match = (note: Note, tags?: ReadonlySet<string>, now = Date.now()) => {
    if (!valid) return false;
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

/** Quote a tag or property value whenever it contains whitespace or query syntax characters. */
function escapeQueryValue(value: string): string {
  return /[\s&|!()"'=<>:]/.test(value) ? JSON.stringify(value) : value;
}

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

  // 1. Tag completions (when typing `#...`)
  if (lower.startsWith("#")) {
    const needle = lower.slice(1);
    const starts: QueryCompletion[] = [];
    const contains: QueryCompletion[] = [];
    for (const tag of tagNames) {
      const tLower = tag.toLowerCase();
      const segLower = tagSearchName(tag);
      const item: QueryCompletion = {
        label: `#${tag}`,
        insertText: `#${escapeQueryValue(tag)}`,
        kind: "tag",
        detail: "Tag filter",
        replaceRange,
      };
      if (!needle || tLower.startsWith(needle) || segLower.startsWith(needle)) {
        starts.push(item);
      } else if (tLower.includes(needle)) {
        contains.push(item);
      }
    }
    return [...starts, ...contains].slice(0, 12);
  }

  // 2. `has:<prefix>` property completions — uses the exact same `matchingProperties` helper
  if (lower.startsWith("has:")) {
    const needle = lower.slice(4);
    return matchingProperties(catalog, needle, { includeSubstring: true })
      .slice(0, 12)
      .map((prop) => ({
        label: `has:${prop.key}`,
        insertText: `has:${prop.key}`,
        kind: "property" as const,
        detail: prop.name,
        replaceRange,
      }));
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
    const matchedProps = exact ? [exact] : matchingProperties(catalog, propKey);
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
          const isLiteralEmpty = opt.name.toLowerCase() === "empty";
          const formatted = isLiteralEmpty
            ? `=${escapeQueryValue(opt.name)}`
            : escapeQueryValue(opt.name);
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

  // 5. Bare-word tag suggestions (e.g. typing `wo` offers `#work`)
  for (const tag of tagNames) {
    const tLower = tag.toLowerCase();
    const segLower = tagSearchName(tag);
    if (tLower.startsWith(lower) || segLower.startsWith(lower)) {
      out.push({
        label: `#${tag}`,
        insertText: `#${escapeQueryValue(tag)}`,
        kind: "tag",
        detail: "Tag filter",
        replaceRange,
      });
    }
  }

  // 6. Contributed operators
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
