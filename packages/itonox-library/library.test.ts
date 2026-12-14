import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { commitMessage, createLibrary, moveLibrary } from "./library";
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

  it("saves and loads tags.json in library/notes without interfering with notes", async () => {
    const userData = await makeTempDir();
    const library = createLibrary(userData);

    expect(await library.loadTags()).toBeNull();

    const tags = {
      categories: [
        { tag: "work", color: "sky-500" as const, icon: "Tag" as const },
      ],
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

describe("Git sync", () => {
  async function remoteAndTwoLibraries() {
    const remote = path.join(await makeTempDir(), "notes.git");
    execFileSync("git", ["init", "--bare", "-q", remote]);
    const settings = { remote, branch: "main" };
    const a = createLibrary(await makeTempDir());
    const b = createLibrary(await makeTempDir());
    await a.configure(settings);
    await b.configure(settings);
    return { a, b };
  }

  it("syncs notes both ways and reports what moved", async () => {
    const { a, b } = await remoteAndTwoLibraries();
    await a.save([makeNote("one"), makeNote("two")]);
    expect((await a.syncStatus()).pending).toBe(2);

    const first = await a.sync();
    expect(first.message).toBe("Synced with main: 2 notes sent.");
    const status = await a.syncStatus();
    expect(status.pending).toBe(0);
    expect(status.lastError).toBeNull();
    expect(status.lastSyncedAt).toBeTypeOf("number");

    const pulled = await b.sync();
    expect(pulled.message).toBe("Synced with main: 2 notes received.");
    expect(pulled.notes.map((note) => note.id).sort()).toEqual(["one", "two"]);

    expect((await b.sync()).message).toBe("Already up to date with main.");
  });

  it("keeps both versions when the same note changed in both copies", async () => {
    const { a, b } = await remoteAndTwoLibraries();
    await a.save([makeNote("shared")]);
    await a.sync();
    await b.sync();

    await a.save([
      { ...makeNote("shared"), markdown: "from a", updated: 1700000000100 },
    ]);
    await a.sync();
    await b.save([
      { ...makeNote("shared"), markdown: "from b", updated: 1700000000200 },
    ]);

    const result = await b.sync();
    expect(result.message).toContain("1 conflicting note kept as a copy");
    const shared = result.notes.find((note) => note.id === "shared");
    expect(shared?.markdown).toBe("from b");
    const copy = result.notes.find((note) => note.id !== "shared");
    expect(copy?.markdown).toBe("from a");
    expect(copy?.title).toBe("Note shared (conflict copy)");

    // The resolved merge reaches the other copy too.
    const back = await a.sync();
    expect(back.notes.map((note) => note.markdown).sort()).toEqual([
      "from a",
      "from b",
    ]);
  });

  it("records the last error and tests remotes", async () => {
    const { a } = await remoteAndTwoLibraries();
    const missing = { remote: "/nonexistent/notes.git", branch: "main" };
    await expect(a.testRemote(missing)).rejects.toThrow();
    await a.configure(missing);
    await a.save([makeNote("one")]);
    await expect(a.sync()).rejects.toThrow();
    expect((await a.syncStatus()).lastError).toBeTruthy();
  });

  it("tests a reachable remote without a branch", async () => {
    const remote = path.join(await makeTempDir(), "notes.git");
    execFileSync("git", ["init", "--bare", "-q", remote]);
    const library = createLibrary(await makeTempDir());
    const result = await library.testRemote({ remote, branch: "notes" });
    expect(result.branchExists).toBe(false);
  });
});

describe("automatic commits", () => {
  it("commits edits locally and sync pushes them", async () => {
    const remote = path.join(await makeTempDir(), "notes.git");
    execFileSync("git", ["init", "--bare", "-q", remote]);
    const library = createLibrary(await makeTempDir());
    expect((await library.getSyncSettings()).autoCommit).toBe(true);

    // Works before any remote is set.
    await library.save([makeNote("one")]);
    expect(await library.autoCommit()).toBe(1);
    expect(await library.autoCommit()).toBe(0);

    await library.configure({ remote, branch: "main", autoCommit: true });
    await library.save([makeNote("one"), makeNote("two")]);
    expect(await library.autoCommit()).toBe(1);
    // Committed but not pushed: both notes still wait for sync.
    expect((await library.syncStatus()).pending).toBe(2);
    expect((await library.syncStatus()).pendingIds.sort()).toEqual([
      "one",
      "two",
    ]);

    const before = await library.history();
    expect(before.map((entry) => [entry.subject, entry.synced])).toEqual([
      ['Add "Note two"', false],
      ['Add "Note one"', false],
    ]);
    expect(
      (await library.history({ noteId: "one" })).map((e) => e.subject),
    ).toEqual(['Add "Note one"']);

    const result = await library.sync();
    expect(result.message).toBe("Synced with main: 2 notes sent.");
    expect((await library.history()).every((entry) => entry.synced)).toBe(true);
    expect((await library.syncStatus()).pending).toBe(0);
    const log = execFileSync("git", ["log", "--format=%s", "main"], {
      cwd: remote,
      encoding: "utf8",
    });
    expect(log.trim().split("\n")).toEqual([
      'Add "Note two"',
      'Add "Note one"',
    ]);
  });

  it("does nothing when turned off", async () => {
    const library = createLibrary(await makeTempDir());
    await library.configure({ remote: "", branch: "main", autoCommit: false });
    await library.save([makeNote("one")]);
    expect(await library.autoCommit()).toBe(0);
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

  it("commits assets with their note and removes unused ones", async () => {
    const userData = await makeTempDir();
    const library = createLibrary(userData);
    await library.save([imageNote("one")]);
    expect(await library.autoCommit()).toBe(1);
    const repo = path.join(userData, "library");
    const tracked = () =>
      execFileSync("git", ["ls-files"], { cwd: repo, encoding: "utf8" })
        .trim()
        .split("\n");
    expect(tracked()).toEqual([`notes/assets/${asset}`, "notes/one.json"]);

    await library.save([makeNote("one")]);
    expect(await library.autoCommit()).toBe(1);
    expect(tracked()).toEqual(["notes/one.json"]);
    const log = execFileSync("git", ["log", "--format=%s"], {
      cwd: repo,
      encoding: "utf8",
    });
    expect(log.trim().split("\n")).toEqual([
      'Update "Note one"',
      'Add "Note one"',
    ]);
  });

  it("syncs images and keeps one the other copy removed but still uses", async () => {
    const remote = path.join(await makeTempDir(), "notes.git");
    execFileSync("git", ["init", "--bare", "-q", remote]);
    const a = createLibrary(await makeTempDir());
    const b = createLibrary(await makeTempDir());
    await a.configure({ remote, branch: "main" });
    await b.configure({ remote, branch: "main" });

    await a.save([imageNote("one")]);
    await a.sync();
    expect((await b.sync()).notes).toEqual([imageNote("one")]);

    // A drops the note (and its now unused image); B adds the image again.
    await a.save([]);
    await a.sync();
    await b.save([imageNote("one"), imageNote("two")]);
    await b.saveChanges({ upserts: [], removed: ["one"] });
    const merged = await b.sync();
    expect(merged.notes).toEqual([imageNote("two")]);
    expect((await a.sync()).notes).toEqual([imageNote("two")]);
  });
});

describe("commitMessage", () => {
  it("names the notes that changed", () => {
    expect(commitMessage([{ status: "M", title: "Plan" }])).toBe(
      'Update "Plan"',
    );
    expect(
      commitMessage([
        { status: "A", title: "One" },
        { status: "A", title: "Two" },
      ]),
    ).toBe('Add "One" and "Two"\n\n+ "One"\n+ "Two"');
    expect(
      commitMessage([
        { status: "A", title: "One" },
        { status: "D", title: "" },
        { status: "M", title: "Three" },
        { status: "M", title: null },
      ]).split("\n")[0],
    ).toBe('Update "One" and 2 more notes');
    expect(commitMessage([{ status: "M", title: null }])).toBe(
      "Update Nox library settings",
    );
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

    // Both count as notes for sync and commit messages.
    expect((await library.syncStatus()).pendingIds.sort()).toEqual([
      "canvas-1",
      "node-1",
    ]);
    expect(await library.autoCommit()).toBe(2);
    const log = execFileSync("git", ["log", "--format=%s"], {
      cwd: path.join(userData, "library"),
      encoding: "utf8",
    });
    expect(log.trim()).toBe('Add "Note canvas-1" and "Note node-1"');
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

describe("component library storage", () => {
  const meter = {
    name: "Meter",
    source: "export default (props) => <progress value={props.value} />;\n",
    json: '{\n  "name": "Meter",\n  "updated": 1\n}\n',
  };

  it("stores components as notes/components/<Name>/ files, apart from notes", async () => {
    const userData = await makeTempDir();
    const library = createLibrary(userData);
    await library.save([makeNote("one")]);
    await library.saveComponent(meter);
    const dir = path.join(userData, "library", "notes", "components", "Meter");
    expect(await fs.readFile(path.join(dir, "index.jsx"), "utf8")).toBe(
      meter.source,
    );
    expect(await fs.readFile(path.join(dir, "component.json"), "utf8")).toBe(
      meter.json,
    );
    expect(await library.loadComponents()).toEqual([meter]);
    // The components folder is not a note.
    expect((await library.load()).map((note) => note.id)).toEqual(["one"]);

    await library.removeComponent("Meter");
    expect(await library.loadComponents()).toEqual([]);
  });

  it("rejects names that aren't component names", async () => {
    const library = createLibrary(await makeTempDir());
    for (const name of ["../x", "meter", "Me/ter", ""])
      await expect(library.saveComponent({ ...meter, name })).rejects.toThrow(
        "Invalid component name.",
      );
    await expect(
      library.saveChanges({
        upserts: [{ ...makeNote("components"), kind: "interactive" }],
        removed: [],
      }),
    ).rejects.toThrow("Invalid note ID.");
  });

  it("syncs components with Git, newest edit winning a conflict", async () => {
    const remote = path.join(await makeTempDir(), "notes.git");
    execFileSync("git", ["init", "--bare", "-q", remote]);
    const a = createLibrary(await makeTempDir());
    const b = createLibrary(await makeTempDir());
    await a.configure({ remote, branch: "main" });
    await b.configure({ remote, branch: "main" });

    await a.saveComponent(meter);
    await a.sync();
    await b.sync();
    expect(await b.loadComponents()).toEqual([meter]);

    await a.saveComponent({
      ...meter,
      source: "// a\n",
      json: '{\n  "name": "Meter",\n  "updated": 5\n}\n',
    });
    await a.sync();
    await b.saveComponent({
      ...meter,
      source: "// b\n",
      json: '{\n  "name": "Meter",\n  "updated": 9\n}\n',
    });
    await b.sync();
    expect((await b.loadComponents())[0].source).toBe("// b\n");
    await a.sync();
    expect((await a.loadComponents())[0].source).toBe("// b\n");
  });
});
