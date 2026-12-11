import type { Extension } from "@itonox/core/extensions";
import { oneNoteExtension } from "@itonox/onenote-sync/extension";

/**
 * The built-in extensions, in the order they activate. The user turns them
 * on and off in Settings › Extensions. This file is the one place the app
 * names them.
 */
export const builtinExtensions: readonly Extension[] = [oneNoteExtension];
