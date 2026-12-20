import { describe, expect, it } from "vitest";
import { searchTerms } from "@itonox/query/fuzzySearch";
import {
  createPaletteMemory,
  matchClass,
  matchNamed,
  matchText,
  MID_WORD,
  paletteMatch,
  rankPaletteGroups,
  TYPO,
  WHOLE_NAME,
  WHOLE_WORD,
  WORD_START,
} from "@itonox/query/paletteRank";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

const terms = (query: string) => searchTerms(query);

describe("matchText", () => {
  it("classes whole names, words, word starts, mid-word and typos", () => {
    expect(matchText("New canvas", terms("new canvas"))?.quality).toBe(WHOLE_NAME);
    expect(matchText("Delete note", terms("note"))?.quality).toBe(WHOLE_WORD);
    expect(matchText("Add tag", terms("ta"))?.quality).toBe(WORD_START);
    expect(matchText("Add or remove tag on note", terms("ot"))?.quality).toBe(MID_WORD);
    expect(matchText("Settings", terms("setings"))).toBeNull();
    expect(matchText("Settings", terms("setings"), { typos: true })?.quality).toBe(TYPO);
  });

  it("needs every term and marks word-start matches strong", () => {
    expect(matchText("Delete note", terms("del xyz"))).toBeNull();
    expect(matchText("Delete note", terms("del no"))?.strong).toBe(true);
    expect(matchText("Delete note", terms("ele"))?.strong).toBe(false);
  });
});

describe("matchNamed", () => {
  it("matches hidden keywords below the name and caps their group quality", () => {
    const match = matchNamed("Delete note", ["trash"], terms("trash"));
    expect(match).not.toBeNull();
    expect(match!.quality).toBeLessThan(WORD_START);
    expect(match!.groupQuality).toBeLessThanOrEqual(0.65);
    expect(matchNamed("Delete note", ["trash"], terms("delete"))?.groupQuality).toBeUndefined();
  });
});

describe("rankPaletteGroups", () => {
  const score =
    (query: string) =>
    (title: string, { typos }: { typos: boolean }) => {
      const base = matchText(title, terms(query), { typos });
      return base && { ...base, score: base.quality };
    };

  it("orders groups by best match class, keeping the given order on ties", () => {
    const ranked = rankPaletteGroups(
      [
        { group: "commands", items: ["Add or remove tag on note"] },
        { group: "notes", items: ["Note on tags", "Other"] },
      ],
      score("note"),
    );
    expect(ranked.map(({ group }) => group)).toEqual(["commands", "notes"]);

    const midWord = rankPaletteGroups(
      [
        { group: "commands", items: ["Add or remove tag on note"] },
        { group: "notes", items: ["Ott"] },
      ],
      score("ot"),
    );
    // "Ott" starts with "ot"; the command only has it mid-word.
    expect(midWord.map(({ group }) => group)).toEqual(["notes", "commands"]);
  });

  it("only tries typos when nothing matches at a word start", () => {
    const withStrong = rankPaletteGroups(
      [{ group: "g", items: ["Settings", "Setup"] }],
      score("setu"),
    );
    expect(withStrong[0]!.ranked.map(({ item }) => item)).toEqual(["Setup"]);
    const typoOnly = rankPaletteGroups([{ group: "g", items: ["Settings"] }], score("setings"));
    expect(typoOnly[0]!.ranked.map(({ item }) => item)).toEqual(["Settings"]);
  });

  it("caps a group's rows", () => {
    const ranked = rankPaletteGroups(
      [{ group: "g", items: ["Note a", "Note b", "Note c"], limit: 2 }],
      score("note"),
    );
    expect(ranked[0]!.ranked).toHaveLength(2);
  });
});

describe("palette memory", () => {
  const now = Date.UTC(2026, 11, 20);

  it("lifts a picked item within its match class, not above a stronger class", () => {
    const memory = createPaletteMemory(memoryStorage());
    memory.record("de", "command:note.delete", now - 1000);
    const items = ["Delete empty notes", "Delete note", "Model"];
    const ranked = rankPaletteGroups([{ group: "g", items }], (title, { typos }) => {
      const base = matchText(title, terms("de"), { typos });
      const id = title === "Delete note" ? "command:note.delete" : title;
      return base && paletteMatch(base, id, "de", memory, { now });
    });
    expect(ranked[0]!.ranked.map(({ item }) => item)).toEqual([
      "Delete note",
      "Delete empty notes",
      // "de" is mid-word in "Model": a weaker class, picks or not.
      "Model",
    ]);
  });

  it("applies picks to queries that extend or shorten the picked one", () => {
    const memory = createPaletteMemory(memoryStorage());
    memory.record("del", "x", now);
    expect(memory.pick("del", "x", now)).toEqual({ at: now, exact: true });
    expect(memory.pick("de", "x", now)?.exact).toBe(false);
    expect(memory.pick("dele", "x", now)?.exact).toBe(false);
    expect(memory.pick("tag", "x", now)).toBeUndefined();
  });

  it("persists picks and use, and decays use over time", () => {
    const storage = memoryStorage();
    createPaletteMemory(storage).record("set", "command:settings", now);
    const memory = createPaletteMemory(storage);
    expect(memory.pick("set", "command:settings", now)?.exact).toBe(true);
    expect(memory.uses("command:settings", now)).toBeCloseTo(1);
    expect(memory.uses("command:settings", now + 14 * 24 * 60 * 60 * 1000)).toBeCloseTo(0.5);
  });

  it("counts runs close together once", () => {
    const memory = createPaletteMemory(memoryStorage());
    memory.record("", "x", now);
    memory.record("", "x", now + 1000);
    expect(memory.uses("x", now + 1000)).toBeCloseTo(1, 3);
  });
});

describe("matchClass", () => {
  it("puts word starts and whole words in one class", () => {
    expect(matchClass(WORD_START)).toBe(matchClass(WHOLE_WORD));
    expect(matchClass(WHOLE_NAME)).toBeGreaterThan(matchClass(WHOLE_WORD));
    expect(matchClass(TYPO)).toBeGreaterThan(matchClass(MID_WORD));
  });
});
