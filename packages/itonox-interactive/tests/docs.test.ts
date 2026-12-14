import { expect, test, vi } from "vitest";
import { readUiDocs } from "../src/docs";
import { compileInteractive } from "../src/compile";

// Vite's equivalent of the desktop bundler's text import attribute.
vi.mock("../property-previews.md", () => import("../property-previews.md?raw"));

test("the agent can discover and compile the property preview examples", async () => {
  expect((await readUiDocs()).reference).toContain("property-previews");
  expect((await readUiDocs("itonox")).text).toContain("property-previews");
  const { text } = await readUiDocs("property-previews");
  const examples = [...text!.matchAll(/^```solid [^\n]*\n([\s\S]*?)^```/gm)];
  expect(examples).toHaveLength(2);
  for (const [, source] of examples) {
    const result = await compileInteractive({
      source,
      globals: ["itonox", "Repeat"],
      theme: "",
      mode: "block",
    });
    expect(result).toHaveProperty("code");
  }
});
