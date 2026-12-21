import { z } from "zod";

/** A Markdown note's content fields. */
export type MarkdownData = { text: string };

const dataSchema = z.looseObject({ text: z.string().catch("") });

/** Untrusted disk data of a Markdown note → its content fields. */
export function parseMarkdownData(raw: unknown): MarkdownData {
  return { text: dataSchema.parse(raw ?? {}).text };
}
