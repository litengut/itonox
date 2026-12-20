import { FileText } from "lucide";
import type { NoteKindSpec } from "@itonox/core/notes";
import { parseMarkdownData } from "./markdown/data";

/** The Markdown note kind. */
export const markdownDataKind: Omit<NoteKindSpec<"markdown">, "view"> = {
  kind: "markdown",
  label: "Markdown",
  untitled: "Untitled note",
  icon: FileText,
  create: () => ({ text: "" }),
  parse: parseMarkdownData,
  text: (data) => data.text,
  isEmpty: (data) => !data.text.trim(),
};
