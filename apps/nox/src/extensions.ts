import { publishingExtension } from "@itonox/ext-publishing/extension";
import { checkExtensions } from "@itonox/core/extensions";
import { workbenchExtension } from "@itonox/store/workbench";
import { propertyTypesExtension } from "@itonox/property-types";
import { appSettingsExtension } from "./settings/builtinSections";
import { queryExtension } from "@itonox/query/extension";
import { workspaceExtension } from "@itonox/workspace/extension";
import { canvasExtension } from "@itonox/canvas/extension";
import { sidebarExtension } from "@itonox/sidebar/extension";
import { interactiveExtension } from "@itonox/interactive/extension";
import { agentExtension } from "@itonox/agent/extension";
import { gitExtension } from "@itonox/ext-git/extension";
import { graphExtension } from "@itonox/ext-graph/extension";
import { instagramExtension } from "@itonox/ext-instagram/extension";
import { mapExtension } from "@itonox/ext-map/extension";
import { oneNoteExtension } from "@itonox/ext-onenote/extension";
import { pdfExtension } from "@itonox/ext-pdf/extension";

/**
 * Every extension the app installs, in activation order: the one place the
 * app names its features. The user turns the unlocked ones on and off in
 * Settings › Extensions. Type-checked: an extension's `requires` must come
 * earlier in this list.
 */
export const extensions = checkExtensions([
  workbenchExtension,
  propertyTypesExtension,
  appSettingsExtension,
  queryExtension,
  workspaceExtension,
  canvasExtension,
  interactiveExtension,
  publishingExtension,
  sidebarExtension,
  agentExtension,
  gitExtension,
  instagramExtension,
  mapExtension,
  graphExtension,
  oneNoteExtension,
  pdfExtension,
] as const);

declare module "@itonox/core/register" {
  interface Register {
    extensions: typeof extensions;
  }
}
