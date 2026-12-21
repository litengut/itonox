/** @jsxImportSource @solidjs/web */
import { createSignal, onSettled } from "solid-js";
import { onRail, railSourceAt, type RailSource } from "@nox/core/scrollRail";

/**
 * Scrollbar of the view in the content card, drawn on the card's right edge
 * (see @nox/core/scrollRail) instead of each view's own. It shares that line
 * with the Claude grip: thinner and fainter, and it leaves a gap where it
 * passes the grip. Drag it to scroll.
 */
export function ScrollRail() {
  const morphMs = 300;
  const inset = 6;
  const minThumb = 32;
  /** Half the grip's height (h-14), and the space kept clear around it. */
  const gripHalf = 28;
  const gripGap = 5;

  let rail!: HTMLDivElement;
  const [thumb, setThumb] = createSignal<{
    top: number;
    height: number;
    /** Where the bar breaks around the grip, relative to the bar's top. */
    gapTop: number;
    gapBottom: number;
  } | null>(null);
  const [morphing, setMorphing] = createSignal(false);
  const [moving, setMoving] = createSignal(false);
  const [shown, setShown] = createSignal(false);
  let source: RailSource | null = null;
  let scrubbing = false;
  let refreshFrame = 0;
  let morphTimer = 0;
  let movingTimer = 0;

  /** Thumb box (relative to the content card) for a source, or null if it doesn't scroll. */
  function geometry(next: RailSource) {
    const card = rail.parentElement;
    if (!card) return null;
    const metrics = next.metrics();
    const range = metrics.height - metrics.client;
    if (range <= 1) return null;
    const bounds = card.getBoundingClientRect();
    const rect = next.rect();
    const trackTop = Math.max(rect.top, bounds.top) - bounds.top + inset;
    const trackBottom = Math.min(rect.bottom, bounds.bottom) - bounds.top - inset;
    const track = trackBottom - trackTop;
    if (track < minThumb * 2) return null;
    const height = Math.min(
      track,
      Math.max(minThumb, (track * metrics.client) / metrics.height),
    );
    const progress = Math.min(1, Math.max(0, metrics.top / range));
    return {
      top: trackTop + (track - height) * progress,
      height,
      /** Scroll pixels per pixel of thumb travel. */
      ratio: range / Math.max(1, track - height),
    };
  }

  /** Re-reads the scroller under the card's right edge and places the thumb. */
  function refresh() {
    refreshFrame = 0;
    if (document.hidden) return;
    const card = rail.parentElement;
    if (!card) return;
    const bounds = card.getBoundingClientRect();
    const next = railSourceAt(bounds.right - 10, bounds.top + bounds.height / 2);
    const box = next ? geometry(next) : null;
    const nextSource = box ? next : null;
    const current = thumb();
    // Animate only switching views; while scrolling the thumb follows the
    // content directly.
    if (nextSource !== source && current && box && !scrubbing) {
      setMorphing(true);
      window.clearTimeout(morphTimer);
      morphTimer = window.setTimeout(() => setMorphing(false), morphMs);
    }
    source = nextSource;
    setShown(!!box);
    if (!box) return; // Keeps the last box so the bar fades out in place.
    // The grip (ClaudeHandle) is centred on the edge; the bar breaks around it.
    const gripTop = bounds.height / 2 - gripHalf - gripGap - box.top;
    const gripBottom = bounds.height / 2 + gripHalf + gripGap - box.top;
    if (
      !current ||
      Math.abs(current.top - box.top) > 0.25 ||
      Math.abs(current.height - box.height) > 0.25 ||
      Math.abs(current.gapTop - gripTop) > 0.25
    ) {
      setThumb({
        top: box.top,
        height: box.height,
        gapTop: gripTop,
        gapBottom: gripBottom,
      });
    }
  }

  function scheduleRefresh() {
    if (!refreshFrame) refreshFrame = requestAnimationFrame(refresh);
  }

  /** Brightens the bar while its view scrolls. */
  function flash() {
    setMoving(true);
    window.clearTimeout(movingTimer);
    movingTimer = window.setTimeout(() => setMoving(false), 700);
  }

  onSettled(() => {
    const card = rail.parentElement;
    if (!card) return;
    const onScroll = ({ target }: Event) => {
      if (target instanceof HTMLElement && target.matches(".rail-scroll")) {
        flash();
        scheduleRefresh();
      }
    };
    card.addEventListener("scroll", onScroll, { capture: true, passive: true });
    // Typing in the Markdown editor grows it without a scroll event.
    card.addEventListener("input", scheduleRefresh, { capture: true });
    const resize = new ResizeObserver(scheduleRefresh);
    resize.observe(card);
    // Switching views (data-active / hidden) and top-level page mounts.
    // Avoid subtree childList/characterData observation, which fires on every
    // DOM mutation inside mounted Excalidraw canvases and editors.
    const viewMutations = new MutationObserver(scheduleRefresh);
    viewMutations.observe(card, {
      subtree: true,
      attributes: true,
      attributeFilter: ["data-active", "hidden"],
    });
    const cardChildren = new MutationObserver(scheduleRefresh);
    cardChildren.observe(card, { childList: true });
    const stopRail = onRail((_, scrolled) => {
      if (scrolled) flash();
      scheduleRefresh();
    });
    scheduleRefresh();
    return () => {
      card.removeEventListener("scroll", onScroll, { capture: true });
      card.removeEventListener("input", scheduleRefresh, { capture: true });
      resize.disconnect();
      viewMutations.disconnect();
      cardChildren.disconnect();
      stopRail();
      cancelAnimationFrame(refreshFrame);
      window.clearTimeout(morphTimer);
      window.clearTimeout(movingTimer);
    };
  });

  function scrub(event: PointerEvent) {
    const from = source;
    const box = from ? geometry(from) : null;
    if (event.button !== 0 || !from || !box) return;
    event.preventDefault();
    event.stopPropagation();
    // Capture, so the drag keeps going over iframes (interactive notes).
    rail.setPointerCapture(event.pointerId);
    scrubbing = true;
    const startY = event.clientY;
    const startTop = from.metrics().top;
    const move = (moveEvent: PointerEvent) => {
      from.scrollTo(startTop + (moveEvent.clientY - startY) * box.ratio);
    };
    const stop = () => {
      rail.removeEventListener("pointermove", move);
      rail.removeEventListener("pointerup", stop);
      rail.removeEventListener("pointercancel", stop);
      scrubbing = false;
    };
    rail.addEventListener("pointermove", move);
    rail.addEventListener("pointerup", stop);
    rail.addEventListener("pointercancel", stop);
  }

  return (
    <div
      ref={rail}
      class="scroll-rail app-no-drag"
      data-rail-chrome
      data-shown={shown() ? "" : undefined}
      data-moving={moving() ? "" : undefined}
      data-morphing={morphing() ? "" : undefined}
      style={
        thumb()
          ? `top:${thumb()!.top}px;height:${thumb()!.height}px;--gap-top:${thumb()!.gapTop}px;--gap-bottom:${thumb()!.gapBottom}px`
          : undefined
      }
      aria-hidden="true"
      onPointerDown={scrub}
      onWheel={(event: WheelEvent) => passWheel(event)}
    >
      <span class="scroll-rail-bar" />
    </div>
  );
}

/** Edge controls cover the view's right edge: pass wheel scrolling through. */
export function passWheel(event: WheelEvent) {
  const target = railSourceAt(event.clientX, event.clientY);
  if (!target) return;
  const unit =
    event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? target.rect().height : 1;
  target.scrollBy(event.deltaY * unit);
}
