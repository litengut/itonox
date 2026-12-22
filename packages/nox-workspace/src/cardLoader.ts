import { flush, onCleanup } from "solid-js";

/** How far past the viewport a waiting card is mounted, so it is ready before it scrolls in. */
const CARD_MARGIN = "150% 0px";
/** Idle time left below which a batch of cards yields. */
const IDLE_BUDGET_MS = 6;

/**
 * Decides when each waiting card mounts its contents (its metadata and its
 * thumbnail are most of the cost of opening All notes). A card mounts as soon
 * as it comes within a screen or two of the viewport; the rest mount, in
 * order, while the browser is idle, so thumbnails are still made ahead of
 * scrolling. Call it in a component: it stops with the component.
 */
export function createCardLoader(root: () => Element | undefined) {
  const waiting = new Map<Element, () => void>();
  let observer: IntersectionObserver | undefined;
  let idle = 0;

  const release = (element: Element) => {
    const mount = waiting.get(element);
    if (!mount) return;
    waiting.delete(element);
    observer?.unobserve(element);
    mount();
  };
  const drain = (deadline: IdleDeadline) => {
    idle = 0;
    do {
      const next = waiting.keys().next().value;
      if (!next) return;
      release(next);
      // Mount now, so the loop sees how much idle time the card cost.
      flush();
    } while (deadline.timeRemaining() > IDLE_BUDGET_MS);
    schedule();
  };
  const schedule = () => {
    if (idle || !waiting.size) return;
    idle = window.requestIdleCallback
      ? window.requestIdleCallback(drain, { timeout: 2000 })
      : window.setTimeout(
          () => drain({ didTimeout: true, timeRemaining: () => 0 } as IdleDeadline),
          50,
        );
  };

  onCleanup(() => {
    observer?.disconnect();
    if (idle) {
      if (window.cancelIdleCallback) window.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
    }
    idle = 0;
    waiting.clear();
  });

  return {
    /** Calls `mount` once `element` nears the viewport, or when idle. */
    watch(element: Element, mount: () => void) {
      if (typeof IntersectionObserver === "undefined") return mount();
      observer ??= new IntersectionObserver(
        (entries) => {
          for (const entry of entries) if (entry.isIntersecting) release(entry.target);
        },
        { root: root() ?? null, rootMargin: CARD_MARGIN },
      );
      waiting.set(element, mount);
      observer.observe(element);
      schedule();
    },
    unwatch(element: Element) {
      waiting.delete(element);
      observer?.unobserve(element);
    },
  };
}
