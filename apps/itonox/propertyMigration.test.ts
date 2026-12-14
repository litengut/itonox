import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { createLibrary } from "./library";
import { newNote } from "./src/notes";
import { legacyAdapter } from "./src/properties/legacy";
import { builtIns, projectTags } from "./src/properties/model";

test("backup, resume and reload property migrations for every storage format", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "itonox-properties-"));
  try {
    const library = createLibrary(root);
    const notes = (["interactive", "markdown", "canvas"] as const).map((kind) => ({
      ...newNote(kind, kind),
      tags: ["work", "stage:done"],
    }));
    const settings = { categories: [], hiddenOverviewTags: ["work"] };
    await library.saveTags(settings);
    await library.save(notes);
    const adapter = legacyAdapter(builtIns);
    const migration = notes.map((note) => ({
      ...note,
      properties: adapter.importTags(note).properties,
    }));
    const config = { ...settings, version: 1 as const, definitions: adapter.definitions() };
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
    expect(JSON.parse((await library.loadTags())!)).toEqual(config);
    for (const note of loaded) {
      expect(note.tags).toBeUndefined();
      expect(projectTags(note, config.definitions).tags).toEqual(["work", "stage:done"]);
      const source = notes.find((n) => n.id === note.id)!;
      expect(note.updated).toEqual(source.updated);
      expect(note.interactive?.source).toEqual(source.interactive?.source);
    }
  } finally {
    await fs.rm(root, { force: true, recursive: true });
  }
});
