import type { RailReport } from "./protocol";

/**
 * Inside the sandbox: finds the note's main vertical scroller (the one under
 * the frame's right edge, where the host's Claude handle sits), hides its
 * native scrollbar and reports its scroll position, so the handle can act as
 * its scrollbar (see packages/itonox-core/src/scrollRail.ts).
 */
export function startSandboxRail(post: (report: RailReport) => void) {
  let rail: HTMLElement | null = null;
  let frame = 0;
  let pendingScrolled = false;
  let probeTimer = 0;

  const scrolls = (element: Element): element is HTMLElement => {
    if (!(element instanceof HTMLElement)) return false;
    if (element.scrollHeight <= element.clientHeight + 1) return false;
    const { overflowY } = getComputedStyle(element);
    return overflowY === "auto" || overflowY === "scroll";
  };

  /** Big enough and on the right edge, so it sits under the handle. */
  const underHandle = (element: HTMLElement) => {
    const box = element.getBoundingClientRect();
    return (
      box.right >= window.innerWidth - 2 && box.height >= window.innerHeight / 2
    );
  };

  const find = () => {
    const x = window.innerWidth - 3;
    for (const fraction of [0.5, 0.25, 0.75]) {
      let element = document.elementFromPoint(x, window.innerHeight * fraction);
      for (; element; element = element.parentElement) {
        if (scrolls(element) && underHandle(element)) return element;
      }
    }
    return null;
  };

  const report = (scrolled: boolean) => {
    pendingScrolled ||= scrolled;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const box = rail?.getBoundingClientRect();
      post({
        type: "rail",
        scrolled: pendingScrolled,
        top: rail?.scrollTop ?? 0,
        height: rail && scrolls(rail) ? rail.scrollHeight : 0,
        client: rail?.clientHeight ?? 0,
        boxTop: box?.top ?? 0,
        boxHeight: box?.height ?? 0,
      });
      pendingScrolled = false;
    });
  };

  const use = (next: HTMLElement | null) => {
    if (next === rail) return;
    rail?.removeAttribute("data-nox-rail");
    next?.setAttribute("data-nox-rail", "");
    rail = next;
  };

  /** Looks for the scroller again once the note's layout has settled. */
  const probe = () => {
    window.clearTimeout(probeTimer);
    probeTimer = window.setTimeout(() => {
      if (!rail || !rail.isConnected || !scrolls(rail) || !underHandle(rail)) {
        use(find());
      }
      report(false);
    }, 120);
  };

  document.addEventListener(
    "scroll",
    ({ target }) => {
      const element =
        target === document ? document.scrollingElement : (target as Element);
      if (!element) return;
      if (element !== rail && scrolls(element) && underHandle(element)) {
        use(element);
      }
      if (element === rail) report(true);
    },
    { capture: true, passive: true },
  );

  const resize = new ResizeObserver(probe);
  resize.observe(document.documentElement);
  const root = document.getElementById("root");
  if (root) {
    // Content growing or shrinking changes scrollHeight but not the
    // scroller's own size, so watch the DOM too.
    new MutationObserver(probe).observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }
  probe();

  return {
    probe,
    scroll(to?: number, by?: number) {
      if (!rail) use(find());
      if (!rail) return;
      if (to !== undefined) rail.scrollTo({ top: to, behavior: "instant" });
      if (by !== undefined) rail.scrollBy({ top: by, behavior: "instant" });
    },
  };
}
