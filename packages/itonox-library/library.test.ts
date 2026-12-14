import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { createLibrary, moveLibrary } from "./library";
import type { Note } from "@itonox/notes";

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

    const spaces = {
      spaces: [{ id: "work", name: "Work", expression: "work" }],
      active: "work",
    };
    await library.saveSpaces(spaces);

    const spacesPath = path.join(userData, "library", "notes", "spaces.json");
    const rawOnDisk = await fs.readFile(spacesPath, "utf8");
    expect(JSON.parse(rawOnDisk)).toEqual(spaces);

    const loadedRaw = await library.loadSpaces();
    expect(JSON.parse(loadedRaw!)).toEqual(spaces);

    const note = makeNote("note-1");
    await library.save([note]);
    expect(await library.load()).toEqual([note]);

    // Saving an empty notes list must not delete spaces.json.
    await library.save([]);
    expect(await library.load()).toEqual([]);
    expect(JSON.parse((await library.loadSpaces())!)).toEqual(spaces);
  });

  it("saves and loads properties.json in library/notes without interfering with notes", async () => {
    const userData = await makeTempDir();
    const library = createLibrary(userData);

    expect(await library.loadPropertyConfig()).toBeNull();

    const tags = {
      version: 2 as const,
      definitions: [],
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
      await fs.readFile(path.join(folder, "notes", "note-1.json"), "utf8"),
    ).toContain("note-1");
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
    return {
      ...makeNote(id),
      kind: "canvas",
      files: {
        img: { id: "img", dataURL: png, mimeType: "image/png", created: 1 },
      } as unknown as Note["files"],
    };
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
      await fs.readFile(path.join(dir, "one.json"), "utf8"),
    );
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
      JSON.stringify(imageNote("old")),
    );

    expect(await createLibrary(userData).load()).toEqual([imageNote("old")]);
    const stored = JSON.parse(
      await fs.readFile(path.join(dir, "old.json"), "utf8"),
    );
    expect(stored.files.img.asset).toBe(asset);
    expect(stored.files.img.dataURL).toBeUndefined();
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
      properties: { tags: ["project/alpha"] },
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
    expect(loaded[0].interactive?.state).toEqual(
      interactive.interactive!.state,
    );
    expect(loaded[0].interactive?.assets).toEqual(["logo.svg"]);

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
    const canvas: Note = {
      ...makeNote("canvas-1"),
      kind: "canvas",
      files: {
        img: { id: "img", dataURL: png, mimeType: "image/png", created: 1 },
      } as unknown as Note["files"],
    };
    const interactive: Note = {
      ...makeNote("node-1"),
      kind: "interactive",
      markdown: "",
      interactive: { source: "export default () => null;\n", meta: {} },
    };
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
    expect(meter).toMatchObject({ title: "Meter", kind: "interactive", updated: 7 });
    expect(meter.interactive).toEqual({
      source,
      meta: {
        description: "A meter",
        component: { props: [{ name: "value", type: "number" }] },
      },
    });
    await expect(fs.stat(dir)).rejects.toThrow();

    // The migrated note is stored like any interactive note and loads again.
    const again = await library.load();
    expect(again.map((note) => note.id).sort()).toEqual(["component-Meter", "one"]);
    expect(again.find((note) => note.id === "component-Meter")!.interactive).toEqual(
      meter.interactive,
    );
  });

  it("leaves an existing note alone when its legacy folder is still around", async () => {
    const userData = await makeTempDir();
    const library = createLibrary(userData);
    await library.save([
      {
        ...makeNote("component-Meter"),
        kind: "interactive",
        interactive: { source: "// mine\n", meta: { component: {} } },
      },
    ]);
    const dir = path.join(userData, "library", "notes", "components", "Meter");
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "index.jsx"), "// old\n");
    const [note] = await library.load();
    expect(note.interactive?.source).toBe("// mine\n");
    await expect(fs.stat(dir)).rejects.toThrow();
  });

  it("rejects a note named like the components folder", async () => {
    const library = createLibrary(await makeTempDir());
    await expect(
      library.saveChanges({
        upserts: [{ ...makeNote("components"), kind: "interactive" }],
        removed: [],
      }),
    ).rejects.toThrow("Invalid note ID.");
  });
});
