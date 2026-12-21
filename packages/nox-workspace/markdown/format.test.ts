import { markdown } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  EditorState,
  type StateCommand,
} from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { GFM } from "@lezer/markdown";
import { afterEach, describe, expect, it } from "vitest";

import { activeFormats, block, blockType, formats, table } from "./format";
import { noteSyntax } from "./syntax";

const lang = markdown({ extensions: [GFM, noteSyntax] });

/** `|` marks a cursor; `[` … `]` is not used so docs may contain brackets. Use `<` and `>` for a selection. */
function create(spec: string) {
  let anchor: number, head: number;
  const cursor = spec.indexOf("|");
  let doc: string;
  if (cursor >= 0) {
    doc = spec.slice(0, cursor) + spec.slice(cursor + 1);
    anchor = head = cursor;
  } else {
    anchor = spec.indexOf("<");
    doc = spec.replace("<", "");
    head = doc.indexOf(">");
    doc = doc.replace(">", "");
  }
  const state = EditorState.create({
    doc,
    extensions: [lang],
    selection: EditorSelection.single(anchor!, head!),
  });
  ensureSyntaxTree(state, state.doc.length, 5000);
  return state;
}

function show(state: EditorState) {
  const { from, to } = state.selection.main;
  const doc = state.doc.toString();
  return from === to
    ? doc.slice(0, from) + "|" + doc.slice(from)
    : doc.slice(0, from) + "<" + doc.slice(from, to) + ">" + doc.slice(to);
}

function run(command: StateCommand, spec: string) {
  let state = create(spec);
  const handled = command({
    state,
    dispatch: (tr) => {
      expect(tr.isUserEvent("input.format")).toBe(true);
      state = tr.state;
    },
  });
  expect(handled).toBe(true);
  return show(state);
}

const views: EditorView[] = [];
afterEach(() => {
  views.splice(0).forEach((view) => view.destroy());
});

function runView(command: (view: EditorView) => boolean, spec: string) {
  const view = new EditorView({ state: create(spec), parent: document.body });
  views.push(view);
  expect(command(view)).toBe(true);
  return show(view.state);
}

describe("inline formats", () => {
  it("wraps a selection and keeps the text selected", () => {
    expect(run(formats.bold, "a <word> b")).toBe("a **<word>** b");
    expect(run(formats.italic, "a <word> b")).toBe("a *<word>* b");
    expect(run(formats.strike, "a <word> b")).toBe("a ~~<word>~~ b");
    expect(run(formats.highlight, "a <word> b")).toBe("a ==<word>== b");
    expect(run(formats.code, "a <word> b")).toBe("a `<word>` b");
  });

  it("inserts an empty pair at a cursor", () => {
    expect(run(formats.bold, "a |b")).toBe("a **|**b");
  });

  it("keeps surrounding whitespace outside the markers", () => {
    expect(run(formats.bold, "a< word >b")).toBe("a **<word>** b");
  });

  it("toggles off when the cursor or selection is inside the format", () => {
    expect(run(formats.bold, "a **wo|rd** b")).toBe("a wo|rd b");
    expect(run(formats.bold, "a **<word>** b")).toBe("a <word> b");
    expect(run(formats.italic, "a *<word>* b")).toBe("a <word> b");
    expect(run(formats.strike, "a ~~w|ord~~ b")).toBe("a w|ord b");
    expect(run(formats.highlight, "a ==w|ord== b")).toBe("a w|ord b");
    expect(run(formats.code, "a `w|ord` b")).toBe("a w|ord b");
  });

  it("toggles off underscore emphasis using its own marker width", () => {
    expect(run(formats.bold, "a __w|ord__ b")).toBe("a w|ord b");
  });

  it("toggles off when the whole node including markers is selected", () => {
    expect(run(formats.bold, "a <**word**> b")).toBe("a <word> b");
  });

  it("uses a longer fence for inline code containing backticks", () => {
    expect(run(formats.code, "<a`b>")).toBe("``<a`b>``");
    expect(run(formats.code, "<a``b>")).toBe("```<a``b>```");
  });

  it("toggles off inline code with a multi-backtick fence", () => {
    expect(run(formats.code, "``a`|b``")).toBe("a`|b");
  });

  it("nests different formats", () => {
    expect(run(formats.italic, "**<word>**")).toBe("***<word>***");
  });
});

describe("blockType", () => {
  it.each([
    ["plain", "paragraph"],
    ["# H", "h1"],
    ["### H", "h3"],
    ["###### H", "h6"],
    ["####### H", "paragraph"],
    ["#H", "paragraph"],
    ["- a", "bullet"],
    ["* a", "bullet"],
    ["+ a", "bullet"],
    ["  - a", "bullet"],
    ["- [ ] a", "task"],
    ["- [x] a", "task"],
    ["1. a", "number"],
    ["2) a", "number"],
    ["> a", "quote"],
    [">a", "quote"],
  ])("%s → %s", (text, type) => expect(blockType(text)).toBe(type));
});

describe("block formats", () => {
  it("sets and clears headings", () => {
    expect(run(block("h2"), "ti|tle")).toBe("## ti|tle");
    expect(run(block("h2"), "## ti|tle")).toBe("ti|tle");
    expect(run(block("h1"), "### ti|tle")).toBe("# ti|tle");
    expect(run(block("paragraph"), "> ti|tle")).toBe("ti|tle");
  });

  it("converts between list kinds", () => {
    expect(run(formats.bullet, "it|em")).toBe("- it|em");
    expect(run(formats.task, "- it|em")).toBe("- [ ] it|em");
    expect(run(formats.number, "- [x] it|em")).toBe("1. it|em");
    expect(run(formats.bullet, "- it|em")).toBe("it|em");
    expect(run(formats.quote, "it|em")).toBe("> it|em");
  });

  it("applies to every selected line and numbers them", () => {
    expect(run(formats.number, "<a\nb\nc>")).toBe("1. <a\n2. b\n3. c>");
    expect(run(formats.bullet, "<- a\n- b>")).toBe("<a\nb>");
  });

  it("converts mixed lines instead of clearing", () => {
    expect(run(formats.bullet, "<- a\nb>")).toBe("<- a\n- b>");
  });

  it("ignores a final line that the selection only touches at its start", () => {
    expect(run(formats.bullet, "<a\n>b")).toBe("- <a\n>b");
  });

  it("keeps indentation", () => {
    expect(run(formats.bullet, "  - it|em")).toBe("  it|em");
    expect(run(formats.task, "  - it|em")).toBe("  - [ ] it|em");
  });

  it("handles empty lines", () => {
    expect(run(formats.bullet, "|")).toBe("- |");
  });
});

describe("insertions", () => {
  it("inserts a link and selects the label placeholder", () => {
    expect(runView(formats.link, "a |b")).toBe("a [<Link>](https://)b");
  });

  it("wraps the selection in a link and selects the URL", () => {
    expect(runView(formats.link, "a <site> b")).toBe("a [site](<https://>) b");
  });

  it("inserts wiki links", () => {
    expect(runView(formats.wiki, "a |")).toBe("a [[|]]");
    expect(runView(formats.wiki, "<Note>")).toBe("[[Note]]|");
  });

  it("inserts a fenced block around the selection on its own line", () => {
    expect(runView(formats.fence, "|")).toBe("```\n|\n```\n");
    expect(runView(formats.fence, "a <code>")).toBe("a \n```\n|code\n```\n");
  });

  it("inserts a table after the selection and selects the first header", () => {
    expect(runView(formats.table, "|")).toBe(
      table.replace("Column 1", "<Column 1>") + "\n",
    );
    expect(runView(formats.table, "<x>")).toBe(
      "x\n" + table.replace("Column 1", "<Column 1>") + "\n",
    );
  });

  it("inserts a rule separated from previous text", () => {
    expect(runView(formats.rule, "|")).toBe("---\n|");
    expect(runView(formats.rule, "text|")).toBe("text\n\n---\n|");
  });

  it("produced table parses as a GFM table", () => {
    const state = create(table + "|");
    const names: string[] = [];
    ensureSyntaxTree(state, state.doc.length)!.iterate({
      enter: (n) => {
        names.push(n.name);
      },
    });
    expect(names).toContain("Table");
  });
});

describe("activeFormats", () => {
  const active = (spec: string) => [...activeFormats(create(spec))].sort();

  it("reports block and inline formats at the cursor", () => {
    expect(active("plain|")).toEqual(["paragraph"]);
    expect(active("## a **b|** c")).toEqual(["bold", "h2"]);
    expect(active("- [ ] *==h|i==*")).toEqual(["highlight", "italic", "task"]);
    expect(active("> ~~a|~~ `b`")).toEqual(["quote", "strike"]);
    expect(active("1. `co|de`")).toEqual(["code", "number"]);
  });

  it("does not report inline formats outside the node", () => {
    expect(active("**b** |c")).toEqual(["paragraph"]);
  });
});
