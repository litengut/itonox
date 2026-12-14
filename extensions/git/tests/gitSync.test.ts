import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createLibrary as createBareLibrary } from "@itonox/library";
import type { Note } from "@itonox/notes";
import { commitMessage, createGitSync } from "../src/main/gitSync";

const tempDirs: string[] = [];

async function makeTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "itonox-git-"));
  tempDirs.push(dir);
  return dir;
}

/** A library with Git sync; `sync()` also returns the notes reloaded afterwards, as the app does. */
function createLibrary(userData: string) {
  const library = createBareLibrary(userData);
  const git = createGitSync(userData, library);
  return {
    ...library,
    ...git,
    async sync() {
      const result = await git.sync();
      return { ...result, notes: await library.load() };
    },
  };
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

describe("binary assets in Git", () => {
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

describe("interactive notes in Git", () => {
  it("counts interactive notes for sync and commit messages", async () => {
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
});

describe("component library", () => {
  const meter = {
    name: "Meter",
    source: "export default (props) => <progress value={props.value} />;\n",
    json: '{\n  "name": "Meter",\n  "updated": 1\n}\n',
  };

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
