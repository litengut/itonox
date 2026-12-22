import { expect, test } from "vitest";
import { findSolidFences } from "@nox/interactive/blocks/fence";
import { mayHaveSolid } from "./solidScan";

test("text without a solid block never passes", () => {
  expect(mayHaveSolid("")).toBe(false);
  expect(mayHaveSolid("A solid argument.\n\n```ts\nconst solid = 1;\n```\n")).toBe(false);
  expect(mayHaveSolid("{{ solid }} and {solid:x}")).toBe(false);
});

test("every way to write a block passes", () => {
  for (const text of [
    '```solid id="a"\n<div />\n```',
    "~~~solid\n<div />\n~~~",
    "````solid\n<div />\n````",
    "```   SOLID\n<div />\n```",
    "   ```Solid{id=a}\n<div />\n```",
    "```solid\r\n<div />\r\n```\r\n",
    "text {{solid:a <Counter />}} text",
    "{{SOLID:a <Counter />}}",
  ])
    expect(mayHaveSolid(text), text).toBe(true);
});

test("a text with blocks always passes (random Markdown)", () => {
  let seed = 7;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const pieces = [
    "```", "~~~", "````", "solid", "Solid", "SOLID", " ", "  ", "\t", "\n", "\n", "\r\n", ">", "- ", "1. ",
    "id=\"a\"", "{{solid:a <Box />}}", "{{solid:", "<Box />", "}}", "text", "ts", "`", "{", "}",
  ];
  let withBlocks = 0;
  for (let round = 0; round < 4000; round++) {
    const text = Array.from({ length: 1 + Math.floor(random() * 30) }, () => pieces[Math.floor(random() * pieces.length)]).join("");
    if (findSolidFences(text).length) {
      withBlocks++;
      expect(mayHaveSolid(text), JSON.stringify(text)).toBe(true);
    }
  }
  expect(withBlocks).toBeGreaterThan(100);
});
