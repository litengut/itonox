/**
 * Whether Markdown can hold a `solid` block: a fence whose info starts with
 * "solid", or an inline `{{solid:…}}` component. A text that fails this has
 * no blocks, so the line-by-line parse of `findSolidFences` (and the trust
 * bookkeeping around it) can be skipped; one that passes may still have none.
 */
const candidate = /(?:`{3}|~{3})[^\n]*solid|\{\{solid:/i;

export const mayHaveSolid = (text: string) => candidate.test(text);
