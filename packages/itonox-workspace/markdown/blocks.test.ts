import { afterEach, beforeAll, expect, test, vi } from "vitest";
import {
  deleteCharBackward,
  selectCharBackward,
  undo,
} from "@codemirror/commands";
import { CompletionContext } from "@codemirror/autocomplete";
import { EditorView } from "@codemirror/view";
import {
  inlineComponent,
  findSolidFences,
  solidFence,
} from "@itonox/interactive/blocks/fence";
import type { PropertySource } from "@itonox/interactive/properties";
import { createAppStore } from "@itonox/store/store";
import { BlockManager, type Host } from "./blockManager";
import {
  editingBlock,
  openBlock,
  blockByKey,
  fencesField,
  insertSolidBlock,
  insertComponent,
  runBlockAtCursor,
  solidBlocks,
  solidCompletions,
} from "./blocks";
import { createEditor } from "./editor";
import { focus } from "./live";
import { renderPreview } from "./syntax";

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

const properties: PropertySource = {
  list: () => [],
  resolve: () => undefined,
  get: () => undefined,
  values: () => ({}),
  subscribe: () => () => {},
  set: () => {},
};

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function mount(text: string, source = false) {
  const mounted: Host[] = [];
  const disposed: string[] = [];
  const manager = new BlockManager({
    app: createAppStore({ extensions: [] }),
    noteId: "note",
    properties,
    actions: { edit() {}, copy() {}, duplicate() {}, remove() {} },
    onHeight() {},
    onErrors() {},
    mount: (host) => {
      mounted.push(host);
      return () => disposed.push(host.key);
    },
  });
  const layer = document.createElement("div");
  const blocks = solidBlocks(manager, layer, () => true);
  const parent = document.createElement("div");
  document.body.append(parent);
  const editor = createEditor(parent, {
    text,
    source,
    save: () => {},
    openNote: () => {},
    notes: () => [],
    toolbar: () => {},
    extensions: blocks.base,
    live: blocks.live,
    sourceMode: blocks.source,
    keys: [{ key: "Mod-Enter", run: runBlockAtCursor(manager) }],
  });
  cleanups.push(() => {
    editor.view.destroy();
    manager.dispose();
    parent.remove();
  });
  return { editor, manager, mounted, disposed, layer };
}

const note = (block: string) =>
  `# Budget\n\nSome text.\n\n${block}\n\nMore text.`;

test("Live mode replaces a block's code with a slot for its output", () => {
  const { editor, manager } = mount(
    note(solidFence("<Meter value={3} />", "meter")),
  );
  const slot = editor.view.contentDOM.querySelector<HTMLElement>(
    '[data-solid-slot="meter"]',
  );
  expect(slot).not.toBeNull();
  expect(editor.view.contentDOM.textContent).not.toContain("<Meter");
  expect(manager.hosts.get("meter")?.runSource()).toBe("<Meter value={3} />");
});

test("Source mode shows the code and no slot, and keeps the block", () => {
  const { editor, manager, mounted } = mount(
    note(solidFence("<Meter value={3} />", "meter")),
    true,
  );
  expect(editor.view.contentDOM.querySelector("[data-solid-slot]")).toBeNull();
  expect(editor.view.contentDOM.textContent).toContain("<Meter value={3} />");
  editor.setSource(false);
  expect(
    editor.view.contentDOM.querySelector("[data-solid-slot]"),
  ).not.toBeNull();
  // Switching modes kept the same block host.
  expect(mounted).toHaveLength(1);
  expect(manager.hosts.get("meter")).toBe(mounted[0]);
});

test("returning from Source preserves the sandbox document", () => {
  const { editor, manager, layer } = mount(
    note(solidFence("<Meter />", "meter")),
  );
  manager.layout(editor.view.contentDOM, layer);
  const frame = document.createElement("iframe");
  manager.hosts.get("meter")!.el.append(frame);
  const original = frame.contentDocument;
  expect(original).not.toBeNull();
  editor.setSource(true);
  editor.setSource(false);
  expect(frame.contentDocument === original).toBe(true);
});

test("editing the Markdown around a block keeps it running untouched", () => {
  const { editor, manager, mounted, disposed } = mount(
    note(solidFence("<Meter value={3} />", "meter")),
  );
  const host = manager.hosts.get("meter")!;
  const runSource = host.runSource;
  editor.view.dispatch({ changes: { from: 0, insert: "Intro paragraph\n\n" } });
  editor.view.dispatch({
    changes: { from: editor.view.state.doc.length, insert: "\n\nAppendix" },
  });
  expect(manager.hosts.get("meter")).toBe(host);
  expect(runSource()).toBe("<Meter value={3} />");
  expect(mounted).toHaveLength(1);
  expect(disposed).toEqual([]);
});

test("the block being edited keeps its last code until it runs", () => {
  const { editor, manager } = mount(
    note(solidFence("<Meter value={3} />", "meter")),
  );
  const host = manager.hosts.get("meter")!;
  const fence = blockByKey(editor.view.state, "meter")!;
  // jsdom sends no focus events: set the editor's focus state directly.
  editor.view.dispatch({
    selection: { anchor: fence.codeFrom },
    effects: [focus.of(true), openBlock.of("meter")],
  });
  const at = editor.view.state.doc.toString().indexOf("3");
  editor.view.dispatch({
    changes: { from: at, to: at + 1, insert: "7" },
    selection: { anchor: at + 1 },
  });
  expect(host.docSource()).toBe("<Meter value={7} />");
  expect(host.runSource()).toBe("<Meter value={3} />");

  // Cmd/Ctrl+Enter runs the new code.
  runBlockAtCursor(manager)(editor.view);
  expect(host.runSource()).toBe("<Meter value={7} />");

  // Running unchanged code reloads it.
  const reload = host.reload();
  runBlockAtCursor(manager)(editor.view);
  expect(host.reload()).toBe(reload + 1);
});

test("Live opens a block's code only when asked, and closes it once the cursor leaves", () => {
  const text = note(solidFence("<Meter value={3} />", "meter"));
  const { editor } = mount(text);
  const fence = blockByKey(editor.view.state, "meter")!;
  // A click or the cursor moving onto the block doesn't open it.
  editor.view.dispatch({
    selection: { anchor: fence.codeFrom },
    effects: focus.of(true),
  });
  expect(editingBlock(editor.view.state)).toBeUndefined();
  expect(editor.view.dom.querySelector(".md-solid-slot")).not.toBeNull();
  // The Edit button or Cmd-click opens it.
  editor.view.dispatch({ effects: openBlock.of("meter") });
  expect(editingBlock(editor.view.state)?.key).toBe("meter");
  // Moving inside keeps it open; leaving closes it.
  editor.view.dispatch({ selection: { anchor: fence.codeFrom + 2 } });
  expect(editingBlock(editor.view.state)?.key).toBe("meter");
  editor.view.dispatch({ selection: { anchor: 0 } });
  expect(editingBlock(editor.view.state)).toBeUndefined();
  // Source mode still follows the cursor.
  editor.view.dispatch({ selection: { anchor: fence.codeFrom } });
  expect(editingBlock(editor.view.state, false)?.key).toBe("meter");
});

test("removing a block disposes it; blocks are keyed by id", () => {
  const two = `${solidFence("<A />", "a")}\n\n${solidFence("<B />", "b")}`;
  const { editor, manager, disposed } = mount(note(two));
  expect([...manager.hosts.keys()]).toEqual(["a", "b"]);
  const a = blockByKey(editor.view.state, "a")!;
  editor.view.dispatch({ changes: { from: a.from, to: a.to + 2 } });
  expect([...manager.hosts.keys()]).toEqual(["b"]);
  expect(disposed).toEqual(["a"]);
});

test("inserting a block puts the cursor in its code", () => {
  const { editor } = mount("Text");
  editor.view.dispatch({ selection: { anchor: 4 } });
  insertSolidBlock(editor.view);
  const [fence] = editor.view.state.field(fencesField);
  expect(fence.id).toMatch(/^b/);
  expect(editor.view.state.doc.toString()).toMatch(
    /^Text\n\n```solid id="b[a-z0-9]+"\n\n```$/,
  );
  expect(editor.view.state.selection.main.head).toBe(fence.codeFrom);
  // A new block opens, so its code shows in Live mode.
  expect(editingBlock(editor.view.state)?.key).toBe(fence.key);
});

test("the preview renders blocks as slots and property references as spans", () => {
  const html = renderPreview(
    `Hello {{title}} \`{{code}}\`\n\n${solidFence(
      "<A />",
      "a",
    )}\n\n\`\`\`jsx\n<B />\n\`\`\``,
  );
  expect(html).toContain('data-solid-slot="a"');
  expect(html).toContain('data-prop="title"');
  expect(html).not.toContain('data-prop="code"');
  expect(html).toContain("&lt;B /&gt;");
  expect(html).not.toContain("&lt;A /&gt;");
});

test("a component replaces only the command and selects and deletes as one character", () => {
  const { editor } = mount("Start /Meter end");
  const { view } = editor;
  insertComponent(view, "<Meter value={3} />", { from: 6, to: 12 });
  const [item] = view.state.field(fencesField);
  const token = inlineComponent("<Meter value={3} />", item.id);
  expect(view.state.doc.toString()).toBe("Start " + token + " end");
  expect(view.contentDOM.querySelector("span[data-solid-slot]")).not.toBeNull();
  expect(view.state.selection.main.head).toBe(item.to);
  selectCharBackward(view);
  const { from, to } = view.state.selection.main;
  expect(view.state.sliceDoc(from, to)).toBe(token);
  view.dispatch({ selection: { anchor: to } });
  deleteCharBackward(view);
  expect(view.state.doc.toString()).toBe("Start  end");
  undo(view);
  expect(view.state.doc.toString()).toBe("Start " + token + " end");
});

test("pasting prose gives a copied component independent state and preserves a cut id", () => {
  const token = inlineComponent("<Meter />", "meter");
  const text = "Before " + token + " after";
  const { editor } = mount(text);
  const { view } = editor;
  const paste = () =>
    view.state
      .facet(EditorView.clipboardInputFilter)
      .reduce((value, filter) => filter(value, view.state), text);
  const copy = paste();
  expect(copy).not.toEqual(text);
  expect(copy).toBe(
    "Before " +
      inlineComponent("<Meter />", findSolidFences(copy)[0].id) +
      " after",
  );
  view.dispatch({ changes: { from: 0, to: text.length } });
  expect(paste()).toBe(text);
});

test("inline previews stay in paragraphs and code examples stay inert", () => {
  const token = inlineComponent("<Meter />", "meter");
  const text = "First " + token + token + " last. `" + token + "`";
  expect(findSolidFences(text).map((item) => item.key)).toEqual([
    "meter",
    "meter@1",
  ]);
  const article = document.createElement("article");
  article.innerHTML = renderPreview(text);
  expect(article.querySelectorAll("p > span[data-solid-slot]")).toHaveLength(2);
  expect(article.querySelector("code")?.textContent).toBe(token);
});

test("property completions follow the names in the Solid signal pair", async () => {
  const complete = solidCompletions(properties);
  const options = async (suffix: string) => {
    const code =
      'const [score, change] = itonox.useProperty("rating");\n' + suffix;
    const { editor } = mount(solidFence(code, "stars"), true);
    const state = editor.view.state;
    const pos = state.doc.toString().indexOf(code) + code.length;
    const result = await complete(new CompletionContext(state, pos, false));
    return result?.options.map((option) => option.label);
  };
  expect(await options("score.")).toEqual(["shared", "previewing"]);
  expect(await options("change.pr")).toEqual(["preview", "commit", "cancel"]);
  expect(await options("setProperty.")).toEqual([
    "preview",
    "commit",
    "cancel",
  ]);
  expect(await options("setCount.")).toBeUndefined();
});
