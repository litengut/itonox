import type { MainExtension } from "@nox/core/mainExtensions";
import { aiMainExtension } from "@nox/ai/main";
import { publishingMainExtension } from "@nox/ext-publishing/main";
import { gitMainExtension } from "@nox/ext-git/main";
import { instagramMainExtension } from "@nox/ext-instagram/main";
import { mapMainExtension } from "@nox/ext-map/main";
import { oneNoteMainExtension } from "@nox/ext-onenote/main/service";
import { pdfMainExtension } from "@nox/ext-pdf/main";

/** The built-in extensions' main-process halves (see src/extensions.ts for the renderer). */
export const builtinMainExtensions: readonly MainExtension[] = [
  aiMainExtension,
  publishingMainExtension,
  gitMainExtension,
  instagramMainExtension,
  mapMainExtension,
  oneNoteMainExtension,
  pdfMainExtension,
];
