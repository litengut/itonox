import { syntaxTree } from "@codemirror/language";
import {
  StateEffect,
  StateField,
  type EditorState,
  type Range,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { renderNote } from "./syntax";
import {
  createImageEmbedElement,
  createInstagramEmbedElement,
  parseImageEmbed,
  parseInstagramEmbed,
  type ImageEmbedData,
  type InstagramEmbedData,
} from "./instagramEmbed";

class TaskBox extends WidgetType {
  constructor(readonly checked: boolean) {
    super();
  }
  eq(other: TaskBox) {
    return this.checked === other.checked;
  }

  toDOM(view: EditorView) {
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = this.checked;
    input.className = "md-check";
    input.setAttribute(
      "aria-label",
      this.checked ? "Mark incomplete" : "Mark complete",
    );
    input.title = "Toggle task (Cmd/Ctrl+Enter)";
    input.onmousedown = (e) => e.preventDefault();
    input.onchange = () => {
      const from = view.posAtDOM(input) + 1;
      view.dispatch({
        changes: { from, to: from + 1, insert: input.checked ? "x" : " " },
        userEvent: "input.task",
      });
    };
    return input;
  }
}

class TablePreview extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  eq(other: TablePreview) {
    return this.text === other.text;
  }

  toDOM(view: EditorView) {
    const el = document.createElement("div");
    el.className = "md-table markdown-content";
    el.title = "Click to edit table";
    el.innerHTML = renderNote(this.text);
    el.onmousedown = (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      const row = (event.target as Element).closest("tr")?.rowIndex ?? 0;
      const line = view.state.doc.lineAt(view.posAtDOM(el)).number;
      const anchor = view.state.doc.line(
        Math.min(view.state.doc.lines, line + (row ? row + 1 : 0)),
      ).from;
      view.dispatch({ selection: { anchor } });
      view.focus();
    };
    return el;
  }
}

class InstagramEmbedWidget extends WidgetType {
  constructor(
    readonly raw: string,
    readonly embed: InstagramEmbedData,
  ) {
    super();
  }
  eq(other: InstagramEmbedWidget) {
    return this.raw === other.raw;
  }
  ignoreEvent() {
    return true;
  }
  toDOM(view: EditorView) {
    const el = createInstagramEmbedElement(this.embed, {
      onEdit: () => {
        const pos = view.posAtDOM(el);
        view.dispatch({ selection: { anchor: pos } });
        view.focus();
      },
    });
    return el;
  }
}

class ImageEmbedWidget extends WidgetType {
  constructor(
    readonly raw: string,
    readonly embed: ImageEmbedData,
  ) {
    super();
  }
  eq(other: ImageEmbedWidget) {
    return this.raw === other.raw;
  }
  ignoreEvent() {
    return true;
  }
  toDOM(view: EditorView) {
    const el = createImageEmbedElement(this.embed, {
      onEdit: () => {
        const pos = view.posAtDOM(el);
        view.dispatch({ selection: { anchor: pos } });
        view.focus();
      },
    });
    return el;
  }
}

function touches(state: EditorState, from: number, to: number) {
  const selection = state.selection.main;
  return from <= selection.to && to >= selection.from;
}

// Multi-line replacements must be supplied before CodeMirror computes its viewport.
function tables(state: EditorState) {
  const ranges: Range<Decoration>[] = [];
  syntaxTree(state).iterate({
    enter({ name, from, to, node }) {
      if (name === "Document") return;
      if (name === "Table") {
        const widget = new TablePreview(state.sliceDoc(from, to));
        ranges.push(
          Decoration.replace({ widget, block: true }).range(from, to),
        );
      } else if (name === "FencedCode") {
        const info = node.getChild("CodeInfo");
        const lang = info ? state.sliceDoc(info.from, info.to).trim() : "";
        if (lang === "instagram") {
          const textNode = node.getChild("CodeText");
          const body = textNode ? state.sliceDoc(textNode.from, textNode.to) : "";
          const embed = parseInstagramEmbed(body);
          if (embed) {
            const widget = new InstagramEmbedWidget(state.sliceDoc(from, to), embed);
            ranges.push(
              Decoration.replace({ widget, block: true }).range(from, to),
            );
          }
        } else if (lang === "image") {
          const textNode = node.getChild("CodeText");
          const body = textNode ? state.sliceDoc(textNode.from, textNode.to) : "";
          const embed = parseImageEmbed(body);
          if (embed) {
            const widget = new ImageEmbedWidget(state.sliceDoc(from, to), embed);
            ranges.push(
              Decoration.replace({ widget, block: true }).range(from, to),
            );
          }
        }
      }
      return false;
    },
  });
  return Decoration.set(ranges);
}

/** Sets `focused` (CodeMirror sends it on focus changes). */
export const focus = StateEffect.define<boolean>();
/** Whether the editor has focus, as state (so decorations can depend on it). */
export const focused = StateField.define({
  create: () => false,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(focus)) value = effect.value;
    return value;
  },
});

// Cache table ranges across cursor movements. Only the table being edited
// needs to reveal its Markdown, even in a long document with many tables.
const tableField = StateField.define<DecorationSet>({
  create: tables,
  update(value, tr) {
    return tr.docChanged || syntaxTree(tr.startState) !== syntaxTree(tr.state)
      ? tables(tr.state)
      : value;
  },
  provide: (field) =>
    EditorView.decorations.compute([field, focused, "selection"], (state) => {
      const all = state.field(field);
      if (!state.field(focused) || !all.size) return all;
      const { from, to } = state.selection.main;
      return all.update({
        filterFrom: from,
        filterTo: to,
        filter: (a, b) => !touches(state, a, b),
      });
    }),
});

const inline: Record<string, string> = {
  Emphasis: "italic",
  StrongEmphasis: "bold",
  Strikethrough: "strike",
  InlineCode: "code",
};

function decorate(view: EditorView) {
  const { state } = view;
  const { doc } = state;
  const ranges: Range<Decoration>[] = [];
  const mark = (
    from: number,
    to: number,
    name: string,
    attributes?: Record<string, string>,
  ) => {
    if (to > from)
      ranges.push(
        Decoration.mark({ class: "md-" + name, attributes }).range(from, to),
      );
  };
  const line = (at: number, name: string) =>
    ranges.push(
      Decoration.line({ class: "md-" + name }).range(doc.lineAt(at).from),
    );
  const editing = (from: number, to: number) =>
    view.hasFocus && touches(state, from, to);
  const marker = (from: number, to: number, show: boolean) => {
    if (show) mark(from, to, "syntax");
    else if (to > from && doc.lineAt(from).to >= to)
      ranges.push(Decoration.replace({}).range(from, to));
  };

  for (const visible of view.visibleRanges) {
    syntaxTree(state).iterate({
      ...visible,
      enter({ name, from, to, node }) {
        const active = editing(from, to);
        if (inline[name]) {
          mark(from, to, inline[name]);
        } else if (
          name === "EmphasisMark" ||
          name === "StrikethroughMark" ||
          (name === "CodeMark" && node.parent?.name === "InlineCode")
        ) {
          marker(from, to, editing(node.parent!.from, node.parent!.to));
        } else if (/^(ATX|Setext)Heading/.test(name)) {
          line(from, "h" + name.at(-1));
          for (const hash of node.getChildren("HeaderMark")) {
            marker(
              hash.from,
              hash.to +
                (hash.from === from &&
                doc.sliceString(hash.to, hash.to + 1) === " "
                  ? 1
                  : 0),
              active,
            );
          }
        } else if (name === "Highlight" || name === "WikiLink") {
          const link = name === "WikiLink";
          const text = doc.sliceString(from + 2, to - 2);
          const title = text.split("|")[0];
          const alias = link && text.includes("|") ? title.length + 1 : 0;
          marker(from, from + 2 + alias, active);
          marker(to - 2, to, active);
          mark(
            from,
            to,
            link ? "link" : "highlight",
            link
              ? {
                  "data-note": title,
                  title: "Cmd/Ctrl-click to open " + title,
                }
              : undefined,
          );
        } else if (name === "Link" || name === "Autolink") {
          const url = node.getChild("URL");
          if (!url) return;
          const href = doc.sliceString(url.from, url.to);
          const end = node.getChildren("LinkMark")[1];
          if (end) {
            marker(from, from + 1, active);
            marker(end.from, to, active);
          }
          mark(from, to, "link", {
            "data-href": href,
            title: "Cmd/Ctrl-click to open " + href,
          });
        } else if (name === "QuoteMark") {
          line(from, "quote");
          marker(from, to, editing(doc.lineAt(from).from, doc.lineAt(from).to));
        } else if (name === "ListMark") {
          const task = node.nextSibling?.name === "Task";
          const show = editing(from, to + 1);
          if (task) marker(from, to + 1, show);
          else if (to === from + 1 && !show) mark(from, to, "bullet");
          else mark(from, to, "syntax");
        } else if (name === "TaskMarker" && !active) {
          const checked = doc.sliceString(from + 1, from + 2) !== " ";
          ranges.push(
            Decoration.replace({ widget: new TaskBox(checked) }).range(
              from,
              to,
            ),
          );
          if (checked) mark(to + 1, node.parent!.to, "done");
        } else if (name === "HorizontalRule" && !active) {
          line(from, "rule");
          marker(from, to, false);
        } else if (
          name === "FencedCode" ||
          name === "CodeBlock" ||
          name === "Table"
        ) {
          const start = doc.lineAt(from).number,
            end = doc.lineAt(to).number;
          const last = Math.min(end, doc.lineAt(visible.to).number);
          for (
            let i = Math.max(start, doc.lineAt(visible.from).number);
            i <= last;
            i++
          ) {
            const at = doc.line(i).from;
            line(at, "pre");
            if (i === start) line(at, "pre-start");
            if (i === end) line(at, "pre-end");
          }
          if (name === "FencedCode") {
            for (const fence of node.getChildren("CodeMark"))
              marker(fence.from, fence.to, active);
          }
          return false;
        }
      },
    });
  }
  return Decoration.set(ranges, true);
}

const liveMarks = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = decorate(view);
    }
    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.selectionSet ||
        update.focusChanged ||
        update.viewportChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      ) {
        this.decorations = decorate(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

export const focusTracking = [
  focused,
  EditorView.focusChangeEffect.of((_, value) => focus.of(value)),
];

export function livePreview(openNote: (title: string) => void) {
  return [
    tableField,
    liveMarks,
    EditorView.domEventHandlers({
      mousedown(event) {
        if (!event.metaKey && !event.ctrlKey) return false;
        const link = (event.target as Element).closest<HTMLElement>(".md-link");
        if (!link) return false;
        const { note, href } = link.dataset;
        if (note) openNote(note);
        else if (href && /^https?:\/\//i.test(href))
          window.open(href, "_blank", "noopener,noreferrer");
        return true;
      },
    }),
  ];
}
