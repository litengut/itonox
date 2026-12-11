/**
 * The Claude pull handle on the right edge of the content card doubles as
 * the scrollbar of the view under it. Views report their main scroller here;
 * the handle morphs into a thumb while it scrolls and back afterwards.
 *
 * Host scrollers opt in with the `.rail-scroll` class (their native scrollbar
 * is hidden). Interactive notes scroll inside a sandboxed iframe, so their
 * SandboxFrame registers a source that relays over the sandbox port.
 */

export type RailMetrics = {
  /** scrollTop */
  top: number;
  /** scrollHeight */
  height: number;
  /** clientHeight */
  client: number;
};

export type RailSource = {
  /** The scroller's box in window coordinates. */
  rect(): DOMRect;
  metrics(): RailMetrics;
  scrollTo(top: number): void;
  scrollBy(delta: number): void;
};

type Listener = (source: RailSource, scrolled: boolean) => void;

const listeners = new Set<Listener>();

export function onRail(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * `scrolled` means the user (or a program) scrolled it: the handle morphs
 * into a thumb. Otherwise only its size changed, and a thumb already showing
 * for this source moves to match.
 */
export function reportRail(source: RailSource, scrolled: boolean) {
  for (const listener of listeners) listener(source, scrolled);
}

const domSources = new WeakMap<HTMLElement, RailSource>();

export function domRailSource(element: HTMLElement): RailSource {
  let source = domSources.get(element);
  if (!source) {
    source = {
      rect: () => element.getBoundingClientRect(),
      metrics: () => ({
        top: element.scrollTop,
        height: element.scrollHeight,
        client: element.clientHeight,
      }),
      scrollTo: (top) => element.scrollTo({ top, behavior: "instant" }),
      scrollBy: (delta) => element.scrollBy({ top: delta, behavior: "instant" }),
    };
    domSources.set(element, source);
  }
  return source;
}

const frameSources = new WeakMap<Element, RailSource>();

export function registerRailFrame(frame: Element, source: RailSource) {
  frameSources.set(frame, source);
}

/** The rail scroller at a window point, skipping `skip` (the handle). */
export function railSourceAt(x: number, y: number, skip?: Element) {
  for (const element of document.elementsFromPoint(x, y)) {
    if (skip?.contains(element)) continue;
    const frame = frameSources.get(element);
    if (frame) return frame;
    const scroller = element.closest<HTMLElement>(".rail-scroll");
    if (scroller) return domRailSource(scroller);
  }
  return null;
}
