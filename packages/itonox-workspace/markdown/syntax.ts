import {
  type Completion,
  type CompletionSource,
  snippetCompletion,
} from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import type { MarkdownConfig } from "@lezer/markdown";
import { findSolidFences } from "@itonox/interactive/blocks/fence";
import { createMarkdownRenderer } from "@itonox/ui/Markdown";
import { table } from "./format";

const wiki = /^\[\[([^\[\]\n|]+)(?:\|([^\[\]\n]+))?\]\]/;
const highlight = /^==([^=\n][^\n]*?)==/;

// Both renderers recognize the same two extensions, only in inline prose.
export const noteSyntax: MarkdownConfig = {
  defineNodes: ["WikiLink", "Highlight"],
  parseInline: [
    {
      name: "NoteMarkup",
      before: "Link",
      parse(cx, char, pos) {
        if ((char !== 91 && char !== 61) || cx.char(pos + 1) !== char)
          return -1;
        const link = char === 91;
        const match = (link ? wiki : highlight).exec(cx.slice(pos, cx.end));
        if (!match) return -1;
        const end = pos + match[0].length;
        return cx.addElement(
          link
            ? cx.elt("WikiLink", pos, end)
            : cx.elt(
                "Highlight",
                pos,
                end,
                cx.parser.parseInline(match[1], pos + 2),
              ),
        );
      },
    },
  ],
};

export const renderNote = createMarkdownRenderer({
  extensions: [
    {
      name: "noteMarkup",
      level: "inline",
      start: (src) => src.search(/\[\[|==/),
      tokenizer(src) {
        const link = wiki.exec(src);
        if (link)
          return {
            type: "noteMarkup",
            raw: link[0],
            text: link[2] ?? link[1],
            title: link[1],
          };
        const mark = highlight.exec(src);
        if (mark)
          return {
            type: "noteMarkup",
            raw: mark[0],
            tokens: this.lexer.inlineTokens(mark[1].replaceAll("<", "&lt;")),
          };
      },
      renderer(token) {
        if (token.tokens)
          return `<mark>${this.parser.parseInline(token.tokens)}</mark>`;
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.note = token.title;
        button.textContent = token.text;
        return button.outerHTML;
      },
    },
    {
      // `{{name}}`: filled with the property's value after rendering.
      name: "propertyRef",
      level: "inline",
      start: (src) => src.indexOf("{{"),
      tokenizer(src) {
        const match = /^\{\{\s*([A-Za-z_][\w.-]*)\s*\}\}/.exec(src);
        if (match)
          return { type: "propertyRef", raw: match[0], name: match[1] };
      },
      renderer(token) {
        const span = document.createElement("span");
        span.className = "md-prop";
        span.dataset.prop = token.name;
        span.textContent = token.raw;
        return span.outerHTML;
      },
    },
  ],
});

const escapeAttribute = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/**
 * Preview HTML of a note: `solid` blocks become empty slots
 * (`data-solid-slot`) that the running blocks are placed over.
 */
export function renderPreview(markdown: string) {
  const fences = findSolidFences(markdown);
  if (!fences.length) return renderNote(markdown);
  let text = "";
  let at = 0;
  for (const fence of fences) {
    text += markdown.slice(at, fence.from);
    text += fence.inline
      ? `<span class="md-solid-slot" style="display:inline-block;vertical-align:middle;max-width:100%" data-solid-slot="${escapeAttribute(
          fence.key,
        )}"></span>`
      : `\n<div class="md-solid-slot" data-solid-slot="${escapeAttribute(
          fence.key,
        )}"></div>\n`;
    at = fence.to;
  }
  return renderNote(text + markdown.slice(at));
}

export type LinkTarget = { id: string; title: string; kind: string };

export function resolveNote(notes: readonly LinkTarget[], title: string) {
  const name = title.trim().toLowerCase();
  return notes.find((note) => note.title.trim().toLowerCase() === name);
}

const blocks = [
  ["Heading 1", "# "],
  ["Heading 2", "## "],
  ["Heading 3", "### "],
  ["Bullet list", "- "],
  ["Numbered list", "1. "],
  ["Task list", "- [ ] "],
  ["Quote", "> "],
  ["Code block", "```${language}\n${}\n```\n"],
  ["Divider", "\n---\n"],
  ["Table", table.replace("Column 1", "${Column 1}") + "\n"],
].map(([label, text]) => snippetCompletion(text, { label, type: "keyword" }));

export function completions(
  notes: () => readonly LinkTarget[],
  slashCommands: () => readonly Completion[] = () => [],
): CompletionSource {
  return (context) => {
    const { state, pos } = context;
    const line = state.doc.lineAt(pos);
    const before = line.text.slice(0, pos - line.from);
    const slash = /(?:^|\s)\/([\w ]*)$/.exec(before);
    const link = /\[\[([^\[\]|]*)$/.exec(before);
    if (!slash && !link) return null;
    for (
      let node = syntaxTree(state).resolveInner(pos, -1);
      node.parent;
      node = node.parent
    ) {
      if (/^(FencedCode|CodeBlock|InlineCode)$/.test(node.name)) return null;
    }
    if (slash) {
      const options = before.trimStart().startsWith("/")
        ? [...blocks, ...slashCommands()]
        : slashCommands().filter((option) => option.type === "class");
      if (!options.length) return null;
      return {
        from: pos - slash[1].length,
        options: options.map((option) => ({
          ...option,
          apply(view, completion, from, to) {
            if (typeof option.apply === "function")
              option.apply(view, completion, from - 1, to);
          },
        })),
      };
    }
    return {
      from: pos - link![1].length,
      validFor: /^[^\[\]\n|]*$/,
      options: notes()
        .filter((note) => note.title.trim() && !/[\[\]|\n]/.test(note.title))
        .map((note) => ({
          label: note.title,
          detail: note.kind,
          type: "text",
          apply(view, _, from, to) {
            const closing =
              /^\]{1,2}/.exec(view.state.sliceDoc(to, to + 2))?.[0] ?? "";
            const insert = note.title + "]]";
            view.dispatch({
              changes: { from, to: to + closing.length, insert },
              selection: { anchor: from + insert.length },
              userEvent: "input.complete",
            });
          },
        })),
    };
  };
}
