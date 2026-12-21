import { queryPoints, type QueryOperator } from "./points";
import type { PropertyTerm } from "./query";

export function normalizeTag(tag: string) {
  return tag.toLowerCase();
}

export function tagQueryTerm(tag: string) {
  return /^[^\s&|!()"#]+$/.test(tag) ? tag : JSON.stringify(tag);
}

/** One query term: a plain tag (normalized), a property term, or a contributed operator. */
export type QueryAtom =
  | { tag: string; property?: undefined; operator?: undefined }
  | { tag?: undefined; property: PropertyTerm; operator?: undefined }
  | {
      tag?: undefined;
      property?: undefined;
      operator: { operator: QueryOperator; argument: string };
    };

/** The contributed operator a term like `in:onenote` names, with its argument. */
export function parseOperator(term: string) {
  const colon = term.indexOf(":");
  if (colon <= 0) return null;
  const prefix = term.slice(0, colon).toLowerCase();
  const operator = queryPoints.operators.items().find((item) => item.prefix === prefix);
  return operator ? { operator, argument: term.slice(colon + 1) } : null;
}
