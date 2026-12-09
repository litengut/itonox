import { describe, expect, it } from "vitest";
import {
  isCreatedTag,
  migrateCreatedTerms,
  normalizeTag,
  parseTagQuery,
} from "./tagQuery";

describe("created tags", () => {
  it("normalizes the older date tags to created:", () => {
    expect(normalizeTag("date:2026-12-09")).toBe("created:2026-12-09");
    expect(normalizeTag("/dates/2026-12-09")).toBe("created:2026-12-09");
    expect(normalizeTag("Created:2026-12-09")).toBe("created:2026-12-09");
    expect(normalizeTag("date:soon")).toBe("date:soon");
    expect(isCreatedTag("created:2026-12-09")).toBe(true);
    expect(isCreatedTag("modified:today")).toBe(false);
  });

  it("matches old date: queries against created: tags", () => {
    const { match } = parseTagQuery("#onenote & date:2026-12-09");
    expect(match!(new Set(["onenote", "created:2026-12-09"]))).toBe(true);
  });

  it("rewrites date terms in saved queries", () => {
    expect(migrateCreatedTerms("date:2026-12-09")).toBe("created:2026-12-09");
    expect(
      migrateCreatedTerms("#mathe & (date:2026-12-09 | /dates/2026-12-10)"),
    ).toBe("#mathe & (created:2026-12-09 | created:2026-12-10)");
    expect(migrateCreatedTerms("#date:2026-12-09")).toBe("#created:2026-12-09");
    expect(migrateCreatedTerms("update:2026-12-09 & mandate:x")).toBe(
      "update:2026-12-09 & mandate:x",
    );
  });
});
