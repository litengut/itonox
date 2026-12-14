import { describe, expect, it } from "vitest";
import { newNote, type Note } from "./notes";
import { isTemplate, noteFromTemplate } from "./templates";

const template: Note = {
  ...newNote("markdown", "Meeting"),
  markdown:
    '# {{title}}\n\nCreated {{created}}\n\n```solid id="agenda"\n<Agenda items={3} />\n```\n',
  tags: ["Template", "work"],
  blocks: { agenda: { done: [1, 2] } },
  ai: { fingerprint: "x", terms: "meeting" },
};

describe("templates", () => {
  it("are notes tagged template", () => {
    expect(isTemplate(template)).toBe(true);
    expect(isTemplate({ tags: ["work"] })).toBe(false);
    expect(isTemplate({})).toBe(false);
  });

  it("copy the content into a new note, without the template tag or state", () => {
    const created = noteFromTemplate(template);
    expect(created.id).not.toBe(template.id);
    expect(created.kind).toBe("markdown");
    expect(created.title).toBe("Untitled note");
    // Property references are copied as written: they read the new note's values.
    expect(created.markdown).toBe(template.markdown);
    expect(created.tags).toEqual(["work"]);
    expect(created.blocks).toBeUndefined();
    expect(created.ai).toBeUndefined();
    expect(created.updated).toBeGreaterThanOrEqual(template.updated);
  });

  it("is a copy: later edits to the template don't reach the note", () => {
    const canvas: Note = {
      ...newNote("canvas", "Board"),
      tags: ["template"],
      elements: [
        { id: "e1", type: "rectangle" },
      ] as unknown as Note["elements"],
    };
    const created = noteFromTemplate(canvas, "My board");
    expect(created.title).toBe("My board");
    expect(created.tags).toBeUndefined();
    expect(created.elements).toEqual(canvas.elements);
    expect(created.elements).not.toBe(canvas.elements);
    (canvas.elements[0] as unknown as { id: string }).id = "changed";
    expect((created.elements[0] as unknown as { id: string }).id).toBe("e1");
  });

  it("copy an interactive note's code and settings, not its state", () => {
    const interactive: Note = {
      ...newNote("interactive", "Tracker"),
      tags: ["template"],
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
