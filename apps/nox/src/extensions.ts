import type { Extension } from "@itonox/core/extensions";
import { appSettingsExtension } from "./settings/builtinSections";
import { canvasExtension } from "@itonox/canvas/extension";
import { sidebarExtension } from "@itonox/sidebar/extension";
import { interactiveExtension } from "@itonox/interactive/extension";
import { gitExtension } from "@itonox/ext-git/extension";
import { oneNoteExtension } from "@itonox/ext-onenote/extension";
import { pdfExtension } from "@itonox/ext-pdf/extension";

/**
 * The built-in extensions, in the order they activate. The user turns them
 * on and off in Settings › Extensions. This file is the one place the app
 * names them.
 */
export const builtinExtensions: readonly Extension[] = [
  appSettingsExtension,
  canvasExtension,
  interactiveExtension,
  sidebarExtension,
  gitExtension,
  oneNoteExtension,
  pdfExtension,
];
