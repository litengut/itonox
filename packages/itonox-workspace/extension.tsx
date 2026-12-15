import { defineExtension, points } from "@itonox/core/extensions";
import "./augment";
import { markdownKind } from "./kind";

/** The content area around a note, and Markdown notes. */
export const workspaceExtension = defineExtension({
  id: "workspace",
  name: "Workspace",
  locked: true,
  activate(ext) {
    ext.contribute(points.noteKinds, markdownKind);
  },
});
