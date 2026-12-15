import { undo } from "@codemirror/commands";
import { afterEach, expect, test, vi } from "vitest";
import { isKind, noteModified } from "@itonox/core/notes";
import { testNote } from "@itonox/core/testing";
import { createEditor, withMarkdown } from "./editor";
import { toggleTask } from "./format";

const editors: ReturnType<typeof createEditor>[] = [];
function mount(text: string) {
  const save = vi.fn();
  const openNote = vi.fn();
  const editor = createEditor(document.body, {
    text,
    source: false,
    save,
    openNote,
    notes: () => [],
    toolbar: () => {},
  });
  editors.push(editor);
  return { ...editor, save, openNote };
}
afterEach(() => {
  for (const editor of editors.splice(0)) editor.view.destroy();
});

test("body edits preserve other property values and tags by reference", () => {
  const tags = ["work"];
  const note = testNote(
    "n1",
    {
      kind: "markdown",
      title: "Work",
      modified: 1,
      properties: { status: "opt-1", count: 2, tags },
    },
    { text: "Text" },
  );
  expect(withMarkdown(note, "Text")).toBe(note);
  const updated = withMarkdown(note, "Draft");
  expect(isKind(updated, "markdown") && updated.text).toBe("Draft");
  expect(noteModified(updated)).toBeGreaterThan(1);
  expect(updated.properties.status).toBe("opt-1");
  expect(updated.properties.count).toBe(2);
  expect(updated.properties.tags).toBe(tags);
});

test("edits and mode changes round-trip imported text including CRLF and frontmatter", () => {
  const input = "---\r\nstatus: done\r\n---\r\n\r\nLine";
  const { view, save, setSource, setText } = mount(input);
  view.dispatch({ changes: { from: view.state.doc.length, insert: "!" } });
  setText(input + "!");
  setSource(true);
  setSource(false);
  expect(save).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledWith(input + "!");
  expect(undo(view)).toBe(true);
  expect(save).toHaveBeenLastCalledWith(input);
});

test("an external edit maps the caret and undo through the change without an echo save", () => {
  const { view, save, setText } = mount("one");
  view.dispatch({
    changes: { from: 3, insert: "!" },
    selection: { anchor: 4 },
  });
  setText("zero\none!");
  expect(view.state.selection.main.head).toBe(9);
  expect(save).toHaveBeenCalledTimes(1);
  undo(view);
  expect(save).toHaveBeenLastCalledWith("zero\none");
});

test("clicking a task or using the keyboard changes only the checkbox", () => {
  const { view, save } = mount("- [ ] task\n- [x] done");
  view.dom.querySelector<HTMLInputElement>(".md-check")!.click();
  expect(save).toHaveBeenLastCalledWith("- [x] task\n- [x] done");
  expect(toggleTask(view)).toBe(true);
  expect(save).toHaveBeenLastCalledWith("- [ ] task\n- [x] done");
});

test("task-looking code remains literal", () => {
  const { view, save } = mount("```\n- [x] code\n```");
  view.dispatch({ selection: { anchor: 10 } });
  expect(toggleTask(view)).toBe(false);
  expect(view.dom.querySelector(".md-check")).toBeNull();
  expect(save).not.toHaveBeenCalled();
});

test("live view renders a table, emphasis and links without changing the source", () => {
  const text = "| A | B |\n| --- | --- |\n| x | y |\n\n**bold** [[Note|Here]]";
  const { view, setSource, openNote, save } = mount(text);
  expect(view.dom.querySelector("td")?.textContent).toBe("x");
  expect(view.dom.querySelector(".md-bold")?.textContent).toBe("bold");
  const link = view.dom.querySelector<HTMLElement>(".md-link")!;
  expect(link.textContent).toBe("Here");
  link.dispatchEvent(
    new MouseEvent("mousedown", { bubbles: true, ctrlKey: true }),
  );
  expect(openNote).toHaveBeenCalledWith("Note");
  setSource(true);
  expect(view.dom.querySelector("table")).toBeNull();
  expect(view.state.doc.toString()).toBe(text);
  expect(save).not.toHaveBeenCalled();
});
