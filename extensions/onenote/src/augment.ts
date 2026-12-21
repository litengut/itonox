import type { OneNoteLink } from "./link";

declare module "@nox/core/properties/types" {
  interface PropertyTypes {
    "onenote:link": OneNoteLink;
  }
}

declare module "@nox/core/commands/types" {
  interface ContextKeys {
    /** The open note is a canvas linked to OneNote. */
    onenoteLinked: boolean;
  }
}
