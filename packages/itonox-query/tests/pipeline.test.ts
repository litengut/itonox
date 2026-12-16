import { describe, expect, it } from "vitest";
import { assembleNote, type Note } from "@itonox/core/notes";
import type { SavedProperty } from "@itonox/core/properties";
import { createTestCatalog } from "@itonox/property-types/testing";
import { runQueryPipeline } from "../src/pipeline";
import { isLegacySavedQuery, upgradeSavedQuery, type SavedQuery } from "../src/savedQueries";
import type { SemanticHit } from "../src/semantic";
import { parseUnifiedQuery } from "../src/unifiedQuery";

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
    ],
  });
  return catalog;
}

function makeNote(
  id: string,
  title: string,
  props: Record<string, unknown> = {},
  markdown = "",
): Note {
  return assembleNote(
    id,
    {
      kind: (props.kind as "canvas" | "markdown") ?? "markdown",
      title,
      created: (props.created as number) ?? 1_700_000_000_000,
      modified: (props.modified as number) ?? 1_700_000_000_000,
      ...props,
    } as Note["properties"],
    { markdown },
  );
}

describe("runQueryPipeline", () => {
  const catalog = makeCatalog();

  it("filters before semantic merging so a relevant tagged note survives outside matches", () => {
    const tagged = makeNote(
      "n-tagged",
      "Deep Learning Notes",
      { tags: ["university"], subject: "AI", modified: 200 },
      "backpropagation and transformers",
    );
    const untaggedStrong = makeNote(
      "n-other",
      "Neural Networks Textbook",
      { tags: ["other"], subject: "AI", modified: 300 },
      "neural networks everywhere",
    );
    const archived = makeNote(
      "n-archived",
      "Old Neural Networks",
      { tags: ["university", "archived"], subject: "AI", modified: 400 },
      "neural networks",
    );

    const parsed = parseUnifiedQuery(
      "(#university || #research) && !#archived neural networks group:subject sort:modified",
      catalog,
    );
    expect(parsed.valid).toBe(true);

    // Even if semantic hits include a stronger untagged note, only eligible notes survive
    const semanticHits: SemanticHit[] = [
      { noteId: "n-other", score: 0.95, kind: "text" },
      { noteId: "n-tagged", score: 0.78, kind: "text" },
    ];

    const res = runQueryPipeline({
      notes: [tagged, untaggedStrong, archived],
      parsed,
      catalog,
      semanticHits,
    });

    expect(res.eligible.map((n) => n.id)).toEqual(["n-tagged"]);
    expect(res.results.map((r) => r.note.id)).toEqual(["n-tagged"]);
    expect(res.groups).toHaveLength(1);
    expect(res.groups[0]!.label).toBe("AI");
    expect(res.groups[0]!.count).toBe(1);
  });

  it("sorts relevant text matches by explicit sort without including unrelated notes", () => {
    const matchOlder = makeNote("a", "Neural Networks Intro", { modified: 100 });
    const matchNewer = makeNote("b", "Neural Networks Advanced", { modified: 200 });
    const unrelatedNewest = makeNote("c", "Grocery List", { modified: 999 });

    const parsed = parseUnifiedQuery("neural networks sort:modified", catalog);
    const res = runQueryPipeline({
      notes: [matchOlder, matchNewer, unrelatedNewest],
      parsed,
      catalog,
    });

    expect(res.results.map((r) => r.note.id)).toEqual(["b", "a"]);
  });

  it("supports repeated sort keys with missing values last and limit before grouping", () => {
    const n1 = makeNote("1", "Alpha", { priority: 3, modified: 100, project: "P1", status: "open" });
    const n2 = makeNote("2", "Beta", { priority: 3, modified: 300, project: "P1", status: "done" });
    const n3 = makeNote("3", "Gamma", { priority: 5, modified: 50, project: "P2", status: "open" });
    const n4 = makeNote("4", "Delta", { modified: 900, project: "P2", status: "open" }); // missing priority

    const parsed = parseUnifiedQuery(
      "sort:priority:desc sort:modified:desc limit:3 group:project group:status",
      catalog,
    );
    const res = runQueryPipeline({ notes: [n1, n2, n3, n4], parsed, catalog });

    // Global order: n3 (p5), n2 (p3, m300), n1 (p3, m100); n4 (missing priority) cut off by limit:3
    expect(res.results.map((r) => r.note.id)).toEqual(["3", "2", "1"]);
    expect(res.totalUnique).toBe(3);
    expect(res.groups.map((g) => `${g.label}(${g.count})`)).toEqual(["P1(2)", "P2(1)"]);
    // Nested status groups under P1
    expect(res.groups[0]!.groups.map((g) => g.label)).toEqual(["done", "open"]);
  });

  it("counts multi-tag notes once in totalUnique while listing them in each tag group", () => {
    const multi = makeNote("m", "Shared", { tags: ["work", "research"], modified: 200 });
    const untagged = makeNote("u", "Plain", { tags: [], modified: 100 });

    const parsed = parseUnifiedQuery("group:tag", catalog);
    const res = runQueryPipeline({ notes: [multi, untagged], parsed, catalog });

    expect(res.totalUnique).toBe(2);
    expect(res.groups.map((g) => g.label)).toEqual(["#research", "#work", "No tags"]);
    expect(res.groups[2]!.empty).toBe(true);
  });

  it("defaults empty query to recently opened and respects sort:opened limit:2", () => {
    const a = makeNote("a", "A", { modified: 100 });
    const b = makeNote("b", "B", { modified: 200 });
    const c = makeNote("c", "C", { modified: 300 });

    const opened = { a: 5000, b: 4000 };
    const parsedEmpty = parseUnifiedQuery("", catalog);
    const resEmpty = runQueryPipeline({ notes: [a, b, c], parsed: parsedEmpty, catalog, opened });
    expect(resEmpty.results.map((r) => r.note.id)).toEqual(["a", "b", "c"]);

    const parsedOpened = parseUnifiedQuery("sort:opened limit:2", catalog);
    const resOpened = runQueryPipeline({ notes: [a, b, c], parsed: parsedOpened, catalog, opened });
    expect(resOpened.results.map((r) => r.note.id)).toEqual(["a", "b"]);
  });

  it("upgrades legacy saved queries without duplicating group modifiers", () => {
    const legacy: SavedQuery = {
      id: "q-1",
      name: "Work",
      expression: "work & !archived",
      layout: { as: "groups", by: "subject" },
    };
    expect(isLegacySavedQuery(legacy)).toBe(true);
    const upgraded = upgradeSavedQuery(legacy, catalog);
    expect(isLegacySavedQuery(upgraded)).toBe(false);
    expect(upgraded.syntaxVersion).toBe(2);
    expect(upgraded.expression).toBe("#work && !#archived group:subject");
    expect(upgraded.layout).toEqual({ as: "list" });
  });

  it("deduplicates repeated group:tag directives so grouping stays bounded", () => {
    const tagged = makeNote("1", "Many tags", {
      tags: ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"],
    });
    const parsed = parseUnifiedQuery(
      "group:tag group:tag group:tag group:tag group:tag group:tag",
      catalog,
    );
    const res = runQueryPipeline({ notes: [tagged], parsed, catalog });
    expect(res.groups).toHaveLength(10);
    expect(res.groups[0]!.groups).toHaveLength(0);
  });

  it("never drops groups on a single-level group with >200 unique values and preserves nested metadata", () => {
    const many = Array.from({ length: 205 }, (_, i) =>
      makeNote(`n-${i}`, `Title ${i}`, { subject: `Subj ${i}` }),
    );
    const parsedMany = parseUnifiedQuery("group:subject", catalog);
    const resMany = runQueryPipeline({ notes: many, parsed: parsedMany, catalog });
    expect(resMany.groups).toHaveLength(205);
    expect(resMany.totalUnique).toBe(205);

    const nestedNote = makeNote("p1", "Doc", { path: "Work/Alpha", tags: ["urgent"] });
    const parsedNested = parseUnifiedQuery("group:path group:tag", catalog);
    const resNested = runQueryPipeline({ notes: [nestedNote], parsed: parsedNested, catalog });
    const pathGroup = resNested.groups[0]!;
    const tagChild = pathGroup.groups[0]!;
    expect(pathGroup.pathSegments).toEqual(["Work", "Alpha"]);
    expect(tagChild.pathSegments).toBeUndefined();
    expect(tagChild.tagName).toBe("urgent");
    expect(tagChild.inheritedTags).toEqual(["urgent"]);
    expect(tagChild.inheritedProperties).toEqual({ path: "Work/Alpha" });
  });
});
