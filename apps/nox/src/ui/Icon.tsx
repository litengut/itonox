/** @jsxImportSource @solidjs/web */
import { createElement, type IconNode } from "lucide";
import { createMemo } from "solid-js";
import { cn } from "./cn";

export type { IconNode };

/**
 * A Lucide icon. Icons come from the framework-free `lucide` package
 * (`import { FileText } from "lucide"`), so they work in Solid 2 without a
 * wrapper library. Decorative by default; pass `label` to name it.
 *
 * The SVG is rebuilt only when one of its inputs actually changes. Props are
 * often derived from a note (`note.kind === "canvas" ? PenLine : FileText`),
 * and a note is a new object on every save; without the memos each save would
 * swap the SVG element and make the sidebar flicker while you draw.
 */
export function Icon(props: {
  icon: IconNode;
  size?: number;
  strokeWidth?: number;
  class?: string;
  label?: string;
}) {
  const icon = createMemo(() => props.icon);
  const size = createMemo(() => props.size ?? 16);
  const strokeWidth = createMemo(() => props.strokeWidth ?? 2);
  const className = createMemo(() =>
    cn("block flex-none", props.class),
  );
  const label = createMemo(() => props.label);

  const svg = createMemo(() => {
    const element = createElement(icon(), {
      width: size(),
      height: size(),
      "stroke-width": strokeWidth(),
    });
    element.setAttribute("class", className());
    const name = label();
    if (name) {
      element.setAttribute("role", "img");
      element.setAttribute("aria-label", name);
    } else element.setAttribute("aria-hidden", "true");
    return element;
  });

  return <>{svg()}</>;
}
