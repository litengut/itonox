import { expect, test } from "vitest";
import { embedFor, markdownPoints, parseImageEmbed } from "./embeds";

test("the image embed is built in and accepts asset, data and https urls only", () => {
  expect(embedFor("image")?.language).toBe("image");
  expect(parseImageEmbed("url: https://images.example/a.jpg\ncaption: A")).toEqual({
    url: "https://images.example/a.jpg",
    alt: undefined,
    caption: "A",
  });
  expect(parseImageEmbed("url: javascript:alert(1)")).toBeNull();
});

test("other languages render as code until an extension contributes an embed", () => {
  expect(embedFor("demo")).toBeUndefined();
  const dispose = markdownPoints.embeds.register({
    language: "demo",
    parse: (body) => body.trim() || null,
    create: () => document.createElement("div"),
  });
  expect(embedFor("demo")?.parse(" x ")).toBe("x");
  expect(() =>
    markdownPoints.embeds.register({ language: "demo", parse: () => null, create: () => document.body }),
  ).toThrow(/Duplicate/);
  dispose();
  expect(embedFor("demo")).toBeUndefined();
});
