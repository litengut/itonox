import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRoot } from "solid-js";
import type { Note } from "@nox/core/notes";
import type { Property, PropertyOption } from "@nox/core/properties";
import { testNote } from "@nox/core/testing";
import { readTags } from "@nox/query/tags";
import { tagOptionsOf } from "../src/tags";
import { createTagState, type TagHost } from "../src/tagState";

const note = (id: string, tags: string[]) =>
  testNote(id, { kind: "markdown", properties: { tags } });

function tagsProperty(options: PropertyOption[]): Property {
  return {
    id: "tags",
    name: "Tags",
    key: "tags",
    type: { id: "multi-select", options, open: true },
    render: () => () => null,
    access: "editable",
    owner: "core",
  };
}

/** A tag state over a few notes whose changes land in `notes` and `property` straight away. */
function setup(initial: Note[], options: PropertyOption[] = []) {
  let notes = initial;
  let property = tagsProperty(options);
  let filter = "";
  const host: TagHost = {
    notes: () => notes,
    latestNotes: () => notes,
    catalog: { get: (id) => (id === "tags" ? { property } : undefined) },
    commit: vi.fn((next: Note[]) => {
      notes = next;
    }),
    update: vi.fn((id: string, change: (item: Note) => Note) => {
      notes = notes.map((item) => (item.id === id ? change(item) : item));
    }),
    ask: vi.fn(),
    saveProperty: vi.fn((next: Property) => {
      property = next;
    }),
    persistProperties: vi.fn(),
    filter: () => filter,
    setFilter: (value) => {
      filter = value;
    },
  };
  const tags = createRoot(() => createTagState(host));
  return {
    tags,
    host,
    notes: () => notes,
    options: () => tagOptionsOf(property),
    filter: () => filter,
    setFilter: (value: string) => {
      filter = value;
    },
  };
}

beforeEach(() => vi.clearAllMocks());

describe("renameTagTo", () => {
  it("renames the tag on every note and moves its option with its look", () => {
    const state = setup(
      [note("a", ["work", "home"]), note("b", ["Work"]), note("c", ["home"])],
      [{ id: "work", name: "work", look: { color: "red-500", icon: "Flag" } }],
    );

    expect(state.tags.renameTagTo("work", "job")).toBe("job");

    expect(state.notes().map((item) => readTags(item))).toEqual([["job", "home"], ["job"], ["home"]]);
    // Only the notes that carry the tag are written, with a new modified time.
    expect(state.notes()[2]!.properties.modified).toBe(0);
    expect(state.notes()[0]!.properties.modified).toBeGreaterThan(0);
    expect(state.options()).toEqual([
      { id: "job", name: "job", look: { color: "red-500", icon: "Flag" } },
    ]);
  });

  it("refuses a name another tag has, leaving notes and options alone", () => {
    const state = setup([note("a", ["work"]), note("b", ["home"])]);

    expect(() => state.tags.renameTagTo("work", "Home")).toThrow("A tag named “home” already exists.");
    expect(state.host.commit).not.toHaveBeenCalled();
    expect(state.host.saveProperty).not.toHaveBeenCalled();
  });

  it("refuses an unknown tag, several names and an empty one", () => {
    const state = setup([note("a", ["work"])]);

    expect(() => state.tags.renameTagTo("play", "fun")).toThrow("No tag named “play”.");
    expect(() => state.tags.renameTagTo("work", "a, b")).toThrow("Enter one tag name.");
    expect(() => state.tags.renameTagTo("work", " ")).toThrow("Enter a tag name.");
  });

  it("does nothing when only the case differs from the stored name", () => {
    const state = setup([note("a", ["work"])]);
    expect(state.tags.renameTagTo("WORK", "Work")).toBe("work");
    expect(state.host.commit).not.toHaveBeenCalled();
  });

  it("follows the rename in the hidden tags, the editing tag and the filter", () => {
    const state = setup([note("a", ["work"])]);
    state.tags.loadHidden(["work", "home"]);
    state.tags.setEditingTag("work");
    state.setFilter("#work");

    state.tags.renameTagTo("work", "job");

    expect(state.tags.latestHiddenOverviewTags()).toEqual(["job", "home"]);
    expect(state.host.persistProperties).toHaveBeenCalledOnce();
    expect(state.tags.editingTag()).toBe("job");
    expect(state.filter()).toBe("#job");
  });
});

describe("deleteTag", () => {
  it("asks first, naming the notes it will change", () => {
    const state = setup([note("a", ["work"]), note("b", ["work"])]);
    state.tags.deleteTag("work");

    const form = vi.mocked(state.host.ask).mock.calls[0]![0];
    expect(form).toMatchObject({ title: "Delete tag", destructive: true });
    expect(form.detail).toContain("2 notes");
    expect(state.host.commit).not.toHaveBeenCalled();
  });

  it("removes the tag from its notes and the sidebar, and clears what showed it", () => {
    const untouched = note("b", ["home"]);
    const state = setup(
      [note("a", ["work", "home"]), untouched],
      [{ id: "work", name: "work" }],
    );
    state.tags.setEditingTag("work");
    state.setFilter("#work");

    state.tags.deleteTag("work");
    vi.mocked(state.host.ask).mock.calls[0]![0].confirm("");

    expect(state.notes().map((item) => readTags(item))).toEqual([["home"], ["home"]]);
    expect(state.notes()[1]).toBe(untouched);
    expect(state.options()).toEqual([]);
    expect(state.tags.editingTag()).toBeNull();
    expect(state.filter()).toBe("");
  });

  it("keeps an unrelated filter and editing tag", () => {
    const state = setup([note("a", ["work"])]);
    state.tags.setEditingTag("home");
    state.setFilter("#home");

    state.tags.deleteTag("work");
    vi.mocked(state.host.ask).mock.calls[0]![0].confirm("");

    expect(state.tags.editingTag()).toBe("home");
    expect(state.filter()).toBe("#home");
  });
});

describe("adding and tagging", () => {
  it("adds a tag option once", () => {
    const state = setup([note("a", ["work"])]);
    state.tags.addTag("play");
    expect(state.options().map((option) => option.name)).toEqual(["play"]);
    expect(() => state.tags.addTag("Work")).toThrow("This tag already exists.");
    expect(() => state.tags.addTag("")).toThrow("Enter a tag name.");
  });

  it("tags and toggles a note without duplicating or losing other tags", () => {
    const state = setup([note("a", ["work"])]);

    state.tags.tagNote("a", "work");
    expect(readTags(state.notes()[0]!)).toEqual(["work"]);
    state.tags.tagNote("a", "home");
    expect(readTags(state.notes()[0]!)).toEqual(["work", "home"]);
    state.tags.toggleTag("a", "WORK");
    expect(readTags(state.notes()[0]!)).toEqual(["home"]);
    state.tags.toggleTag("a", "work");
    expect(readTags(state.notes()[0]!)).toEqual(["home", "work"]);
  });

  it("asks for a name and renames through the form", () => {
    const state = setup([note("a", ["work"])]);
    const renamed = vi.fn();
    state.tags.renameTag("work", renamed);

    vi.mocked(state.host.ask).mock.calls[0]![0].confirm("job");
    expect(renamed).toHaveBeenCalledWith("job");
    expect(readTags(state.notes()[0]!)).toEqual(["job"]);
  });
});
