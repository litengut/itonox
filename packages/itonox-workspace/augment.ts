import type { MarkdownData } from "./markdown/data";

declare module "@itonox/core/notes/types" {
  interface NoteKinds {
    markdown: MarkdownData;
  }
}
