import { createContext, useContext, type Accessor } from "solid-js";
import type { CoreServices } from "./extensions/services";
import type { Note, NoteId } from "./notes/types";
import type { Appearance } from "./register";

/**
 * What the note previews read from the app. The interactive sandbox has no
 * services and provides just these.
 */
export type PreviewApp = {
  notesById: Accessor<ReadonlyMap<NoteId, Note>>;
  appearance: Accessor<Appearance>;
  /** Shows the note, in a kept tab when `keep` is set; `element` scrolls the canvas to and selects it. */
  open: (id: NoteId, element?: string, keep?: boolean) => void;
};
export const PreviewContext = createContext<PreviewApp>();

export function usePreviewApp(): PreviewApp {
  return useContext(PreviewContext);
}

/** What the previews read, from the app's services. */
export function previewAppOf(
  services: Pick<CoreServices, "notes" | "ui" | "spaces">,
): PreviewApp {
  return {
    notesById: services.notes.byId,
    appearance: services.ui.appearance,
    open: (id, element, keep) =>
      services.spaces.open({ type: "note", id }, { focus: element, keep }),
  };
}
