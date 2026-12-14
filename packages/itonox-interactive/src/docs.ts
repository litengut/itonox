import fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import propertyPreviews from "../property-previews.md" with { type: "text" };
import { interactiveReference } from "./reference";

const require = createRequire(import.meta.url);
const maxLength = 60_000;

function docsDirectory() {
  return path.join(
    path.dirname(require.resolve("@ui-sdk/solid/package.json")),
    "docs",
  );
}

async function names(directory: string) {
  try {
    return (await fs.readdir(directory))
      .filter((name) => name.endsWith(".md"))
      .map((name) => name.slice(0, -3))
      .sort();
  } catch {
    return [];
  }
}

/**
 * The ui-sdk documentation that ships with `@ui-sdk/solid`, for Claude.
 * No topic lists what exists; "llms" is the whole reference in one file;
 * a component name (e.g. "select") or guide name returns that page.
 */
export async function readUiDocs(topic?: string) {
  const wanted = topic?.trim().toLowerCase().replace(/\.md$/, "");
  if (wanted === "property-previews")
    return { topic: wanted, text: propertyPreviews };
  if (wanted === "itonox") return { topic: wanted, text: interactiveReference };

  const root = docsDirectory();
  const [guides, components, utilities] = await Promise.all([
    names(root),
    names(path.join(root, "components")),
    names(path.join(root, "utilities")),
  ]);
  if (!wanted)
    return {
      reference: ["itonox", "property-previews", "llms"],
      guides,
      components,
      utilities,
    };
  const file =
    wanted === "llms"
      ? "llms.txt"
      : components.includes(wanted)
        ? `components/${wanted}.md`
        : utilities.includes(wanted)
          ? `utilities/${wanted}.md`
          : guides.includes(wanted)
            ? `${wanted}.md`
            : null;
  if (!file)
    throw new Error(
      `No ui-sdk page named "${topic}". Components: ${components.join(", ")}. Guides: ${guides.join(", ")}.`,
    );
  const text = await fs.readFile(path.join(root, file), "utf8");
  return {
    topic: wanted,
    text: text.slice(0, maxLength),
    ...(text.length > maxLength && { truncated: true }),
  };
}
