import { defineExtension } from "@itonox/core/extensions";

/**
 * The query language and saved-query folders. Other packages contribute to
 * `queryPoints` (default folders, tree decorators, words, operators); the
 * words for the built-in property types live in the matcher for now.
 */
export const queryExtension = defineExtension({
  id: "query",
  name: "Queries",
  locked: true,
  activate() {},
});
