import { createEffect, createMemo, onCleanup } from "solid-js";
import { isKind, noteModified, type NoteOf } from "@nox/core/notes";
import type { CoreServices } from "@nox/core/extensions";
import { sandboxSrc } from "./SandboxFrame";
import { preloadSource } from "./runtime";

/** How many interactive notes, newest first, to compile ahead of time. */
const maxPreloaded = 24;
const settleMs = 1200;

function idle(run: () => void) {
  if ("requestIdleCallback" in window) {
    const handle = window.requestIdleCallback(run, { timeout: 2000 });
    return () => window.cancelIdleCallback(handle);
  }
  const handle = setTimeout(run, 50);
  return () => clearTimeout(handle);
}

/**
 * Keeps one hidden sandbox page loaded for the app's lifetime so the sandbox
 * bundle (Solid, the UI kit, theme CSS) is already fetched and parsed when an
 * interactive note opens. The frame never receives a note to run.
 */
function warmSandbox() {
  const frame = document.createElement("iframe");
  frame.src = sandboxSrc;
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.title = "";
  Object.assign(frame.style, {
    position: "fixed",
    width: "1px",
    height: "1px",
    left: "-10px",
    top: "-10px",
    border: "0",
    opacity: "0",
    pointerEvents: "none",
  });
  document.body.append(frame);
  return () => frame.remove();
}

/**
 * Preloads interactive notes while the app is open: warms the sandbox page
 * and compiles the newest interactive notes in the background, so opening
 * one only has to mount it. Call once inside the app's reactive root.
 */
export function startInteractivePreload(services: Pick<CoreServices, "notes" | "library">) {
  const sources = createMemo(
    () =>
      services.notes
        .all()
        .filter(
          (note): note is NoteOf<"interactive"> =>
            isKind(note, "interactive") && !!note.source,
        )
        .sort((a, b) => noteModified(b) - noteModified(a))
        .slice(0, maxPreloaded)
        .map((note) => note.source),
    {
      equals: (a, b) => a.length === b.length && a.every((s, i) => s === b[i]),
    },
  );

  let removeFrame: (() => void) | undefined;
  let cancel: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let run = 0;

  createEffect(
    () => ({ ready: services.library.ready(), sources: sources() }),
    ({ ready, sources }) => {
      if (!ready) return;
      if (!removeFrame && sources.length) removeFrame = warmSandbox();
      const mine = ++run;
      clearTimeout(timer);
      cancel?.();
      timer = setTimeout(() => {
        const queue = [...sources];
        const next = () => {
          const source = queue.shift();
          if (source === undefined || mine !== run) return;
          cancel = idle(() => void preloadSource(source).then(next));
        };
        next();
      }, settleMs);
    },
  );

  onCleanup(() => {
    run++;
    clearTimeout(timer);
    cancel?.();
    removeFrame?.();
  });
}
