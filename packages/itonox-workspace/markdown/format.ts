import { syntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  type EditorState,
  type StateCommand,
} from "@codemirror/state";
import { startCompletion } from "@codemirror/autocomplete";
import type { Command } from "@codemirror/view";

const delimiters = {
  bold: ["StrongEmphasis", "**"],
  italic: ["Emphasis", "*"],
  strike: ["Strikethrough", "~~"],
  highlight: ["Highlight", "=="],
  code: ["InlineCode", "`"],
} as const;

type Inline = keyof typeof delimiters;

function enclosing(state: EditorState, name: string) {
  const { from, to } = state.selection.main;
  const tree = syntaxTree(state);
  for (
    let parent = tree.resolveInner(from, 1);
    parent.parent;
    parent = parent.parent
  ) {
    if (parent.name === name && parent.to >= to) return parent;
  }
  return null;
}

function inline(kind: Inline): StateCommand {
  return ({ state, dispatch }) => {
    const { from, to } = state.selection.main;
    const [name, marker] = delimiters[kind];
    const node = enclosing(state, name);
    if (node) {
      const start = node.from,
        end = node.to;
      const width =
        kind === "code" && node.firstChild
          ? node.firstChild.to - node.firstChild.from
          : marker.length;
      const map = (pos: number) =>
        Math.max(start, Math.min(end - width * 2, pos - width));
      dispatch(
        state.update({
          changes: [
            { from: start, to: start + width },
            { from: end - width, to: end },
          ],
          selection: EditorSelection.single(map(from), map(to)),
          userEvent: "input.format",
        }),
      );
      return true;
    }
    const value = state.sliceDoc(from, to);
    // Leave surrounding whitespace outside emphasis so Markdown recognizes it.
    const left = value.length - value.trimStart().length;
    const text = value.trim();
    const start = from + left;
    const end = start + text.length;
    const fence =
      kind === "code" && text.includes("`")
        ? "`".repeat(
            Math.max(...Array.from(text.matchAll(/`+/g), (m) => m[0].length)) +
              1,
          )
        : marker;
    const offset = start + fence.length;
    dispatch(
      state.update({
        changes: { from: start, to: end, insert: fence + text + fence },
        selection: EditorSelection.single(offset, offset + text.length),
        userEvent: "input.format",
        scrollIntoView: true,
      }),
    );
    return true;
  };
}

const prefix = /^(\s*)(#{1,6}\s+|[-+*]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+|>\s?)/;

export function blockType(text: string) {
  const marker = prefix.exec(text)?.[2];
  if (!marker) return "paragraph";
  if (marker.startsWith("#")) return "h" + marker.trim().length;
  if (marker.startsWith(">")) return "quote";
  if (/^\d/.test(marker)) return "number";
  return marker.includes("[") ? "task" : "bullet";
}

export function block(kind: string): StateCommand {
  return ({ state, dispatch }) => {
    const { from, to } = state.selection.main;
    const first = state.doc.lineAt(from);
    const last = state.doc.lineAt(Math.max(from, to - 1));
    const lines = Array.from(
      { length: last.number - first.number + 1 },
      (_, i) => state.doc.line(first.number + i),
    );
    const clear = lines.every((line) => blockType(line.text) === kind);
    const changes = state.changes(
      lines.map((line, i) => {
        const start = line.from + line.text.search(/\S|$/);
        const old = prefix.exec(line.text)?.[2] ?? "";
        const insert = clear
          ? ""
          : kind === "number"
          ? `${i + 1}. `
          : kind === "task"
          ? "- [ ] "
          : kind === "bullet"
          ? "- "
          : kind === "quote"
          ? "> "
          : /^h[1-6]$/.test(kind)
          ? "#".repeat(Number(kind[1])) + " "
          : "";
        return { from: start, to: start + old.length, insert };
      }),
    );
    dispatch(
      state.update({
        changes,
        selection: EditorSelection.single(
          changes.mapPos(from, 1),
          changes.mapPos(to, 1),
        ),
        userEvent: "input.format",
        scrollIntoView: true,
      }),
    );
    return true;
  };
}

export const toggleTask: StateCommand = ({ state, dispatch }) => {
  const { head } = state.selection.main;
  const line = state.doc.lineAt(head);
  const marker = /^\s*[-+*]\s+\[([ xX])\]/.exec(line.text);
  if (!marker) return false;
  const from = line.from + marker[0].length - 2;
  if (syntaxTree(state).resolveInner(from).name !== "TaskMarker") return false;
  dispatch(
    state.update({
      changes: { from, to: from + 1, insert: marker[1] === " " ? "x" : " " },
      userEvent: "input.task",
    }),
  );
  return true;
};

export const table = "| Column 1 | Column 2 |\n| --- | --- |\n|   |   |";

function insert(kind: "link" | "wiki" | "fence" | "table" | "rule"): Command {
  return (view) => {
    const { state } = view;
    const { to } = state.selection.main;
    const from =
      kind === "table" || kind === "rule" ? to : state.selection.main.from;
    const selected = state.sliceDoc(from, to);
    let text: string, anchor: number, head: number;
    if (kind === "link") {
      const label = selected || "Link";
      text = `[${label}](https://)`;
      anchor = from + (selected ? label.length + 3 : 1);
      head = anchor + (selected ? 8 : label.length);
    } else if (kind === "wiki") {
      text = `[[${selected}]]`;
      anchor = head = from + (selected ? text.length : 2);
    } else {
      const before =
        kind === "rule" && from
          ? "\n\n"
          : state.doc.lineAt(from).from === from
          ? ""
          : "\n";
      const content =
        kind === "table"
          ? table
          : kind === "rule"
          ? "---"
          : "```\n" + selected + "\n```";
      text = before + content + "\n";
      anchor = from + before.length + (kind === "table" ? 2 : 4);
      head = anchor + (kind === "table" ? 8 : 0);
    }
    view.dispatch({
      changes: { from, to, insert: text },
      selection: { anchor, head },
      userEvent: "input.format",
      scrollIntoView: true,
    });
    if (kind === "wiki" && !selected) startCompletion(view);
    return true;
  };
}

export const formats = {
  bold: inline("bold"),
  italic: inline("italic"),
  strike: inline("strike"),
  highlight: inline("highlight"),
  code: inline("code"),
  link: insert("link"),
  wiki: insert("wiki"),
  bullet: block("bullet"),
  number: block("number"),
  task: block("task"),
  quote: block("quote"),
  fence: insert("fence"),
  table: insert("table"),
  rule: insert("rule"),
};

export const shortcuts: Partial<Record<keyof typeof formats, string>> = {
  bold: "B",
  italic: "I",
  strike: "Shift+X",
  highlight: "Shift+H",
  link: "Shift+K",
  code: "E",
  number: "Shift+7",
  bullet: "Shift+8",
  task: "Shift+9",
};

const formatNodes = new Map<string, string>([
  ...Object.entries(delimiters).map(([kind, [name]]) => [name, kind] as const),
  ["Link", "link"],
  ["WikiLink", "wiki"],
  ["FencedCode", "fence"],
  ["Table", "table"],
] as const);

export function activeFormats(state: EditorState) {
  const { from, to, head } = state.selection.main;
  const active = new Set([blockType(state.doc.lineAt(head).text)]);
  for (
    let node = syntaxTree(state).resolveInner(from, 1);
    node.parent;
    node = node.parent
  ) {
    const kind = formatNodes.get(node.name);
    if (kind && node.to >= to) active.add(kind);
  }
  return active;
}
