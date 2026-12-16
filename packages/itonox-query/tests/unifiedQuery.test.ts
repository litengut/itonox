import { describe, expect, it } from "vitest";
import { assembleNote, type Note } from "@itonox/core/notes";
import type { SavedProperty } from "@itonox/core/properties";
import { createTestCatalog } from "@itonox/property-types/testing";
import {
  convertLegacyExpression,
  parseUnifiedQuery,
  queryCompletions,
  withGroupModifier,
  withSortModifier,
} from "../src/unifiedQuery";

const userProp = (
  id: string,
  key: string,
  name: string,
  type: SavedProperty["type"],
): SavedProperty => ({
  id,
  key,
  name,
  type,
  owner: "user",
  access: "editable",
});

function makeCatalog() {
  const { catalog } = createTestCatalog({
    saved: [
      userProp("priority", "priority", "Priority", { id: "number" }),
      userProp("status", "status", "Status", { id: "text" }),
      userProp("subject", "subject", "Subject", { id: "text" }),
      userProp("project", "project", "Project", { id: "text" }),
      userProp("deadline", "deadline", "Deadline", { id: "date" }),
      userProp("read-only", "read-only", "Read-only", { id: "checkbox" }),
      userProp("read-time", "read-time", "Read time", { id: "number" }),
    ],
  });
  return catalog;
}

function makeNote(id: string, title: string, props: Record<string, unknown> = {}): Note {
  const now = Date.now();
  return assembleNote(
    id,
    {
      kind: (props.kind as "canvas" | "markdown") ?? "markdown",
      title,
      created: (props.created as number) ?? now,
      modified: (props.modified as number) ?? now,
      ...props,
    } as Note["properties"],
    { markdown: "" },
  );
}

describe("parseUnifiedQuery", () => {
  const catalog = makeCatalog();

  it("parses the flagship query with exact tokens, filters, phrase, and modifiers", () => {
    const expr =
      "(#university || #research) && !#archived neural networks group:subject sort:modified";
    const parsed = parseUnifiedQuery(expr, catalog);
    expect(parsed.valid).toBe(true);
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.text).toBe("neural networks");
    expect(parsed.textTerms).toEqual(["neural", "networks"]);
    expect(parsed.modifiers.groups).toHaveLength(1);
    expect(parsed.modifiers.groups[0]!.field).toBe("subject");
    expect(parsed.modifiers.sorts).toHaveLength(1);
    expect(parsed.modifiers.sorts[0]!.field).toBe("modified");

    // Verify token classifications & source ranges
    const byKind = (kind: string) =>
      parsed.tokens
        .filter((t) => t.kind === kind)
        .map((t) => expr.slice(t.range.start, t.range.end));
    expect(byKind("tag")).toEqual(["#university", "#research", "#archived"]);
    expect(byKind("boolean")).toEqual(["(", "||", ")", "&&", "!"]);
    expect(byKind("text")).toEqual(["neural networks"]);
    expect(byKind("modifier")).toEqual(["group:subject", "sort:modified"]);

    const uniNote = makeNote("1", "Notes", { tags: ["university"] });
    const archivedUni = makeNote("2", "Old", { tags: ["university", "archived"] });
    const researchNote = makeNote("3", "Paper", { tags: ["research"] });
    const otherNote = makeNote("4", "Grocery", { tags: ["personal"] });

    expect(parsed.match(uniNote)).toBe(true);
    expect(parsed.match(archivedUni)).toBe(false);
    expect(parsed.match(researchNote)).toBe(true);
    expect(parsed.match(otherNote)).toBe(false);
  });

  it("supports infix comparisons, quoted values, and colon shorthand", () => {
    const parsed = parseUnifiedQuery('priority >= 3 && status != "on hold"', catalog);
    expect(parsed.valid).toBe(true);
    expect(parsed.text).toBe("");
    expect(parsed.match(makeNote("1", "A", { priority: 4, status: "active" }))).toBe(true);
    expect(parsed.match(makeNote("2", "B", { priority: 4, status: "on hold" }))).toBe(false);
    expect(parsed.match(makeNote("3", "C", { priority: 2, status: "active" }))).toBe(false);

    const shorthand = parseUnifiedQuery("modified:today has:deadline", catalog);
    expect(shorthand.valid).toBe(true);
    expect(shorthand.match(makeNote("1", "A", { deadline: "2026-12-20" }))).toBe(true);
    expect(shorthand.match(makeNote("2", "B"))).toBe(false);
  });

  it("treats bare words as text unless prefixed with #, and keeps sentences as text", () => {
    const textOnly = parseUnifiedQuery("work", catalog);
    expect(textOnly.valid).toBe(true);
    expect(textOnly.hasStructuredFilter).toBe(false);
    expect(textOnly.text).toBe("work");

    const tagFilter = parseUnifiedQuery("#work", catalog);
    expect(tagFilter.valid).toBe(true);
    expect(tagFilter.hasStructuredFilter).toBe(true);
    expect(tagFilter.text).toBe("");
    expect(tagFilter.match(makeNote("1", "A", { tags: ["work"] }))).toBe(true);
    expect(tagFilter.match(makeNote("2", "work"))).toBe(false);

    const sentence = parseUnifiedQuery("show notes from yesterday", catalog);
    expect(sentence.valid).toBe(true);
    expect(sentence.hasStructuredFilter).toBe(false);
    expect(sentence.text).toBe("show notes from yesterday");

    // Legacy mode treats bare words as tags
    const legacy = parseUnifiedQuery("work", catalog, { legacy: true });
    expect(legacy.valid).toBe(true);
    expect(legacy.hasStructuredFilter).toBe(true);
    expect(legacy.text).toBe("");
    expect(legacy.match(makeNote("1", "A", { tags: ["work"] }))).toBe(true);
  });

  it("reserves leading > for Cmd+K command mode without breaking priority > 3", () => {
    const cmd = parseUnifiedQuery("> export", catalog, { allowCommandPrefix: true });
    expect(cmd.commandMode).toBe(true);
    expect(cmd.commandQuery).toBe("export");

    const cmp = parseUnifiedQuery("priority > 3", catalog, { allowCommandPrefix: true });
    expect(cmp.commandMode).toBe(false);
    expect(cmp.valid).toBe(true);
    expect(cmp.match(makeNote("1", "A", { priority: 5 }))).toBe(true);
    expect(cmp.match(makeNote("2", "B", { priority: 2 }))).toBe(false);
  });

  it("flags ambiguous OR with free text and incomplete/unknown expressions", () => {
    const ambiguous = parseUnifiedQuery("#work || neural networks", catalog);
    expect(ambiguous.valid).toBe(false);
    expect(ambiguous.diagnostics[0]!.message).toContain("Boolean");

    const incomplete = parseUnifiedQuery("priority >=", catalog);
    expect(incomplete.valid).toBe(false);
    expect(incomplete.diagnostics[0]!.message).toContain("Expected a value");

    const typoSort = parseUnifiedQuery("sort:modifed", catalog);
    expect(typoSort.valid).toBe(false);
    expect(typoSort.diagnostics[0]!.suggestion?.replacement).toBe("sort:modified");
  });

  it("parses repeated sorts, nested groups, and limit", () => {
    const parsed = parseUnifiedQuery(
      "kind:canvas circuit diagrams group:project group:status sort:priority:desc sort:modified:desc limit:10",
      catalog,
    );
    expect(parsed.valid).toBe(true);
    expect(parsed.text).toBe("circuit diagrams");
    expect(parsed.modifiers.groups.map((g) => g.field)).toEqual(["project", "status"]);
    expect(parsed.modifiers.sorts.map((s) => `${s.field}:${s.direction}`)).toEqual([
      "priority:desc",
      "modified:desc",
    ]);
    expect(parsed.modifiers.limit?.value).toBe(10);
  });

  it("synchronizes sort/group modifiers and converts legacy expressions", () => {
    const base = "#university neural networks";
    const withGroup = withGroupModifier(base, catalog, { field: "subject" });
    expect(withGroup).toBe("#university neural networks group:subject");
    const withSort = withSortModifier(withGroup, catalog, { field: "modified" });
    expect(withSort).toBe("#university neural networks group:subject sort:modified");
    const clearedGroup = withGroupModifier(withSort, catalog, null);
    expect(clearedGroup).toBe("#university neural networks sort:modified");

    expect(convertLegacyExpression("(work | school) & !archived", catalog, "subject")).toBe(
      "(#work || #school) && !#archived group:subject",
    );
  });

  it("supports prefix matching and completions across all property forms", () => {
    const readOnlyNote = makeNote("1", "Locked", { "read-only": true, priority: 5 });
    const readTimeNote = makeNote("2", "Article", { "read-time": 5, priority: 2 });
    const editableNote = makeNote("3", "Draft", { "read-only": false, priority: 4 });
    const plainNote = makeNote("4", "Plain");

    // 1. has:<prefix>
    const hasPrefix = parseUnifiedQuery("has:read-", catalog);
    expect(hasPrefix.valid).toBe(true);
    expect(hasPrefix.match(readOnlyNote)).toBe(true);
    expect(hasPrefix.match(readTimeNote)).toBe(true);
    expect(hasPrefix.match(editableNote)).toBe(false);
    expect(hasPrefix.match(plainNote)).toBe(false);

    // 2. <prefix>:<value> (colon shorthand)
    const colonPrefix = parseUnifiedQuery("read-:true", catalog);
    expect(colonPrefix.valid).toBe(true);
    expect(colonPrefix.match(readOnlyNote)).toBe(true);
    expect(colonPrefix.match(editableNote)).toBe(false);

    // 3. <prefix> >= <value> (infix comparison)
    const infixPrefix = parseUnifiedQuery("prio >= 4", catalog);
    expect(infixPrefix.valid).toBe(true);
    expect(infixPrefix.match(readOnlyNote)).toBe(true);
    expect(infixPrefix.match(editableNote)).toBe(true);
    expect(infixPrefix.match(readTimeNote)).toBe(false);

    // 4. Completions for has:, <prefix>:, bare prefix, sort:, group:
    expect(queryCompletions("has:read-", 9, catalog, []).map((c) => c.label)).toEqual([
      "has:read-only",
      "has:read-time",
    ]);
    expect(queryCompletions("read-:", 6, catalog, []).map((c) => c.label)).toContain(
      "read-only:true",
    );
    expect(queryCompletions("read-", 5, catalog, []).map((c) => c.label)).toEqual([
      "read-only:",
      "has:read-only",
      "read-time:",
      "has:read-time",
    ]);
    expect(queryCompletions("sort:read-", 10, catalog, []).map((c) => c.label)).toEqual([
      "sort:read-only",
      "sort:read-time",
    ]);
    expect(queryCompletions("group:read-", 11, catalog, []).map((c) => c.label)).toEqual([
      "group:read-only",
      "group:read-time",
    ]);

    // 5. Open-ended colon prefixes (`has:`, `read-:`) match live with no error diagnostic
    const hasEmpty = parseUnifiedQuery("has:", catalog);
    expect(hasEmpty.valid).toBe(true);
    expect(hasEmpty.diagnostics).toEqual([]);
    expect(hasEmpty.match(readOnlyNote)).toBe(true);

    const colonPrefixEmpty = parseUnifiedQuery("read-:", catalog);
    expect(colonPrefixEmpty.valid).toBe(true);
    expect(colonPrefixEmpty.diagnostics).toEqual([]);
    expect(colonPrefixEmpty.match(readOnlyNote)).toBe(true);
    expect(colonPrefixEmpty.match(readTimeNote)).toBe(true);
    expect(colonPrefixEmpty.match(plainNote)).toBe(false);

    // Incomplete infix comparison still reports an error
    const infixEmpty = parseUnifiedQuery("priority >=", catalog);
    expect(infixEmpty.valid).toBe(false);
  });

  it("handles apostrophes in search words, mid-phrase modifiers, legacy exact tags, and escaped completions", () => {
    // Apostrophes inside words do not trigger unclosed-quote errors
    const apostrophe = parseUnifiedQuery("don't forget John's notes", catalog);
    expect(apostrophe.valid).toBe(true);
    expect(apostrophe.text).toBe("don't forget John's notes");

    // Modifier between free-text words produces non-overlapping token ranges
    const midMod = parseUnifiedQuery("neural sort:modified networks", catalog);
    expect(midMod.valid).toBe(true);
    expect(midMod.text).toBe("neural networks");
    expect(
      midMod.tokens.map((t) => [t.kind, midMod.raw.slice(t.range.start, t.range.end)]),
    ).toEqual([
      ["text", "neural"],
      ["modifier", "sort:modified"],
      ["text", "networks"],
    ]);

    // Legacy queries match full normalized tags only (not nested sub-tag segments)
    const nested = makeNote("n1", "Nested", { tags: ["personal/work"] });
    const exact = makeNote("n2", "Exact", { tags: ["work"] });
    const legacyWork = parseUnifiedQuery("work", catalog, { legacy: true });
    expect(legacyWork.match(exact)).toBe(true);
    expect(legacyWork.match(nested)).toBe(false);

    // Autocomplete escapes special query syntax characters like `&`
    const tagCompletions = queryCompletions("#R", 2, catalog, ["R&D", "research"]);
    expect(tagCompletions.find((c) => c.label === "#R&D")?.insertText).toBe('#"R&D"');

    // Open-ended `#` and partial `#wo` match tagged notes live alongside tag completions
    const taggedNote = makeNote("t1", "Work", { tags: ["work"] });
    const workoutNote = makeNote("t2", "Gym", { tags: ["workout"] });
    const untaggedNote = makeNote("t3", "Plain", { tags: [] });

    const bareHash = parseUnifiedQuery("#", catalog);
    expect(bareHash.valid).toBe(true);
    expect(bareHash.match(taggedNote)).toBe(true);
    expect(bareHash.match(untaggedNote)).toBe(false);

    const tagPrefix = parseUnifiedQuery("#wo", catalog);
    expect(tagPrefix.valid).toBe(true);
    expect(tagPrefix.match(taggedNote)).toBe(true);
    expect(tagPrefix.match(workoutNote)).toBe(true);
    expect(tagPrefix.match(untaggedNote)).toBe(false);
    expect(queryCompletions("#wo", 3, catalog, ["work", "workout", "home"]).map((c) => c.label)).toEqual([
      "#work",
      "#workout",
    ]);
    expect(queryCompletions("wo", 2, catalog, ["work", "home"]).map((c) => c.label)).toContain("#work");

    // Partial property values (`read-only:t`, `modified:tod`) match live
    const roNote = makeNote("r1", "Locked", { "read-only": true });
    const rwNote = makeNote("r2", "Open", { "read-only": false });
    expect(parseUnifiedQuery("read-only:t", catalog).match(roNote)).toBe(true);
    expect(parseUnifiedQuery("read-only:t", catalog).match(rwNote)).toBe(false);
    expect(parseUnifiedQuery("modified:tod", catalog).match(roNote)).toBe(true);
  });
});
