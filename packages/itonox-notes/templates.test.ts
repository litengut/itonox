import { describe, expect, it } from "vitest";
import { newNote, type Note } from "./notes";
import { readTags, withTags } from "@itonox/properties/model";
import { isTemplate, noteFromTemplate, setTemplate } from "./templates";

const template: Note = withTags(
  {
    ...newNote("markdown", "Meeting"),
    markdown:
      '# {{title}}\n\nCreated {{created}}\n\n```solid id="agenda"\n<Agenda items={3} />\n```\n',
    blocks: { agenda: { done: [1, 2] } },
    properties: { template: true, "p-rating": 3, summary: "Weekly sync", "ai-fingerprint": "x", "state/count": "json:3" },
  },
  ["work"],
);

describe("templates", () => {
  it("are notes with the template property", () => {
    expect(isTemplate(template)).toBe(true);
    const plain = newNote("markdown", "Plain");
    expect(isTemplate(withTags(plain, ["work"]))).toBe(false);
    expect(isTemplate(plain)).toBe(false);
    expect(setTemplate(plain, true).properties?.template).toBe(true);
    expect(isTemplate(setTemplate(setTemplate(plain, true), false))).toBe(
      false,
    );
  });

  it("copy the content into a new note, without the template property or state", () => {
    const created = noteFromTemplate(template);
    expect(created.id).not.toBe(template.id);
    expect(created.kind).toBe("markdown");
    expect(created.title).toBe("Untitled note");
    // Property references are copied as written: they read the new note's values.
    expect(created.markdown).toBe(template.markdown);
    expect(readTags(created)).toEqual(["work"]);
    // Property values are the new note's defaults, as a copy.
    expect(created.properties?.["p-rating"]).toBe(3);
    expect(created.properties).not.toBe(template.properties);
    expect(created.blocks).toBeUndefined();
    expect(created.properties).toEqual({ "p-rating": 3, tags: ["work"] });
    expect(created.updated).toBeGreaterThanOrEqual(template.updated);
  });

  it("is a copy: later edits to the template don't reach the note", () => {
    const canvas: Note = {
      ...newNote("canvas", "Board"),
      elements: [
        { id: "e1", type: "rectangle" },
      ] as unknown as Note["elements"],
    };
    const created = noteFromTemplate(canvas, "My board");
    expect(created.title).toBe("My board");
    expect(readTags(created)).toEqual([]);
    expect(created.elements).toEqual(canvas.elements);
    expect(created.elements).not.toBe(canvas.elements);
    (canvas.elements[0] as unknown as { id: string }).id = "changed";
    expect((created.elements[0] as unknown as { id: string }).id).toBe("e1");
  });

  it("copy an interactive note's code and settings, not its state", () => {
    const interactive: Note = {
      ...newNote("interactive", "Tracker"),
      interactive: {
        source: "export default () => <Tracker />;",
        meta: { description: "Tracks", permissions: ["notes:write"] },
        state: { count: 3 },
        assets: ["logo.png"],
      },
    };
    expect(noteFromTemplate(interactive).interactive).toEqual({
      source: "export default () => <Tracker />;",
      meta: { description: "Tracks", permissions: ["notes:write"] },
    });
  });
});
