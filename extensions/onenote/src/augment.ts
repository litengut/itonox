import type { OneNoteLink } from "./link";

declare module "@itonox/core/properties/types" {
  interface PropertyTypes {
    "onenote:link": OneNoteLink;
  }
}

declare module "@itonox/core/commands/types" {
  interface ContextKeys {
    /** The open note is a canvas linked to OneNote. */
    onenoteLinked: boolean;
  }
}
