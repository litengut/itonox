import {
  CompletionContext,
  autocompletion,
  type Completion,
} from "@codemirror/autocomplete";
import { markdown } from "@codemirror/lang-markdown";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { GFM } from "@lezer/markdown";
import { afterEach, describe, expect, it } from "vitest";

import {
  completions,
  noteSyntax,
  renderNote,
  resolveNote,
  type LinkTarget,
} from "./syntax";

const lang = markdown({ extensions: [GFM, noteSyntax] });

function create(doc: string, cursor = doc.length) {
  const state = EditorState.create({
    doc,
    extensions: [lang],
    selection: { anchor: cursor },
  });
  ensureSyntaxTree(state, state.doc.length, 5000);
  return state;
}

function nodes(doc: string) {
  const out: [string, string][] = [];
  ensureSyntaxTree(create(doc), doc.length)!.iterate({
    enter: (n) => {
      out.push([n.name, doc.slice(n.from, n.to)]);
    },
  });
  return out;
}

describe("noteSyntax parser", () => {
  it("parses wiki links, with and without alias", () => {
    expect(nodes("see [[My Note]] now")).toContainEqual([
      "WikiLink",
      "[[My Note]]",
    ]);
    expect(nodes("[[My Note|alias]]")).toContainEqual([
      "WikiLink",
      "[[My Note|alias]]",
    ]);
  });

  it("parses highlight", () => {
    expect(nodes("a ==marked== b")).toContainEqual(["Highlight", "==marked=="]);
  });

  it("rejects malformed markup", () => {
    for (const doc of [
      "[[]]",
      "[[a\nb]]",
      "[[a]b]]",
      "====",
      "== a",
      "a == b",
      "[[open",
    ]) {
      const names = nodes(doc).map(([name]) => name);
      expect(names, doc).not.toContain("WikiLink");
      expect(names, doc).not.toContain("Highlight");
    }
  });

  it("does not parse inside code", () => {
    for (const doc of [
      "`[[a]] ==b==`",
      "```\n[[a]] ==b==\n```",
      "    [[a]] ==b==",
    ]) {
      const names = nodes(doc).map(([name]) => name);
      expect(names, doc).not.toContain("WikiLink");
      expect(names, doc).not.toContain("Highlight");
    }
  });

  it("still parses ordinary links and GFM", () => {
    const names = nodes("[a](b) ~~s~~ - [ ] t").map(([name]) => name);
    expect(names).toContain("Link");
    expect(names).toContain("Strikethrough");
    expect(nodes("[x] [[y]]")).toContainEqual(["WikiLink", "[[y]]"]);
  });
});

describe("renderNote", () => {
  const render = (text: string) => {
    const div = document.createElement("div");
    div.innerHTML = renderNote(text);
    return div;
  };

  it("renders wiki links as note buttons", () => {
    const button = render("go [[Some Note|there]]").querySelector("button")!;
    expect(button.getAttribute("type")).toBe("button");
    expect(button.dataset.note).toBe("Some Note");
    expect(button.textContent).toBe("there");
    expect(render("[[Plain]]").querySelector("button")!.textContent).toBe(
      "Plain",
    );
  });

  it("renders highlight as mark", () => {
    expect(render("a ==b *c*== d").querySelector("mark em")!.textContent).toBe(
      "c",
    );
    expect(nodes("a ==b *c*== d")).toContainEqual(["Emphasis", "*c*"]);
  });

  it("escapes markup inside wiki links and highlights", () => {
    const div = render("[[<img src=x onerror=alert(1)>]] ==<b>x</b>==");
    expect(div.querySelector("img")).toBeNull();
    expect(div.querySelector("b")).toBeNull();
    expect(div.querySelector("button")!.dataset.note).toBe(
      "<img src=x onerror=alert(1)>",
    );
  });

  it("does not render markup inside code", () => {
    const div = render("`[[a]]` ==b== \n\n```\n[[c]]\n```");
    expect(div.querySelectorAll("button")).toHaveLength(0);
    expect(div.querySelector("code")!.textContent).toBe("[[a]]");
    expect(div.querySelector("mark")!.textContent).toBe("b");
  });

  it("sanitizes raw HTML and dangerous links", () => {
    const div = render(
      '<script>alert(1)</script><div onclick="x()">hi</div>\n\n[bad](javascript:alert(1)) [ok](https://e.com) ![alt](https://e.com/i.png)',
    );
    expect(div.querySelector("script")).toBeNull();
    expect(div.querySelector("[onclick]")).toBeNull();
    expect(div.innerHTML).not.toContain("javascript:");
    const ok = div.querySelector("a[href='https://e.com']")!;
    expect(ok.getAttribute("target")).toBe("_blank");
    expect(ok.getAttribute("rel")).toBe("noreferrer");
    expect(div.querySelector("img")).toBeNull();
    expect(div.textContent).toContain("alt");
  });

  it("renders GFM tables and task lists", () => {
    const div = render("| a | b |\n| - | - |\n| 1 | 2 |\n\n- [x] done");
    expect(div.querySelector("table")).not.toBeNull();
    expect(div.querySelector("input[type=checkbox]")).not.toBeNull();
  });
});

describe("resolveNote", () => {
  const notes: LinkTarget[] = [
    { id: "1", title: "  Alpha ", kind: "note" },
    { id: "2", title: "beta", kind: "canvas" },
  ];
  it("matches case- and whitespace-insensitively", () => {
    expect(resolveNote(notes, "alpha")?.id).toBe("1");
    expect(resolveNote(notes, " BETA ")?.id).toBe("2");
    expect(resolveNote(notes, "gamma")).toBeUndefined();
  });
});

describe("completions", () => {
  const notes: LinkTarget[] = [
    { id: "1", title: "Alpha", kind: "note" },
    { id: "2", title: "Beta", kind: "canvas" },
    { id: "3", title: "   ", kind: "note" },
    { id: "4", title: "bad|title", kind: "note" },
    { id: "5", title: "bad]title", kind: "note" },
  ];
  const source = completions(() => notes);
  const complete = (doc: string, pos = doc.length) =>
    source(new CompletionContext(create(doc, pos), pos, false)) as {
      from: number;
      options: readonly Completion[];
    } | null;

  const views: EditorView[] = [];
  afterEach(() => {
    views.splice(0).forEach((view) => view.destroy());
  });
  function apply(doc: string, label: string, pos = doc.length) {
    const view = new EditorView({
      state: EditorState.create({
        doc,
        extensions: [lang, autocompletion()],
        selection: { anchor: pos },
      }),
      parent: document.body,
    });
    views.push(view);
    ensureSyntaxTree(view.state, doc.length, 5000);
    const result = complete(doc, pos)!;
    const option = result.options.find((o) => o.label === label)!;
    expect(typeof option.apply).toBe("function");
    (option.apply as Function)(view, option, result.from, pos);
    const { head } = view.state.selection.main;
    const text = view.state.doc.toString();
    return text.slice(0, head) + "|" + text.slice(head);
  }

  it("returns nothing in plain text", () => {
    expect(complete("hello")).toBeNull();
    expect(complete("a / b")).toBeNull();
  });

  it("offers block commands after a slash at line start", () => {
    const result = complete("/hea")!;
    expect(result.from).toBe(1);
    expect(result.options.map((o) => o.label)).toContain("Heading 1");
    expect(complete("  /")!.from).toBe(3);
    expect(complete("text\n/")!.from).toBe(6);
  });

  it("replaces the slash with the block snippet", () => {
    expect(apply("/hea", "Heading 2")).toBe("## |");
    expect(apply("x\n/bul", "Bullet list")).toBe("x\n- |");
    expect(apply("/", "Task list")).toBe("- [ ] |");
  });

  it("inserts a code block snippet", () => {
    const out = apply("/code", "Code block");
    expect(out.replace("|", "")).toBe("```language\n\n```\n");
  });

  it("offers valid note titles inside [[", () => {
    const result = complete("see [[Al")!;
    expect(result.from).toBe(6);
    expect(result.options.map((o) => o.label)).toEqual(["Alpha", "Beta"]);
    expect(result.options[1].detail).toBe("canvas");
    expect(complete("[[a|b")).toBeNull();
    expect(complete("[[done]] x")).toBeNull();
  });

  it("completes a wiki link and reuses closing brackets", () => {
    expect(apply("see [[Al", "Alpha")).toBe("see [[Alpha]]|");
    expect(apply("see [[Al]] x", "Alpha", 8)).toBe("see [[Alpha]]| x");
    expect(apply("see [[Al] x", "Alpha", 8)).toBe("see [[Alpha]]| x");
  });

  it("does not complete inside code", () => {
    expect(complete("`[[Al`", 5)).toBeNull();
    expect(complete("```\n[[Al")).toBeNull();
    expect(complete("```\n/")).toBeNull();
    expect(complete("    /")).toBeNull();
  });
});
