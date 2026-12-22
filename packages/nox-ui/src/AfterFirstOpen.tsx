/** @jsxImportSource @solidjs/web */
import type { JSX } from "@solidjs/web";
import { createMemo, Loading, Show } from "solid-js";

/**
 * Renders `children` once `when` has been true, and keeps them mounted so a
 * dialog can animate out. Pair it with a lazy component: the chunk loads the
 * first time the dialog opens instead of at startup.
 */
export function AfterFirstOpen(props: { when: boolean; children: JSX.Element }) {
  const opened = createMemo((seen?: boolean) => !!seen || props.when);
  return (
    <Show when={opened()}>
      <Loading fallback={null}>{props.children}</Loading>
    </Show>
  );
}
