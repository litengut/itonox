import { expect, test } from "vitest";
import { newNote } from "@itonox/notes";
import {
  defaultTagColor,
  loadTagColor,
  sidebarTags,
  tagColorName,
  tagForeground,
  tagPalette,
} from "@itonox/properties/sidebarModel";

const note = (tags: string[]) =>
  ({ ...newNote("markdown", "Note"), properties: { tags } });

test("offers every shade of every Tailwind color", () => {
  expect(tagPalette).toHaveLength(26 * 11);
  expect(tagPalette[0]).toBe("red-50");
  expect(tagPalette.at(-1)).toBe("taupe-950");
  expect(tagColorName("sky-500")).toBe("Sky 500");
});

test("loads current and legacy saved colors", () => {
  expect(loadTagColor("emerald-950")).toBe("emerald-950");
  expect(loadTagColor("Sky")).toBe("sky-500");
  expect(loadTagColor("chartreuse-500")).toBeUndefined();
  expect(loadTagColor(3)).toBeUndefined();
});

test("picks readable text for light and dark shades", () => {
  expect(tagForeground("yellow-100")).toBe("text-black");
  expect(tagForeground("blue-800")).toBe("text-white");
  expect(tagForeground("stone-500")).toBe("text-white");
  expect(tagForeground("sky-500")).toBe("text-black");
});

test("gives each tag a stable accent color unless one was chosen", () => {
  expect(defaultTagColor("Work")).toBe(defaultTagColor("work"));
  expect(defaultTagColor("work")).toMatch(/-500$/);
  const tags = sidebarTags(
    [note(["work", "home"])],
    [{ id: "home", name: "home", color: "stone-700", icon: "Tag" }],
  );
  expect(tags.find((item) => item.name === "work")?.color).toBe(
    defaultTagColor("work"),
  );
  expect(tags.find((item) => item.name === "home")?.color).toBe("stone-700");
});
