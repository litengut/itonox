import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createLibrary } from "./library";
import { defaultSpaces, loadSpaces } from "./src/app/spaces";
import type { Note } from "./src/notes";

const tempDirs: string[] = [];

async function makeTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "itonox-library-"));
  tempDirs.push(dir);
  return dir;
}

function makeNote(id: string): Note {
  return {
    id,
    kind: "markdown",
    title: `Note ${id}`,
    markdown: "hello",
    elements: [],
    files: {},
    updated: 1700000000000,
    creationDate: "2023-11-14",
  };
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe("createLibrary spaces storage", () => {
  it("saves and loads spaces.json in library/notes without interfering with notes", async () => {
    const userData = await makeTempDir();
    const library = createLibrary(userData);

    expect(await library.loadSpaces()).toBeNull();

    const spaces = defaultSpaces([{ name: "Work", expression: "work" }]);
    await library.saveSpaces(spaces);

    const spacesPath = path.join(userData, "library", "notes", "spaces.json");
    const rawOnDisk = await fs.readFile(spacesPath, "utf8");
    expect(JSON.parse(rawOnDisk)).toEqual(spaces);

    const loadedRaw = await library.loadSpaces();
    expect(loadSpaces(loadedRaw)).toEqual(spaces);

    const note = makeNote("note-1");
    await library.save([note]);
    expect(await library.load()).toEqual([note]);

    // Saving an empty notes list must not delete spaces.json.
    await library.save([]);
    expect(await library.load()).toEqual([]);
    expect(loadSpaces(await library.loadSpaces())).toEqual(spaces);
  });

  it("saves and loads tags.json in library/notes without interfering with notes", async () => {
    const userData = await makeTempDir();
    const library = createLibrary(userData);

    expect(await library.loadTags()).toBeNull();

    const tags = {
      categories: [{ tag: "work", color: "sky-500" as const, icon: "Tag" as const }],
      hiddenOverviewTags: ["onenote", "archive"],
    };
    await library.saveTags(tags);

    const tagsPath = path.join(userData, "library", "notes", "tags.json");
    const rawOnDisk = await fs.readFile(tagsPath, "utf8");
    expect(JSON.parse(rawOnDisk)).toEqual(tags);

    expect(JSON.parse((await library.loadTags())!)).toEqual(tags);

    const note = makeNote("note-2");
    await library.save([note]);
    expect(await library.load()).toEqual([note]);

    // Saving an empty notes list must not delete tags.json.
    await library.save([]);
    expect(await library.load()).toEqual([]);
    expect(JSON.parse((await library.loadTags())!)).toEqual(tags);
  });

  it("saves and synchronously loads preferences.json in userData", async () => {
    const userData = await makeTempDir();
    const library = createLibrary(userData);

    expect(library.loadPreferencesSync()).toBeNull();

    const prefs = {
      appearance: "light",
      sidebarWidth: 280,
      autoIndex: true,
      lastOpened: { "note-1": 1700000000000 },
    };
    await library.savePreferences(prefs);

    const prefsPath = path.join(userData, "preferences.json");
    expect(JSON.parse(await fs.readFile(prefsPath, "utf8"))).toEqual(prefs);
    expect(library.loadPreferencesSync()).toEqual(prefs);
  });
});

describe("createLibrary interactive note folder storage", () => {
  it("round-trips index.jsx, node.json, state.json, and assets/", async () => {
    const userData = await makeTempDir();
    const library = createLibrary(userData);

    const interactive: Note = {
      id: "node-1",
      kind: "interactive",
      title: "Progress Board",
      markdown: "",
      elements: [],
      files: {},
      tags: ["project/alpha"],
      updated: 1700000000000,
      creationDate: "2023-11-14",
      interactive: {
        source: "export default function Board() { return <div />; }\n",
        meta: {
          permissions: ["notes:write"],
          description: "Tracks alpha tasks",
        },
        state: { filter: "open", columns: ["todo", "done"] },
      },
    };

    await library.saveChanges({ upserts: [interactive], removed: [] });

    const dir = path.join(userData, "library", "notes", "node-1");
    expect(await fs.readFile(path.join(dir, "index.jsx"), "utf8")).toBe(
      interactive.interactive!.source,
    );
    expect(
      JSON.parse(await fs.readFile(path.join(dir, "node.json"), "utf8")).title,
    ).toBe("Progress Board");
    expect(
      JSON.parse(await fs.readFile(path.join(dir, "state.json"), "utf8")),
    ).toEqual({ columns: ["todo", "done"], filter: "open" });

    // Write an asset and verify updating the note preserves assets/.
    const assetsAfterWrite = await library.writeAsset(
      "node-1",
      "logo.svg",
      new TextEncoder().encode("<svg/>"),
    );
    expect(assetsAfterWrite).toEqual(["logo.svg"]);

    await library.saveChanges({
      upserts: [{ ...interactive, title: "Progress Board v2" }],
      removed: [],
    });

    const loaded = await library.load();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].title).toBe("Progress Board v2");
    expect(loaded[0].interactive?.source).toBe(interactive.interactive!.source);
    expect(loaded[0].interactive?.meta).toEqual(interactive.interactive!.meta);
    expect(loaded[0].interactive?.state).toEqual(interactive.interactive!.state);
    expect(loaded[0].interactive?.assets).toEqual(["logo.svg"]);

    // Removing the asset updates the directory.
    expect(await library.removeAsset("node-1", "logo.svg")).toEqual([]);

    // Removing the note deletes the entire folder recursively.
    await library.saveChanges({ upserts: [], removed: ["node-1"] });
    expect(await library.load()).toEqual([]);
    await expect(fs.stat(dir)).rejects.toThrow();
  });

  it("rejects dot and parent-directory note IDs for assets and deletions", async () => {
    const userData = await makeTempDir();
    const library = createLibrary(userData);
    const note = makeNote("safe-note");
    await library.save([note]);

    for (const badId of [".", "..", ".hidden"]) {
      expect(() => library.assetPath(badId, "logo.svg")).toThrow();
      await expect(
        library.writeAsset(badId, "logo.svg", new TextEncoder().encode("x")),
      ).rejects.toThrow();
      await expect(library.removeAsset(badId, "logo.svg")).rejects.toThrow();
      await expect(
        library.saveChanges({ upserts: [], removed: [badId] }),
      ).rejects.toThrow();
    }

    // Existing notes must remain untouched.
    expect(await library.load()).toEqual([note]);
  });
});
