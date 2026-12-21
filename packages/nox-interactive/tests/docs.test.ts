import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import { readUiDocs } from "../src/docs";
import { compileInteractive } from "../src/compile";

type UiDocs = Awaited<ReturnType<typeof readUiDocs>>;
const textOf = (docs: UiDocs) => ("text" in docs ? docs.text : undefined);
const matchesOf = (docs: UiDocs) =>
  "matches" in docs ? docs.matches : undefined;
const referenceOf = (docs: UiDocs) =>
  "reference" in docs ? docs.reference : undefined;

const root = resolve(import.meta.dirname, "../../../docs");

test("every handbook file is discoverable and identical in the agent", async () => {
  const reference = referenceOf(await readUiDocs());
  const contents = textOf(await readUiDocs("help"));
  const pages = (await readdir(root)).filter((name) => name.endsWith(".md"));
  for (const file of pages) {
    const topic = file === "README.md" ? "help" : file.slice(0, -3);
    const page = await readFile(resolve(root, file), "utf8");
    expect(reference).toContain(topic);
    expect(textOf(await readUiDocs(topic))).toBe(page);
    if (topic !== "help") expect(contents).toContain(`](${file})`);
    for (const [, target] of page.matchAll(/\]\(([\w.-]+\.md)\)/g))
      expect(pages, file).toContain(target);
  }
  expect(textOf(await readUiDocs("nox"))).toBe(
    textOf(await readUiDocs("interactive-sdk")),
  );
  // The topic's name before Nox was renamed.
  expect(textOf(await readUiDocs("itonox"))).toBe(
    textOf(await readUiDocs("interactive-sdk")),
  );
  expect(textOf(await readUiDocs("property-previews"))).toContain(
    "setRating.commit()",
  );
  expect(textOf(await readUiDocs("slider"))).toBeTruthy();
});

test("handbook search points to guides and never resolves arbitrary paths", async () => {
  const result = await readUiDocs(undefined, "Inline Component");
  expect(matchesOf(result)?.[0]?.topic).toBe("component-library");
  const scoped = await readUiDocs("templates.md", "defaults");
  expect(matchesOf(scoped)?.map((hit) => hit.topic)).toEqual(["templates"]);
  expect(matchesOf(await readUiDocs(undefined, "xxmissingxx"))).toEqual([]);
  await expect(readUiDocs("../package.json")).rejects.toThrow(
    "No documentation page",
  );
});

test("the handbook's Solid examples compile in their documented contexts", async () => {
  let count = 0;
  for (const file of await readdir(root)) {
    if (!file.endsWith(".md")) continue;
    const text = textOf(await readUiDocs(file));
    for (const [, source] of text!.matchAll(
      /^```(?:solid|jsx)\b[^\n]*\n([\s\S]*?)^```/gm,
    )) {
      const result = await compileInteractive({
        source,
        globals: [
          "nox",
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
