/** @jsxImportSource @solidjs/web */
import type { NoteKindSpec } from "@itonox/core/notes";
import { NoteView } from "./NoteView";
import { markdownDataKind } from "./dataKind";

export const markdownKind: NoteKindSpec<"markdown"> = {
  ...markdownDataKind,
  view: (props) => <NoteView active={props.active} />,
};
