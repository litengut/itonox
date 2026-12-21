import { publishingExtension } from "@nox/ext-publishing/extension";
import { checkExtensions } from "@nox/core/extensions";
import { workbenchExtension } from "@nox/store/workbench";
import { propertyTypesExtension } from "@nox/property-types";
import { appSettingsExtension } from "./settings/builtinSections";
import { queryExtension } from "@nox/query/extension";
import { workspaceExtension } from "@nox/workspace/extension";
import { canvasExtension } from "@nox/canvas/extension";
import { sidebarExtension } from "@nox/sidebar/extension";
import { interactiveExtension } from "@nox/interactive/extension";
import { agentExtension } from "@nox/agent/extension";
import { gitExtension } from "@nox/ext-git/extension";
import { graphExtension } from "@nox/ext-graph/extension";
import { instagramExtension } from "@nox/ext-instagram/extension";
import { mapExtension } from "@nox/ext-map/extension";
import { oneNoteExtension } from "@nox/ext-onenote/extension";
import { pdfExtension } from "@nox/ext-pdf/extension";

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

declare module "@nox/core/register" {
  interface Register {
    extensions: typeof extensions;
  }
}
