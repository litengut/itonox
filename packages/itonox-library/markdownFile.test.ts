import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createLibrary } from "./library";
import {
  parseMarkdownNote,
  serializeMarkdownNote,
  titleSlug,
} from "./markdownFile";
import type { Note } from "@itonox/core/notes/types";

const tempDirs: string[] = [];

async function makeTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "itonox-md-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe("markdown frontmatter & title filenames", () => {
  it("slugifies titles with dashes instead of spaces", () => {
    expect(titleSlug("Koffee Mameya: Tokyo!")).toBe("Koffee-Mameya-Tokyo!");
    expect(titleSlug("  My   Canvas / Diagram  ")).toBe("My-Canvas-Diagram");
    expect(titleSlug("")).toBe("Untitled");
  });

  it("round-trips Markdown notes with YAML frontmatter and nested properties", () => {
    const note = {
      id: "ig-note-1",
      properties: {
        kind: "markdown",
        title: "Koffee Mameya Tokyo",
        created: 1700000000000,
        modified: 1700000001000,
        tags: ["instagram", "coffee", "tokyo"],
        "no-ai-index": true,
        "instagram:status": "analyzed",
        "instagram:link": {
          shortcode: "Dd9sFhsJsbN",
          url: "https://www.instagram.com/reel/Dd9sFhsJsbN/",
          author: "coffee_travel",
        },
      },
      text: "# Koffee Mameya\n\nGreat pour-over coffee.\n",
    } as Note;

    const md = serializeMarkdownNote(note);
    expect(md).toContain("---\nid: ig-note-1\n");
    expect(md).toContain('"instagram:status": analyzed');
    expect(md).toContain("- instagram\n  - coffee\n  - tokyo");

    const parsed = parseMarkdownNote(md, "Koffee-Mameya-Tokyo.md");
    expect(parsed).not.toBeNull();
    expect(parsed!.note.id).toBe("ig-note-1");
    expect(parsed!.note.properties).toEqual(note.properties);
    expect((parsed!.note as { text?: string }).text).toBe(
      "# Koffee Mameya\n\nGreat pour-over coffee.\n",
    );
  });

  it("saves Markdown as .md, Canvas as .excalidraw.json with type: excalidraw, and disambiguates collisions", async () => {
    const root = await makeTempDir();
    const userData = path.join(root, "userdata");
    const folder = path.join(root, "library");
    const lib = createLibrary(userData, folder);

    const md1 = {
      id: "aaaa1111",
      properties: {
        kind: "markdown",
        title: "Tokyo Trip",
        created: 1,
        modified: 1,
        tags: ["travel"],
      },
      text: "First note\n",
    } as Note;

    const md2 = {
      id: "bbbb2222",
      properties: {
        kind: "markdown",
        title: "Tokyo Trip",
        created: 2,
        modified: 2,
      },
      text: "Second note with same title\n",
    } as Note;

    const canvas = {
      id: "cccc3333",
      properties: {
        kind: "canvas",
        title: "System Diagram",
        created: 3,
        modified: 3,
      },
      elements: [],
      files: {},
    } as Note;

    await lib.saveChanges({ upserts: [md1, md2, canvas], removed: [] });

    const files = (await fs.readdir(path.join(folder, "notes"))).sort();
    expect(files).toContain("Tokyo-Trip.md");
    expect(files).toContain("Tokyo-Trip--bbbb22.md");
    expect(files).toContain("System-Diagram.excalidraw.json");

    const canvasRaw = JSON.parse(
      await fs.readFile(path.join(folder, "notes", "System-Diagram.excalidraw.json"), "utf8"),
    );
    expect(canvasRaw.type).toBe("excalidraw");
    expect(canvasRaw.version).toBe(2);
    expect(canvasRaw.id).toBe("cccc3333");

    // Reload into a fresh library instance and verify everything loads cleanly.
    const lib2 = createLibrary(userData, folder);
    const loaded = await lib2.load();
    expect(loaded).toHaveLength(3);
    expect(loaded.find((n) => n.id === "aaaa1111")?.properties.title).toBe("Tokyo Trip");
    expect(loaded.find((n) => n.id === "bbbb2222")?.properties.title).toBe("Tokyo Trip");
    expect(loaded.find((n) => n.id === "cccc3333")?.properties.kind).toBe("canvas");
  });
});
