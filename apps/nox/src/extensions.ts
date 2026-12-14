import type { Extension } from "@itonox/core/extensions";
import { gitExtension } from "@itonox/ext-git/extension";
import { oneNoteExtension } from "@itonox/ext-onenote/extension";
import { pdfExtension } from "@itonox/ext-pdf/extension";

/**
 * The built-in extensions, in the order they activate. The user turns them
 * on and off in Settings › Extensions. This file is the one place the app
 * names them.
 */
export const builtinExtensions: readonly Extension[] = [
  gitExtension,
  oneNoteExtension,
  pdfExtension,
];
