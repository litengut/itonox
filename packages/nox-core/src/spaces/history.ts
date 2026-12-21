import type { History, TabKey } from "./types";

/** Record a move from `from` to `to`; drops forward entries, caps at `limit`. */
export function pushHistory(
  h: History | undefined,
  from: TabKey | null,
  to: TabKey | null,
  limit = 50,
): History {
  const entry = h ?? { stack: [from], index: 0 };
  const stack = entry.stack.slice(0, entry.index + 1);
  if (stack[stack.length - 1] !== to) stack.push(to);
  while (stack.length > limit) stack.shift();
  return { stack, index: stack.length - 1 };
}

/** One step back; `target` is the entry to show, undefined at the start. */
export function back(h: History): { history: History; target?: TabKey | null } {
  if (h.index <= 0) return { history: h };
  const index = h.index - 1;
  return { history: { ...h, index }, target: h.stack[index] };
}

export function forward(h: History): { history: History; target?: TabKey | null } {
  if (h.index >= h.stack.length - 1) return { history: h };
  const index = h.index + 1;
  return { history: { ...h, index }, target: h.stack[index] };
}

export const canGoBack = (h: History | undefined) => (h?.index ?? 0) > 0;
export const canGoForward = (h: History | undefined) =>
  !!h && h.index < h.stack.length - 1;
