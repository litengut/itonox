/** @jsxImportSource @solidjs/web */
import { titleWithKey } from "@nox/core/commands";
import { passWheel } from "./ScrollRail";
import { gap } from "./claudeWidth";
import { useServices } from "@nox/core/extensions";

/**
 * Pull handle on the right edge of the content card for the Claude panel.
 * Rendered by the app shell rather than Excalidraw, so it never competes with
 * Excalidraw's own corner controls. Click to toggle; or drag left/right to
 * pull the panel open, resize it, or push it shut. It sits on the same line
 * as the ScrollRail, which breaks around it.
 */
export function ClaudeHandle(props: {
  onPullStart: () => void;
  onPull: (width: number) => void;
  onPullEnd: (width: number) => void;
}) {
  const { chat, commands } = useServices();
  const dragThreshold = 6;

  function start(event: PointerEvent) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    // Capture, so the pull keeps going over iframes (interactive notes).
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    const wasOpen = chat.showClaude();
    const startX = event.clientX;
    let lastX = startX;
    let dragging = false;
    let rafId = 0;
    const rawWidth = () => Math.max(0, window.innerWidth - gap - lastX);
    const schedulePull = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        props.onPull(rawWidth());
      });
    };
    const move = (moveEvent: PointerEvent) => {
      lastX = moveEvent.clientX;
      const delta = startX - moveEvent.clientX;
      if (!dragging) {
        if (wasOpen ? Math.abs(delta) < dragThreshold : delta < dragThreshold) {
          return;
        }
        dragging = true;
        props.onPullStart();
      }
      schedulePull();
    };
    const stop = (stopEvent: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (dragging) {
        props.onPullEnd(rawWidth());
      } else if (stopEvent.type === "pointerup") {
        chat.setShowClaude(!wasOpen);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }

  const label = () =>
    titleWithKey(`${chat.showClaude() ? "Close" : "Open"} Claude`, commands.keyLabel("claude.toggle"));

  return (
    <button
      type="button"
      class="group app-no-drag absolute top-1/2 right-0 z-6 flex h-24 w-5 -translate-y-1/2 cursor-grab items-center justify-end pr-1.5 outline-none active:cursor-grabbing"
      data-rail-chrome
      aria-label={label()}
      aria-expanded={chat.showClaude() ? "true" : "false"}
      title={`${label()} — click or drag`}
      onPointerDown={start}
      onWheel={(event: WheelEvent) => passWheel(event)}
      onClick={(event: MouseEvent) => event.stopPropagation()}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        chat.setShowClaude(!chat.showClaude());
      }}
    >
      <span class="h-14 w-1.5 rounded-full bg-surface-fg/25 transition-[background-color,transform] duration-150 ease-out group-hover:bg-surface-fg/55 group-focus-visible:bg-surface-fg/55 group-active:scale-y-95" />
    </button>
  );
}
