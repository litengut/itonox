import { expect, test } from "vitest";
import { instagramEmbed, parseInstagramEmbed, parseInstagramUrl } from "../src/embed";

test("parses reel and post permalinks into canonical urls", () => {
  expect(parseInstagramUrl("https://www.instagram.com/reel/Dd9sFhsJsbN/?igsh=x")).toEqual({
    shortcode: "Dd9sFhsJsbN",
    kind: "reel",
    url: "https://www.instagram.com/reel/Dd9sFhsJsbN/",
  });
  expect(parseInstagramUrl("https://instagram.com/someone/p/ABC_-1/")).toEqual({
    shortcode: "ABC_-1",
    kind: "p",
    url: "https://www.instagram.com/p/ABC_-1/",
  });
  expect(parseInstagramUrl("https://example.com/reel/abc")).toBeNull();
});

test("parses the body of an instagram block", () => {
  expect(
    parseInstagramEmbed(
      "url: https://www.instagram.com/reel/abc/\nauthor: @someone\ntitle: Hello",
    ),
  ).toEqual({
    shortcode: "abc",
    kind: "reel",
    url: "https://www.instagram.com/reel/abc/",
    author: "@someone",
    title: "Hello",
  });
  expect(parseInstagramEmbed("https://www.instagram.com/p/abc/")?.kind).toBe("p");
  expect(parseInstagramEmbed("author: nobody")).toBeNull();
});

test("is contributed for the instagram fence language", () => {
  expect(instagramEmbed.language).toBe("instagram");
  expect(instagramEmbed.parse("not a url")).toBeNull();
});
