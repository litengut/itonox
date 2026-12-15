import type { InteractiveData, InteractivePermission } from "./types";

declare module "@itonox/core/notes/types" {
  interface NoteKinds {
    interactive: InteractiveData;
  }
}

declare module "@itonox/core/properties/types" {
  interface PropertyTypes {
    "interactive:permissions": InteractivePermission[];
  }
}
