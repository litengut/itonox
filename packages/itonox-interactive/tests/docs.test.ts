import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import { readUiDocs } from "../src/docs";
import { compileInteractive } from "../src/compile";

const root = resolve(import.meta.dirname, "../../../docs");

test("every handbook file is discoverable and identical in the agent", async () => {
  const { reference } = await readUiDocs();
  const { text: contents } = await readUiDocs("help");
  const pages = (await readdir(root)).filter((name) => name.endsWith(".md"));
  for (const file of pages) {
    const topic = file === "README.md" ? "help" : file.slice(0, -3);
    const page = await readFile(resolve(root, file), "utf8");
    expect(reference).toContain(topic);
    expect((await readUiDocs(topic)).text).toBe(page);
    if (topic !== "help") expect(contents).toContain(`](${file})`);
    for (const [, target] of page.matchAll(/\]\(([\w.-]+\.md)\)/g))
      expect(pages, file).toContain(target);
  }
  expect((await readUiDocs("itonox")).text).toBe(
    (await readUiDocs("interactive-sdk")).text,
  );
  expect((await readUiDocs("property-previews")).text).toContain(
    "setRating.commit()",
  );
  expect((await readUiDocs("slider")).text).toBeTruthy();
});

test("handbook search points to guides and never resolves arbitrary paths", async () => {
  const result = await readUiDocs(undefined, "Inline Component");
  expect(result.matches?.[0]?.topic).toBe("component-library");
  const scoped = await readUiDocs("templates.md", "defaults");
  expect(scoped.matches?.map((hit) => hit.topic)).toEqual(["templates"]);
  expect((await readUiDocs(undefined, "xxmissingxx")).matches).toEqual([]);
  await expect(readUiDocs("../package.json")).rejects.toThrow(
    "No documentation page",
  );
});

test("the handbook's Solid examples compile in their documented contexts", async () => {
  let count = 0;
  for (const file of await readdir(root)) {
    if (!file.endsWith(".md")) continue;
    const { text } = await readUiDocs(file);
    for (const [, source] of text!.matchAll(
      /^```(?:solid|jsx)\b[^\n]*\n([\s\S]*?)^```/gm,
    )) {
      const result = await compileInteractive({
        source,
        globals: [
          "itonox",
          "Repeat",
          "Kit",
          "Show",
          "For",
          "properties",
          "createMemo",
          "ProgressBar",
        ],
        theme: "",
        mode: source.includes("export default") ? "module" : "block",
      });
      expect(result, file).toHaveProperty("code");
      count++;
    }
  }
  expect(count).toBeGreaterThanOrEqual(8);
});
