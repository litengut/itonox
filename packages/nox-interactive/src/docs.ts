import fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { handbook } from "./handbook";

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

// Return one short passage per matching page. Prefer headings and complete
// phrases over incidental word matches, then let the agent fetch the guide.
function searchHandbook(query: string, scope?: string) {
  const phrase = query.toLowerCase();
  const terms = phrase.split(/\s+/);
  const hits = [];
  for (const [topic, text] of handbook) {
    if (scope && scope !== topic) continue;
    const title = text.split("\n", 1)[0].replace(/^# /, "");
    let best;
    for (const line of text.split("\n")) {
      const lower = line.toLowerCase();
      if (!terms.every((term) => lower.includes(term))) continue;
      const score =
        (lower.includes(phrase) ? 2 : 0) + (line.startsWith("#") ? 1 : 0);
      if (best && best.score >= score) continue;
      const start = Math.max(0, lower.indexOf(terms[0]) - 90);
      best = { topic, title, score, excerpt: line.slice(start, start + 320) };
    }
    if (best) hits.push(best);
  }
  hits.sort((a, b) => b.score - a.score);
  return {
    query,
    matches: hits.map(({ topic, title, excerpt }) => ({
      topic,
      title,
      excerpt,
    })),
  };
}

/** Nox handbook, followed by the installed @ui-sdk/solid reference. */
export async function readUiDocs(topic?: string, query?: string) {
  const wanted = topic?.trim().toLowerCase().replace(/\.md$/, "");
  const key =
    wanted === "nox" || wanted === "itonox"
      ? "interactive-sdk"
      : wanted === "readme"
      ? "help"
      : wanted;
  const search = query?.trim();
  if (search) {
    if (key && !handbook.has(key))
      throw new Error(
        "Search is available for Nox handbook topics only. Omit topic to search all guides.",
      );
    return searchHandbook(search, key);
  }
  if (key && handbook.has(key))
    return { topic: wanted, text: handbook.get(key)! };

  const root = docsDirectory();
  const [guides, components, utilities] = await Promise.all([
    names(root),
    names(path.join(root, "components")),
    names(path.join(root, "utilities")),
  ]);
  if (!wanted)
    return {
      reference: [...handbook.keys(), "nox", "llms"],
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
      `No documentation page named "${topic}". See topic "help" for the Nox handbook. Components: ${components.join(
        ", ",
      )}. Guides: ${guides.join(", ")}.`,
    );
  const text = await fs.readFile(path.join(root, file), "utf8");
  return {
    topic: wanted,
    text: text.slice(0, maxLength),
    ...(text.length > maxLength && { truncated: true }),
  };
}
