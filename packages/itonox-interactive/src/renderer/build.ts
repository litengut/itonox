import { createEffect, createMemo, createSignal } from "solid-js";
import { referencedComponents } from "../components/model";
import { componentsByName, componentTrustKey } from "../components/library";
import {
  compileBundle,
  type Bundle,
  type BundleError,
  type CompileMode,
} from "./runtime";
import { isTrusted } from "./trust";

/**
 * The shared run loop of interactive code (interactive notes, their canvas
 * embeds, and `solid` blocks in Markdown notes): compile the code with the
 * library components it uses, once it is approved to run, and hand the
 * result to a `SandboxFrame`.
 */

export type BuildInput = {
  /** Diagnostics id: the note, or `<note>#<block>`. */
  scope: string;
  source: string;
  mode: CompileMode;
  /** False until the code (and the components it uses) may run. */
  enabled: boolean;
  /** Bump to compile and mount again. */
  reload?: number;
};

export type Built = Bundle & { key: number };

/** Components a source uses that this device hasn't approved yet. */
export function untrustedComponents(source: string) {
  const library = componentsByName();
  return referencedComponents(source, library).filter((name) => {
    const component = library.get(name)!;
    return !isTrusted(componentTrustKey(name), component.source);
  });
}

export function createBuild(input: () => BuildInput) {
  const [result, setResult] = createSignal<Built | BundleError | null>(null);
  const [building, setBuilding] = createSignal(false);

  // The sources of the components the code uses: editing an unrelated
  // component leaves this unchanged, so the code doesn't rebuild.
  const dependencies = createMemo(() => {
    const { source } = input();
    const library = componentsByName();
    return referencedComponents(source, library)
      .map((name) => `${name}\0${library.get(name)!.source}`)
      .join("\0\0");
  });

  let token = 0;
  createEffect(
    () => ({ ...input(), dependencies: dependencies() }),
    ({ scope, source, mode, enabled }) => {
      const mine = ++token;
      if (!enabled) {
        setResult(null);
        setBuilding(false);
        return;
      }
      setBuilding(true);
      compileBundle(scope, source, mode, componentsByName())
        .then(
          (next) =>
            mine === token &&
            setResult("code" in next ? { ...next, key: mine } : next),
          (error) => mine === token && setResult({ error: String(error) }),
        )
        .finally(() => mine === token && setBuilding(false));
    },
  );

  return {
    building,
    result,
    /** The compiled code as a one-item list, for `<For>` (remounts on each build). */
    ready: () => {
      const current = result();
      return current && "code" in current ? [current] : [];
    },
    /** The compiled code, for `<Show>` (keeps the frame, re-renders inside it). */
    compiled: () => {
      const current = result();
      return current && "code" in current ? current : undefined;
    },
    compileError: () => {
      const current = result();
      return current && "error" in current ? current : null;
    },
  };
}
