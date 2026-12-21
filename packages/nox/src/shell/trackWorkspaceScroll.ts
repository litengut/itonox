/** Scrollbars on `.scroll-on-move` lists show only while they scroll. */
export function trackWorkspaceScroll(workspace: HTMLElement) {
  const hideTimers = new Map<HTMLElement, number>();
  const onScroll = ({ target }: Event) => {
    if (!(target instanceof HTMLElement) || !target.matches(".scroll-on-move"))
      return;
    target.setAttribute("data-scrolling", "");
    window.clearTimeout(hideTimers.get(target));
    hideTimers.set(
      target,
      window.setTimeout(() => {
        target.removeAttribute("data-scrolling");
        hideTimers.delete(target);
      }, 180),
    );
  };
  workspace.addEventListener("scroll", onScroll, { capture: true, passive: true });
  return () => {
    workspace.removeEventListener("scroll", onScroll, { capture: true });
    for (const timer of hideTimers.values()) window.clearTimeout(timer);
  };
}
