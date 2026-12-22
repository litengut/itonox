import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { createLibrary, moveLibrary, noteFileModified, noteFileTitle } from "./library";
import type { Note } from "@nox/core/notes/types";
import type { SpacesState } from "@nox/core/spaces";
import { binaryFile, testNote } from "@nox/core/testing";

const tempDirs: string[] = [];

async function makeTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "nox-library-"));
  tempDirs.push(dir);
  return dir;
}

const time = 1700000000000;

function makeNote(id: string): Note {
  return testNote(
    id,
    { kind: "markdown", title: `Note ${id}`, created: time, modified: time },
    { text: "hello" },
  );
}

function interactiveNote(id: string, source: string, meta: object = {}, properties = {}): Note {
  return testNote(
    id,
    { kind: "interactive", title: `Note ${id}`, created: time, modified: time, properties },
    { source, meta },
  );
}

afterEach(async () => {
  await Promise.all(
    tempDirs
      .splice(0)
      .map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe("createLibrary spaces storage", () => {
  it("saves and loads spaces.json in library/notes without interfering with notes", async () => {
    const userData = await makeTempDir();
    const library = createLibrary(userData);

    expect(await library.loadSpaces()).toBeNull();

    const spaces: SpacesState = {
      version: 2,
      spaces: [
        {
          id: "work",
          name: "Work",
          icon: "Briefcase",
          look: { theme: "night" },
          tabs: ["note:note-1"],
          preview: null,
          pinned: [],
          active: "note:note-1",
        },
      ],
      activeId: "work",
      essentials: [],
    };
    await library.saveSpaces(spaces);

    const spacesPath = path.join(userData, "library", "notes", "spaces.json");
    const rawOnDisk = await fs.readFile(spacesPath, "utf8");
    expect(JSON.parse(rawOnDisk)).toEqual(spaces);

    const loaded = await library.loadSpaces();
    expect(loaded).toEqual(spaces);

    const note = makeNote("note-1");
    await library.save([note]);
    expect(await library.load()).toEqual([note]);

    // Saving an empty notes list must not delete spaces.json.
    await library.save([]);
    expect(await library.load()).toEqual([]);
    expect(await library.loadSpaces()).toEqual(spaces);
  });

  it("migrates legacy spaces.json to v2 on load and rewrites it on disk", async () => {
    const userData = await makeTempDir();
    const library = createLibrary(userData);
    const spacesPath = path.join(userData, "library", "notes", "spaces.json");
    await fs.mkdir(path.dirname(spacesPath), { recursive: true });
    await fs.writeFile(
      spacesPath,
      JSON.stringify({
        spaces: [
          {
            id: "work",
            name: "Work",
            icon: "Briefcase",
            theme: "ocean",
            tabs: ["n1", "itonox:claude"],
            preview: null,
            pinned: [],
            active: "n1",
          },
        ],
        activeId: "work",
        essentials: ["itonox:ai-activity"],
      }),
    );

    const loaded = await library.loadSpaces();
    expect(loaded).toEqual({
      version: 2,
      activeId: "work",
      essentials: ["page:ai-activity"],
      spaces: [
        {
          id: "work",
          name: "Work",
          icon: "Briefcase",
          look: { theme: "ocean" },
          tabs: ["note:n1", "page:claude"],
          preview: null,
          pinned: [],
          active: "note:n1",
        },
      ],
    });
    const onDisk = JSON.parse(await fs.readFile(spacesPath, "utf8"));
    expect(onDisk).toEqual(loaded);
  });

  it("saves and loads properties.json in library/notes without interfering with notes", async () => {
    const userData = await makeTempDir();
    const library = createLibrary(userData);

    expect(await library.loadPropertyConfig()).toBeNull();

    const tags = {
      version: 3 as const,
      properties: [],
      customTypes: [],
      hiddenOverviewTags: ["onenote", "archive"],
    };
    await library.savePropertyConfig(tags);

    const tagsPath = path.join(userData, "library", "notes", "properties.json");
    const rawOnDisk = await fs.readFile(tagsPath, "utf8");
    expect(JSON.parse(rawOnDisk)).toEqual(tags);

    expect(JSON.parse((await library.loadPropertyConfig())!)).toEqual(tags);

    const note = makeNote("note-2");
    await library.save([note]);
    expect(await library.load()).toEqual([note]);

    // Saving an empty notes list must not delete properties.json.
    await library.save([]);
    expect(await library.load()).toEqual([]);
    expect(JSON.parse((await library.loadPropertyConfig())!)).toEqual(tags);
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

describe("library location", () => {
  it("moves a library left in the app data folder to the chosen folder", async () => {
    const userData = await makeTempDir();
    const folder = path.join(await makeTempDir(), "Nox");
    const note = makeNote("note-1");
    await createLibrary(userData).save([note]);

    const library = createLibrary(userData, folder);
    expect(await library.load()).toEqual([note]);
    expect(
      await fs.readFile(path.join(folder, "notes", "Note-note-1.md"), "utf8"),
    ).toContain("id: note-1");
    await expect(fs.stat(path.join(userData, "library"))).rejects.toThrow();
  });

  it("moves into an empty folder and opens an existing library", async () => {
    const userData = await makeTempDir();
    const from = path.join(userData, "library");
    const note = makeNote("note-1");
    await createLibrary(userData).save([note]);

    const empty = await makeTempDir();
    await fs.writeFile(path.join(empty, ".DS_Store"), "");
    expect(await moveLibrary(from, empty)).toBe("moved");
    expect(await createLibrary(userData, empty).load()).toEqual([note]);

    const other = await makeTempDir();
    await createLibrary(await makeTempDir(), other).save([]);
    expect(await moveLibrary(empty, other)).toBe("opened");
    expect(await createLibrary(userData, empty).load()).toEqual([note]);
  });

  it("refuses non-empty folders and nested folders", async () => {
    const from = await makeTempDir();
    await fs.mkdir(path.join(from, "notes"));
    const busy = await makeTempDir();
    await fs.writeFile(path.join(busy, "file.txt"), "x");
    await expect(moveLibrary(from, busy)).rejects.toThrow(/empty folder/);
    await expect(moveLibrary(from, path.join(from, "inner"))).rejects.toThrow(
      /outside/,
    );
  });
});

describe("binary assets", () => {
  const png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const hash = createHash("sha256")
    .update(Buffer.from(png.split(",")[1], "base64"))
    .digest("hex");
  const asset = `${hash}.png`;

  function imageNote(id: string): Note {
    return testNote(
      id,
      { kind: "canvas", title: `Note ${id}`, created: time, modified: time },
      { elements: [], files: { img: binaryFile("img", png, "image/png", 1) } },
    );
  }

  it("stores images as hash-named files and loads them back", async () => {
    const userData = await makeTempDir();
    const library = createLibrary(userData);
    const notes = [imageNote("one"), imageNote("two")];
    await library.save(notes);

    const dir = path.join(userData, "library", "notes");
    // The same image in two notes is stored once.
    expect(await fs.readdir(path.join(dir, "assets"))).toEqual([asset]);
    const stored = JSON.parse(
      await fs.readFile(path.join(dir, "Note-one.excalidraw.json"), "utf8"),
    );
    expect(stored.type).toBe("excalidraw");
    expect(stored.files.img).toEqual({
      id: "img",
      mimeType: "image/png",
      created: 1,
      asset,
    });

    expect(await createLibrary(userData).load()).toEqual(notes);
  });

  it("moves inline images of older notes out on load", async () => {
    const userData = await makeTempDir();
    const dir = path.join(userData, "library", "notes");
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(
      path.join(dir, "old.json"),
      JSON.stringify({ version: 2, ...imageNote("old") }),
    );

    const library = createLibrary(userData);
    expect(await library.load()).toEqual([imageNote("old")]);
    const stored = JSON.parse(
      await fs.readFile(path.join(dir, "Note-old.excalidraw.json"), "utf8"),
    );
    expect(stored.type).toBe("excalidraw");
    expect(stored.files.img.asset).toBe(asset);
    expect(stored.files.img.dataURL).toBeUndefined();
  });
});

describe("createLibrary interactive note folder storage", () => {
  it("round-trips index.jsx, node.json and assets/", async () => {
    const userData = await makeTempDir();
    const library = createLibrary(userData);

    const source = "export default function Board() { return <div />; }\n";
    const interactive = interactiveNote(
      "node-1",
      source,
      { component: { props: [{ name: "count", type: "number" }] } },
      { title: "Progress Board", tags: ["project/alpha"], "interactive:permissions": ["notes:write"] },
    );

    await library.saveChanges({ upserts: [interactive], removed: [] });

    const dir = path.join(userData, "library", "notes", "node-1");
    expect(await fs.readFile(path.join(dir, "index.jsx"), "utf8")).toBe(source);
    // node.json is the note without its source and assets.
    expect(JSON.parse(await fs.readFile(path.join(dir, "node.json"), "utf8"))).toEqual({
      version: 2,
      id: "node-1",
      properties: interactive.properties,
      meta: { component: { props: [{ name: "count", type: "number" }] } },
    });
    await expect(fs.stat(path.join(dir, "state.json"))).rejects.toThrow();

    // Write an asset and verify updating the note preserves assets/.
    const assetsAfterWrite = await library.writeAsset(
      "node-1",
      "logo.svg",
      new TextEncoder().encode("<svg/>"),
    );
    expect(assetsAfterWrite).toEqual(["logo.svg"]);

    await library.saveChanges({
      upserts: [{ ...interactive, properties: { ...interactive.properties, title: "Progress Board v2" } }],
      removed: [],
    });

    const loaded = await library.load();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]).toEqual({
      ...interactive,
      properties: { ...interactive.properties, title: "Progress Board v2" },
      assets: ["logo.svg"],
    });

    // Removing the asset updates the directory.
    expect(await library.removeAsset("node-1", "logo.svg")).toEqual([]);

    // Removing the note deletes the entire folder recursively.
    await library.saveChanges({ upserts: [], removed: ["node-1"] });
    expect(await library.load()).toEqual([]);
    await expect(fs.stat(dir)).rejects.toThrow();
  });

  it("keeps interactive note folders apart from shared image assets", async () => {
    const userData = await makeTempDir();
    const library = createLibrary(userData);
    const png =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const canvas = testNote(
      "canvas-1",
      { kind: "canvas" },
      { elements: [], files: { img: binaryFile("img", png, "image/png", 1) } },
    );
    const interactive = interactiveNote("node-1", "export default () => null;\n");
    await library.save([canvas, interactive]);
    const loaded = await library.load();
    expect(loaded.map((note) => note.id).sort()).toEqual([
      "canvas-1",
      "node-1",
    ]);
    expect(() => library.assetPath("assets", "x.png")).toThrow();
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

describe("component migration", () => {
  it("moves notes/components/<Name>/ folders into component notes once", async () => {
    const userData = await makeTempDir();
    const library = createLibrary(userData);
    await library.save([makeNote("one")]);
    const dir = path.join(userData, "library", "notes", "components", "Meter");
    await fs.mkdir(dir, { recursive: true });
    const source = "export default (props) => <progress value={props.value} />;\n";
    await fs.writeFile(path.join(dir, "index.jsx"), source);
    await fs.writeFile(
      path.join(dir, "component.json"),
      JSON.stringify({
        name: "Meter",
        description: "A meter",
        props: [{ name: "value", type: "number" }, { name: "1bad" }],
        updated: 7,
      }),
    );

    const loaded = await library.load();
    const meter = loaded.find((note) => note.id === "component-Meter")!;
    expect(meter.properties).toEqual({
      title: "Meter",
      kind: "interactive",
      created: 7,
      modified: 7,
      description: "A meter",
    });
    expect(meter).toMatchObject({
      source,
      meta: { component: { props: [{ name: "value", type: "number" }] } },
    });
    await expect(fs.stat(dir)).rejects.toThrow();

    // The migrated note is stored like any interactive note and loads again.
    const again = await library.load();
    expect(again.map((note) => note.id).sort()).toEqual(["component-Meter", "one"]);
    expect(again.find((note) => note.id === "component-Meter")).toEqual(meter);
  });

  it("leaves an existing note alone when its legacy folder is still around", async () => {
    const userData = await makeTempDir();
    const library = createLibrary(userData);
    await library.save([interactiveNote("component-Meter", "// mine\n", { component: {} })]);
    const dir = path.join(userData, "library", "notes", "components", "Meter");
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "index.jsx"), "// old\n");
    const [note] = await library.load();
    expect(note).toMatchObject({ source: "// mine\n" });
    await expect(fs.stat(dir)).rejects.toThrow();
  });

  it("rejects a note named like the components folder", async () => {
    const library = createLibrary(await makeTempDir());
    await expect(
      library.saveChanges({
        upserts: [interactiveNote("components", "")],
        removed: [],
      }),
    ).rejects.toThrow("Invalid note ID.");
  });
});

describe("notes written before version 2", () => {
  const legacyMarkdown = {
    id: "old",
    title: "Old note",
    kind: "markdown",
    updated: time,
    creationDate: "2023-11-14",
    markdown: "# hello",
    elements: [],
    files: {},
    properties: { tags: ["a", "template"] },
  };

  it("migrates on load and rewrites the file as version 2 once", async () => {
    const userData = await makeTempDir();
    const dir = path.join(userData, "library", "notes");
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "old.json"), JSON.stringify(legacyMarkdown));

    const library = createLibrary(userData);
    const [note] = await library.load();
    expect(note).toMatchObject({
      id: "old",
      text: "# hello",
      properties: { title: "Old note", kind: "markdown", modified: time, tags: ["a"], template: true },
    });
    expect(note).not.toHaveProperty("markdown");

    const storedMd = await fs.readFile(path.join(dir, "Old-note.md"), "utf8");
    expect(storedMd).toContain("id: old");
    expect(storedMd).toContain("# hello");
    expect(await createLibrary(userData).load()).toEqual([
      { id: note.id, properties: note.properties, text: "# hello" },
    ]);
  });

  it("writes a migrated note on the next save even when it did not change", async () => {
    const userData = await makeTempDir();
    const dir = path.join(userData, "library", "notes");
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "old.json"), JSON.stringify(legacyMarkdown));
    const library = createLibrary(userData);
    const loaded = await library.load();
    await library.save(loaded);
    expect(await fs.readFile(path.join(dir, "Old-note.md"), "utf8")).toContain("id: old");
  });

  it("migrates an interactive folder with its description and permissions", async () => {
    const userData = await makeTempDir();
    const dir = path.join(userData, "library", "notes", "node-1");
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "index.jsx"), "// src\n");
    await fs.writeFile(
      path.join(dir, "node.json"),
      JSON.stringify({
        id: "node-1",
        kind: "interactive",
        title: "Board",
        updated: time,
        creationDate: "2023-11-14",
        meta: { description: "Tracks", permissions: ["notes:write"] },
      }),
    );
    await fs.writeFile(path.join(dir, "state.json"), JSON.stringify({ filter: "open" }));

    const library = createLibrary(userData);
    const [note] = await library.load();
    expect(note).toMatchObject({
      id: "node-1",
      source: "// src\n",
      meta: {},
      properties: {
        title: "Board",
        kind: "interactive",
        description: "Tracks",
        "interactive:permissions": ["notes:write"],
      },
    });
    await library.saveChanges({ upserts: [], removed: [] });
    expect(JSON.parse(await fs.readFile(path.join(dir, "node.json"), "utf8")).version).toBe(2);
    expect(await fs.readFile(path.join(dir, "index.jsx"), "utf8")).toBe("// src\n");
  });

  it("keeps ordinary tags when the library already migrated magic tags", async () => {
    const userData = await makeTempDir();
    const dir = path.join(userData, "library", "notes");
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "properties.json"), JSON.stringify({
      version: 2, definitions: [], migrated: ["magic-tags-to-properties"],
    }));
    await fs.writeFile(path.join(dir, "old.json"), JSON.stringify(legacyMarkdown));
    const [note] = await createLibrary(userData).load();
    expect(note?.properties.tags).toEqual(["a", "template"]);
    expect(note?.properties.template).toBeUndefined();
  });

  it("finishes rewrites before load resolves and retains missing asset references", async () => {
    const userData = await makeTempDir();
    const dir = path.join(userData, "library", "notes");
    await fs.mkdir(dir, { recursive: true });
    const files = { img: { asset: "a".repeat(64) + ".png", mimeType: "image/png" } };
    for (const id of ["one", "two"])
      await fs.writeFile(path.join(dir, id + ".json"), JSON.stringify({
        ...legacyMarkdown, id, kind: "canvas", files,
      }));
    const library = createLibrary(userData);
    await library.load();
    for (const id of ["one", "two"])
      expect(JSON.parse(await fs.readFile(path.join(dir, library.fileOf(id)), "utf8")))
        .toMatchObject({ type: "excalidraw", version: 2, files });
  });

  it("reads legacy Git metadata even with stored properties", () => {
    expect(noteFileTitle(legacyMarkdown)).toBe("Old note");
    expect(noteFileModified(legacyMarkdown)).toBe(time);
  });

  it("can discover a legacy component during a full save", async () => {
    const userData = await makeTempDir();
    const folder = path.join(userData, "library", "notes", "components", "Meter");
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(folder, "index.jsx"), "// legacy");
    const library = createLibrary(userData);
    await library.save([makeNote("one")]);
    expect(await library.load()).toEqual([makeNote("one")]);
  });

  it("skips files that are not notes", async () => {
    const userData = await makeTempDir();
    const dir = path.join(userData, "library", "notes");
    await fs.mkdir(dir, { recursive: true });
    const metadata = path.join(dir, "metadata.json");
    const contents = JSON.stringify({ id: "metadata", unrelated: true });
    await fs.writeFile(metadata, contents);
    await fs.writeFile(path.join(dir, "bad.json"), "{");
    expect(await createLibrary(userData).load()).toEqual([]);
    expect(await fs.readFile(metadata, "utf8")).toBe(contents);
  });

  it("migrates all legacy notes at once and reports counts", async () => {
    const userData = await makeTempDir();
    const library = createLibrary(userData);
    await library.save([makeNote("current")]);

    const dir = path.join(userData, "library", "notes");
    await fs.writeFile(
      path.join(dir, "legacy-ai.json"),
      JSON.stringify({
        ...legacyMarkdown,
        id: "legacy-ai",
        ai: {
          fingerprint: "fp1",
          summary: "Short summary",
          description: "Desc",
          terms: "alpha",
          tags: ["suggested"],
        },
      }),
    );

    expect(await library.migrateNotes()).toEqual({ total: 2, migrated: 1, failed: 0 });
    const storedMd = await fs.readFile(path.join(dir, "Old-note.md"), "utf8");
    expect(storedMd).toContain("id: legacy-ai");
    expect(storedMd).toContain("summary: Short summary");
    expect(storedMd).toContain("description: Desc");
    expect(storedMd).toContain("terms: alpha");
    expect(storedMd).toContain("ai-fingerprint: fp1");
    expect(storedMd).toContain("- suggested");

    // Running again reports everything already up to date.
    expect(await library.migrateNotes()).toEqual({ total: 2, migrated: 0, failed: 0 });
  });
});

describe("note filenames", () => {
  const titled = (id: string, title: string) =>
    testNote(id, { kind: "markdown", title, created: time, modified: time }, { text: "hello" });

  it("names notes by title and tracks both directions", async () => {
    const library = createLibrary(await makeTempDir());
    await library.saveChanges({ upserts: [titled("a", "Plan")], removed: [] });
    expect(library.fileOf("a")).toBe("Plan.md");
    expect(library.idOf("Plan.md")).toBe("a");
    expect(library.idOf("/anywhere/Plan.md")).toBe("a");
    expect(library.fileOf("unknown")).toBe("unknown.json");
    expect(library.idOf("Other%20note.json")).toBe("Other note");
  });

  it("disambiguates a taken title, also when only the case differs", async () => {
    const library = createLibrary(await makeTempDir());
    await library.saveChanges({
      upserts: [titled("a", "Plan"), titled("bbbbbbbb", "Plan"), titled("cccccccc", "PLAN")],
      removed: [],
    });
    expect(library.fileOf("a")).toBe("Plan.md");
    expect(library.fileOf("bbbbbbbb")).toBe("Plan--bbbbbb.md");
    expect(library.fileOf("cccccccc")).toBe("PLAN--cccccc.md");
    expect(library.idOf("PLAN--cccccc.md")).toBe("cccccccc");
    // A note keeps its own name when saved again.
    await library.saveChanges({ upserts: [titled("a", "Plan")], removed: [] });
    expect(library.fileOf("a")).toBe("Plan.md");
  });

  it("frees the old name on rename and on delete", async () => {
    const dir = await makeTempDir();
    const library = createLibrary(dir);
    const notes = path.join(dir, "library", "notes");
    await library.saveChanges({ upserts: [titled("a", "Plan")], removed: [] });
    await library.saveChanges({ upserts: [titled("a", "Roadmap")], removed: [] });
    expect(library.fileOf("a")).toBe("Roadmap.md");
    expect(library.idOf("Plan.md")).toBe("Plan");
    await library.saveChanges({ upserts: [titled("b", "plan")], removed: [] });
    expect(library.fileOf("b")).toBe("plan.md");

    await library.saveChanges({ upserts: [], removed: ["b"] });
    await library.saveChanges({ upserts: [titled("c", "PLAN")], removed: [] });
    expect(library.fileOf("c")).toBe("PLAN.md");
    expect(library.idOf("plan.md")).toBe("plan");
    expect((await fs.readdir(notes)).filter((name) => name.endsWith(".md")).sort()).toEqual([
      "PLAN.md",
      "Roadmap.md",
    ]);
  });

  /** Makes the next removal of `name` fail, as a locked file would. */
  function failRemovalOnce(name: string) {
    const rm = fs.rm;
    let failed = false;
    return vi.spyOn(fs, "rm").mockImplementation(async (target, options) => {
      if (!failed && path.basename(String(target)) === name) {
        failed = true;
        throw new Error("locked");
      }
      return rm(target, options);
    });
  }

  it("deletes the file on retry when removing it failed", async () => {
    const dir = await makeTempDir();
    const library = createLibrary(dir);
    await library.saveChanges({ upserts: [titled("a", "Plan")], removed: [] });
    const spy = failRemovalOnce("Plan.md");
    try {
      await expect(library.saveChanges({ upserts: [], removed: ["a"] })).rejects.toThrow("locked");
      await library.saveChanges({ upserts: [], removed: ["a"] });
    } finally {
      spy.mockRestore();
    }
    expect(await createLibrary(dir).load()).toEqual([]);
  });

  it("deletes the old file on retry when a rename could not", async () => {
    const dir = await makeTempDir();
    const library = createLibrary(dir);
    const notes = path.join(dir, "library", "notes");
    await library.saveChanges({ upserts: [titled("a", "Plan")], removed: [] });
    const spy = failRemovalOnce("Plan.md");
    try {
      const renamed = { upserts: [titled("a", "Roadmap")], removed: [] };
      await expect(library.saveChanges(renamed)).rejects.toThrow("locked");
      await library.saveChanges(renamed);
    } finally {
      spy.mockRestore();
    }
    expect(await fs.readdir(notes)).toEqual(["Roadmap.md"]);
  });

  it("keeps another note that took the name a failed rename left behind", async () => {
    const dir = await makeTempDir();
    const library = createLibrary(dir);
    const notes = path.join(dir, "library", "notes");
    await library.saveChanges({ upserts: [titled("a", "Plan")], removed: [] });
    const spy = failRemovalOnce("Plan.md");
    try {
      const renamed = { upserts: [titled("a", "Roadmap")], removed: [] };
      await expect(library.saveChanges(renamed)).rejects.toThrow("locked");
      await library.saveChanges({ upserts: [titled("b", "Plan")], removed: [] });
      await library.saveChanges(renamed);
    } finally {
      spy.mockRestore();
    }
    expect((await fs.readdir(notes)).sort()).toEqual(["Plan.md", "Roadmap.md"]);
    expect(library.idOf("Plan.md")).toBe("b");
  });

  it("keeps the note when a rename only changes the case", async () => {
    const dir = await makeTempDir();
    const library = createLibrary(dir);
    await library.saveChanges({ upserts: [titled("a", "Plan")], removed: [] });
    await library.saveChanges({ upserts: [titled("a", "plan")], removed: [] });
    expect((await createLibrary(dir).load()).map((note) => note.properties.title)).toEqual(["plan"]);
  });

  it("indexes the notes it finds on disk", async () => {
    const dir = await makeTempDir();
    const first = createLibrary(dir);
    await first.saveChanges({
      upserts: [titled("a", "Plan"), titled("bbbbbbbb", "PLAN")],
      removed: [],
    });
    const second = createLibrary(dir);
    await second.load();
    expect(second.idOf("Plan.md")).toBe("a");
    expect(second.idOf("PLAN--bbbbbb.md")).toBe("bbbbbbbb");
    await second.saveChanges({ upserts: [titled("d", "plan")], removed: [] });
    expect(second.fileOf("d")).toBe("plan--d.md");
  });

  it("leaves identical files untouched but repairs changed ones", async () => {
    const dir = await makeTempDir();
    const library = createLibrary(dir);
    const file = path.join(dir, "library", "notes", "Plan.md");
    const note = titled("a", "Plan");
    await library.saveChanges({ upserts: [note], removed: [] });
    const original = await fs.readFile(file, "utf8");
    const past = new Date(time);
    await fs.utimes(file, past, past);

    await library.saveChanges({ upserts: [note], removed: [] });
    await library.save([note]);
    expect((await fs.stat(file)).mtimeMs).toBe(time);

    await fs.writeFile(file, original + "edited elsewhere\n");
    await library.saveChanges({ upserts: [note], removed: [] });
    expect(await fs.readFile(file, "utf8")).toBe(original);
  });

  it("loads an image shared by several canvases once per load", async () => {
    const dir = await makeTempDir();
    const library = createLibrary(dir);
    const png =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const canvas = (id: string) =>
      testNote(id, { kind: "canvas" }, { elements: [], files: { img: binaryFile("img", png, "image/png", 1) } });
    await library.save([canvas("one"), canvas("two"), canvas("three")]);
    const assets = await fs.readdir(path.join(dir, "library", "notes", "assets"));
    expect(assets).toHaveLength(1);
    const loaded = await createLibrary(dir).load();
    expect(loaded).toHaveLength(3);
    for (const note of loaded) expect(Reflect.get(note, "files")).toEqual({ img: binaryFile("img", png, "image/png", 1) });
  });
});
