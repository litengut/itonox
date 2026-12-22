import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { findSolidFences } from "@nox/interactive/blocks/fence";
import { fencesField } from "./blocks";

test("the field always holds what a full parse finds, through random edits", () => {
  let seed = 11;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const pieces = ["```solid\n", "```\n", "~~~solid id=\"a\"\n", "text ", "\n", "{{solid:a <Box />}}", "solid", "- ", "> ", "x"];
  let state = EditorState.create({ doc: "", extensions: [fencesField] });
  for (let step = 0; step < 1500; step++) {
    const length = state.doc.length;
    const from = Math.floor(random() * (length + 1));
    const to = Math.min(length, from + (random() < 0.4 ? Math.floor(random() * 12) : 0));
    const insert = random() < 0.8 ? pieces[Math.floor(random() * pieces.length)]! : "";
    state = state.update({ changes: { from, to, insert } }).state;
    expect(state.field(fencesField)).toEqual(findSolidFences(state.doc.toString()));
  }
});

test("a note without blocks keeps the same empty list while it is edited", () => {
  let state = EditorState.create({ doc: "Plain solid text.", extensions: [fencesField] });
  const empty = state.field(fencesField);
  expect(empty).toEqual([]);
  state = state.update({ changes: { from: 0, insert: "More " } }).state;
  expect(state.field(fencesField)).toBe(empty);
  state = state.update({ changes: { from: 0, insert: '```solid\n<Box />\n```\n' } }).state;
  expect(state.field(fencesField)).toHaveLength(1);
  state = state.update({ changes: { from: 0, to: state.doc.length, insert: "" } }).state;
  expect(state.field(fencesField)).toEqual([]);
});
