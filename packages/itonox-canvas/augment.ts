import type { CanvasData } from "./data";

declare module "@itonox/core/notes/types" {
  interface NoteKinds {
    canvas: CanvasData;
  }
}

declare module "@itonox/core/commands/types" {
  interface ContextKeys {
    /** Keyboard focus is inside an Excalidraw canvas. */
    canvasFocused: boolean;
  }
}
