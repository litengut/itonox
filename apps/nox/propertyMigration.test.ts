import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { createLibrary } from "@itonox/library";
import { newNote } from "@itonox/notes";
import { legacyAdapter } from "@itonox/tags/properties/legacy";
import { builtIns, readTags } from "@itonox/tags/properties/model";

test("backup, resume and reload property migrations for every storage format", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "itonox-properties-"));
  try {
    const library = createLibrary(root);
    const notes = (["interactive", "markdown", "canvas"] as const).map((kind) => ({
      ...newNote(kind, kind),
      tags: ["work", "stage:done"],
    }));
    const settings = { categories: [], hiddenOverviewTags: ["work"] };
    await fs.mkdir(path.join(root, "library", "notes"), { recursive: true });
    await fs.writeFile(path.join(root, "library", "notes", "tags.json"), JSON.stringify(settings));
    expect(JSON.parse((await library.loadPropertyConfig())!)).toEqual(settings);
    await library.save(notes);
    const adapter = legacyAdapter(builtIns);
    const migration = notes.map((note) => ({
      ...note,
      properties: adapter.importTags(note).properties,
    }));
    const config = { ...settings, version: 2 as const, definitions: adapter.definitions() };
    await library.migrateProperties({ config, notes: migration });
    const backups = path.join(root, "property-backups");
    const [folder] = await fs.readdir(backups);
    const original = path.join(backups, folder!);
    expect(JSON.parse(await fs.readFile(path.join(original, "tags.json"), "utf8"))).toEqual(
      settings,
    );
    for (const note of notes) {
      const file =
        note.kind === "interactive" ? path.join(note.id, "node.json") : note.id + ".json";
      const before = JSON.parse(await fs.readFile(path.join(original, file), "utf8"));
      expect(before.tags).toEqual(note.tags);
    }
    await library.migrateProperties({ config, notes: migration });
    const loaded = await library.load();
    expect(loaded).toHaveLength(3);
    expect(JSON.parse((await library.loadPropertyConfig())!)).toEqual(config);
    for (const note of loaded) {
      expect(note).not.toHaveProperty("tags");
      expect(readTags(note)).toEqual(["work"]);
      expect(note.properties?.["data:stage"]).toEqual(["value:done"]);
      const source = notes.find((n) => n.id === note.id)!;
      expect(note.updated).toEqual(source.updated);
      expect(note.interactive?.source).toEqual(source.interactive?.source);
    }
  } finally {
    await fs.rm(root, { force: true, recursive: true });
  }
});

test("upgrades v1 tag values once and preserves typed selections and other fields", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "itonox-v1-"));
  try {
    const library = createLibrary(root);
    const note = {
      ...newNote("markdown", "Plan"),
      properties: {
        tags: ["work", "project:alpha", "project:beta", "stage:done"],
        project: ["a"],
        stage: "open",
        score: 0,
      },
    };
    await library.save([note]);
    const adapter = legacyAdapter([
      ...builtIns,
      { id: "project", key: "project", name: "Project", type: "multi-select",
        options: [{ id: "a", name: "Alpha" }] },
      { id: "stage", key: "stage", name: "Stage", type: "select",
        options: [{ id: "open", name: "Open" }, { id: "done", name: "Done" }] },
    ]);
    const file = path.join(root, "library", "notes", "properties.json");
    const settings = { categories: [], hiddenOverviewTags: [] };
    await fs.writeFile(file, JSON.stringify({ ...settings, version: 1, definitions: adapter.definitions() }));
    expect(adapter.importTags(note)).toBe(note);
    const converted = adapter.importTags(note, true);
    expect(note.properties.project).toEqual(["a"]);
    expect(converted.properties).toEqual({
      tags: ["work", "stage:done"], project: ["a", "value:beta"], stage: "open", score: 0,
    });
    const migration = {
      config: { ...settings, version: 2 as const, definitions: adapter.definitions() },
      notes: [{ ...converted, previousProperties: note.properties }],
    };
    await library.migrateProperties(migration);
    await library.migrateProperties(migration);
    expect(await library.load()).toEqual([converted]);
    expect(JSON.parse((await library.loadPropertyConfig())!)).toEqual(migration.config);
  } finally {
    await fs.rm(root, { force: true, recursive: true });
  }
});
