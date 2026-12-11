import { extensionBridge } from "@itonox/core/extensions";
import type { GitApi } from "./types";

/** Calls Git's main-process handlers. */
export const gitApi = extensionBridge<GitApi>("git");
