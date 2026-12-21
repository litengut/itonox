import type { MarkdownData } from "./markdown/data";

declare module "@nox/core/notes/types" {
  interface NoteKinds {
    markdown: MarkdownData;
  }
}
