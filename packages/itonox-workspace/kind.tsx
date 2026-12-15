/** @jsxImportSource @solidjs/web */
import { FileText } from "lucide";
import type { NoteKindSpec } from "@itonox/core/notes";
import { NoteView } from "./NoteView";
import { parseMarkdownData } from "./markdown/data";

/** The Markdown note kind. */
export const markdownKind: NoteKindSpec<"markdown"> = {
  kind: "markdown",
  label: "Markdown",
  untitled: "Untitled note",
  icon: FileText,
  create: () => ({ text: "" }),
  parse: parseMarkdownData,
  text: (data) => data.text,
  view: (props) => <NoteView active={props.active} />,
};
