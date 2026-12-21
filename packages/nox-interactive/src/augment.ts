import type { InteractiveData, InteractivePermission } from "./types";

declare module "@nox/core/notes/types" {
  interface NoteKinds {
    interactive: InteractiveData;
  }
}

declare module "@nox/core/properties/types" {
  interface PropertyTypes {
    "interactive:permissions": InteractivePermission[];
  }
}
