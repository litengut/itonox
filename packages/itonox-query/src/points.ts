import { defineExtensionPoint, unique } from "@itonox/core/extensions";
import type { Note } from "@itonox/core/notes";
import type { PropertyType, PropertyValue } from "@itonox/core/properties";
import type { CustomQuery } from "./customQueries";
import type { SavedQuery } from "./savedQueries";
import type { TreeDecorator } from "./treeDecorators";

/** A query word for a property type: `due:today`, `priority:high`. */
export type QueryWord = {
  type: PropertyType;
  value: (word: string) => PropertyValue | undefined;
};

/** A new query operator: `in:onenote`, `linked:<id>`. Matched before property terms. */
export type QueryOperator = {
  /** The word before the colon (`in` for `in:onenote`), lower case. */
  prefix: string;
  /** Shown in filter suggestions. */
  description: string;
  /** Values to suggest after the colon. */
  suggest?: () => readonly string[];
  match: (note: Note, argument: string) => boolean;
};

/** What other packages contribute to the query language and its trees. */
export const queryPoints = {
  customQueries: defineExtensionPoint<CustomQuery>("query.customQueries", {
    validate: unique("custom query expression", (item) => item.folder.expression),
  }),
  /** Saved-query folders a new space starts with. */
  defaultQueries: defineExtensionPoint<SavedQuery>("query.defaultQueries"),
  /** How a synced source shows up in saved-query trees. */
  treeDecorators: defineExtensionPoint<TreeDecorator>("query.treeDecorators"),
  /** Query words for a property type. */
  words: defineExtensionPoint<QueryWord>("query.words"),
  /** Query operators, matched before property terms. */
  operators: defineExtensionPoint<QueryOperator>("query.operators", {
    validate: unique("operator prefix", (item) => item.prefix.toLowerCase()),
  }),
};
