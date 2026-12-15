import { extensionBridge } from "@itonox/core/extensions";
import type { OneNoteApi } from "./types";

/** Calls OneNote's main-process handlers. */
export const oneNoteApi = extensionBridge<OneNoteApi>("onenote");
