import { expect, test } from "vitest";
import { dataTagText, parseDataTagSettings, splitDataTag } from "../src/dataTags";

test("splits name:value tags only", () => {
  expect(splitDataTag("project:alpha")).toEqual({ key: "project", value: "alpha" });
  expect(splitDataTag("Status:Done:late")).toEqual({ key: "status", value: "Done:late" });
  expect(splitDataTag("plain")).toBeNull();
  expect(splitDataTag(":alpha")).toBeNull();
  expect(splitDataTag("project:")).toBeNull();
});

test("renders data tags by their name's display setting", () => {
  const settings = new Map([
    ["project", { key: "project", display: "value" as const }],
    ["status", { key: "status", display: "pair" as const }],
  ]);
  expect(dataTagText("project:alpha", settings)).toBe("alpha");
  expect(dataTagText("status:done", settings)).toBe("status: done");
  expect(dataTagText("owner:sam", settings)).toBe("owner:sam");
  expect(dataTagText("plain", settings)).toBe("plain");
});

test("parses saved settings, dropping invalid and duplicate entries", () => {
  expect(
    parseDataTagSettings([
      { key: "Project", display: "value", folder: true },
      { key: "project", display: "pair" },
      { key: "status", display: "bogus", folder: "yes" },
      { display: "value" },
      "junk",
    ]),
  ).toEqual([
    { key: "project", display: "value", folder: true },
    { key: "status" },
  ]);
  expect(parseDataTagSettings(null)).toEqual([]);
});
