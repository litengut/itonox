import type { MainExtension } from "@itonox/core/mainExtensions";
import { publishingMainExtension } from "@itonox/ext-publishing/main";
import { gitMainExtension } from "@itonox/ext-git/main";
import { instagramMainExtension } from "@itonox/ext-instagram/main";
import { mapMainExtension } from "@itonox/ext-map/main";
import { oneNoteMainExtension } from "@itonox/ext-onenote/main/service";
import { pdfMainExtension } from "@itonox/ext-pdf/main";

/** The built-in extensions' main-process halves (see src/extensions.ts for the renderer). */
export const builtinMainExtensions: readonly MainExtension[] = [
  publishingMainExtension,
  gitMainExtension,
  instagramMainExtension,
  mapMainExtension,
  oneNoteMainExtension,
  pdfMainExtension,
];
