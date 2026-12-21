/** @jsxImportSource @solidjs/web */
import "./interactiveSetup";
import { Dynamic } from "@solidjs/web";
import { Loader, X } from "lucide";
import {
  createEffect,
  createSignal,
  Match,
  onSettled,
  Show,
  Switch,
} from "solid-js";
import { NoteBanners } from "@itonox/workspace/NoteBanners";
import { SettingsPage } from "./settings/SettingsPage";
import { AppContext, PreviewContext, useApp } from "@itonox/core/context";
import { points, ServicesContext } from "@itonox/core/extensions";
import { isKind } from "@itonox/core/notes";
import { parseTabKey } from "@itonox/core/spaces";
import { claudePageId } from "@itonox/agent/chat";
import type { AppStore } from "@itonox/store/types";
import { Canvas } from "@itonox/canvas/Canvas";
import { ClaudePanel } from "@itonox/agent/ui/ClaudePanel";
import { AppDialogs } from "./dialogs/AppDialogs";
import { CommandPalette } from "@itonox/sidebar/ui/CommandPalette";
import { Sidebar } from "@itonox/sidebar/ui/Sidebar";
import { createSidebarState, SidebarContext } from "@itonox/sidebar/state";
import {
  isScrollDrivingTint,
  setSpaceTint,
  spaceTint,
  transitionSpaceTint,
} from "@itonox/sidebar/tint";
import { Button } from "@itonox/ui/Button";
import { Icon } from "@itonox/ui/Icon";
import { isMac } from "@itonox/ui/Kbd";
import { titleWithKey } from "@itonox/core/commands";
import { InteractiveView } from "@itonox/interactive/renderer/InteractiveView";
import { NoteView } from "@itonox/workspace/NoteView";
import { readPreference, writePreference } from "@itonox/core/preferences";
import { onRail, railSourceAt, type RailSource } from "@itonox/core/scrollRail";
import { Overview } from "@itonox/workspace/Overview";
import { TabStrip } from "@itonox/sidebar/ui/TabStrip";
import "./styles/tailwind.css";
import "./styles/zen.css";
import "./styles/shell.css";

const claudeWidthKey = "claudeWidth";
const minClaude = 300;
const gap = 8;
const railWidth = 56;

function loadClaudeWidth() {
  const saved = Number(
    readPreference(claudeWidthKey),
  );
  if (Number.isFinite(saved) && saved >= minClaude) return saved;
  return 380;
}

/** Scrollbars on `.scroll-on-move` lists show only while they scroll. */
function trackWorkspaceScroll(workspace: HTMLElement) {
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

/** Floating status pill (message, saving, indexing) at the card's bottom left. */
const statusPill =
  "status-pill absolute bottom-3 left-3 z-5 box-border inline-flex h-[30px] max-w-[min(420px,calc(100%-24px))] animate-pill-in items-center gap-2 rounded-full bg-popover pr-1.5 pl-3 text-[12px] font-medium text-popover-fg shadow-popover backdrop-blur-[20px] backdrop-saturate-150 data-[expanded=true]:h-auto data-[expanded=true]:max-w-[min(640px,calc(100%-24px))] data-[expanded=true]:items-start data-[expanded=true]:rounded-md data-[expanded=true]:py-2 data-[tone=error]:text-danger";

function StatusPill() {
  const app = useApp();
  const text = () => {
    const status = app.saveStatus();
    return status === "Saving…" || status === "Save failed" ? status : "";
  };

  const [expanded, setExpanded] = createSignal(false);
  createEffect(
    () => app.message(),
    () => { setExpanded(false); },
  );

  // Keep the full message available for reading and copying.
  createEffect(
    () => expanded() ? "" : app.message(),
    (message) => {
      if (!message) return;
      const timer = window.setTimeout(() => {
        if (app.message() === message) app.setMessage("");
      }, 12_000);
      return () => window.clearTimeout(timer);
    },
  );

  return (
    <Switch>
      <Match when={app.message()}>
        <div
          class={statusPill}
          role="status"
          aria-live="polite"
          data-expanded={expanded()}
        >
          <Show
            when={expanded()}
            fallback={
              <button
                type="button"
                class="cursor-pointer truncate"
                title="Show full message"
                onClick={() => setExpanded(true)}
              >
                {app.message()}
              </button>
            }
          >
            <div
              class="max-h-[50vh] overflow-auto leading-[1.5] wrap-anywhere whitespace-pre-wrap select-text"
              tabindex="0"
            >{app.message()}</div>
          </Show>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Dismiss message"
            title="Dismiss"
            onClick={() => app.setMessage("")}
          >
            <Icon icon={X} size={12} />
          </Button>
        </div>
      </Match>
      <Match when={text()}>
        <div
          class={statusPill}
          role="status"
          aria-live="polite"
          data-tone={text() === "Save failed" ? "error" : undefined}
        >
          <Show when={text() === "Saving…"}>
            <Icon icon={Loader} size={13} class="spin" />
          </Show>
          <span class="truncate">{text()}</span>
        </div>
      </Match>
      <Match when={app.indexProgress()}>
        <button
          type="button"
          class={`${statusPill} cursor-default pr-3 hover:brightness-97`}
          role="status"
          aria-live="polite"
          title="Show AI activity"
          onClick={() => app.showActivity()}
        >
          <Icon icon={Loader} size={13} class="spin" />
          <span class="truncate">{app.indexProgress()}</span>
        </button>
      </Match>
    </Switch>
  );
}

/**
 * Scrollbar of the view in the content card, drawn on the card's right edge
 * (see app/scrollRail.ts) instead of each view's own. It shares that line
 * with the Claude grip: thinner and fainter, and it leaves a gap where it
 * passes the grip. Drag it to scroll.
 */
function ScrollRail() {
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
function passWheel(event: WheelEvent) {
  const target = railSourceAt(event.clientX, event.clientY);
  if (!target) return;
  const unit =
    event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? target.rect().height : 1;
  target.scrollBy(event.deltaY * unit);
}

/**
 * Pull handle on the right edge of the content card for the Claude panel.
 * Rendered by the app shell rather than Excalidraw, so it never competes with
 * Excalidraw's own corner controls. Click to toggle; or drag left/right to
 * pull the panel open, resize it, or push it shut. It sits on the same line
 * as the ScrollRail, which breaks around it.
 */
function ClaudeHandle(props: {
  onPullStart: () => void;
  onPull: (width: number) => void;
  onPullEnd: (width: number) => void;
}) {
  const app = useApp();
  const dragThreshold = 6;

  function start(event: PointerEvent) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    // Capture, so the pull keeps going over iframes (interactive notes).
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    const wasOpen = app.showClaude();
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
        app.setShowClaude(!wasOpen);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }

  const label = () =>
    titleWithKey(`${app.showClaude() ? "Close" : "Open"} Claude`, app.commands.keyLabel("claude.toggle"));

  return (
    <button
      type="button"
      class="group app-no-drag absolute top-1/2 right-0 z-6 flex h-24 w-5 -translate-y-1/2 cursor-grab items-center justify-end pr-1.5 outline-none active:cursor-grabbing"
      data-rail-chrome
      aria-label={label()}
      aria-expanded={app.showClaude() ? "true" : "false"}
      title={`${label()} — click or drag`}
      onPointerDown={start}
      onWheel={(event: WheelEvent) => passWheel(event)}
      onClick={(event: MouseEvent) => event.stopPropagation()}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        app.setShowClaude(!app.showClaude());
      }}
    >
      <span class="h-14 w-1.5 rounded-full bg-surface-fg/25 transition-[background-color,transform] duration-150 ease-out group-hover:bg-surface-fg/55 group-focus-visible:bg-surface-fg/55 group-active:scale-y-95" />
    </button>
  );
}

// Interactive notes need the app's note previews and search; injecting them
// keeps @itonox/interactive free of app (and canvas) imports.

function Shell() {
  const app = useApp();
  // Compact mode and a collapsed sidebar with the "hidden" style both take
  // the sidebar out of the window's columns; it floats in on hover.
  const floating = () =>
    app.sidebarMode() === "compact" ||
    (app.sidebarCollapsed() && app.collapsedStyle() === "hidden");
  const railed = () => app.sidebarCollapsed() && app.collapsedStyle() === "rail";
  const [claudeWidth, setClaudeWidth] = createSignal(loadClaudeWidth());
  const [pullWidth, setPullWidth] = createSignal<number | null>(null);
  const [claudeAnimating, setClaudeAnimating] = createSignal(false);
  const [renderedClaudeOpen, setRenderedClaudeOpen] = createSignal(
    app.showClaude(),
  );
  let claudeAnimRaf = 0;

  const cancelClaudeAnimation = () => {
    if (claudeAnimRaf) {
      cancelAnimationFrame(claudeAnimRaf);
      claudeAnimRaf = 0;
    }
  };
  const finishClaudeMotion = () => {
    cancelClaudeAnimation();
    setClaudeAnimating(false);
  };
  const reducedMotion = () =>
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /**
   * Animate the Claude panel through the exact same `pullWidth` pipeline used
   * when dragging the handle, so clicking the handle, pressing Cmd+Shift+R, or
   * releasing a partial drag all share the same smooth Zen pull motion.
   */
  const animateClaudeTo = (
    fromWidth: number,
    toWidth: number,
    nextOpen: boolean,
  ) => {
    cancelClaudeAnimation();
    if (reducedMotion() || Math.abs(toWidth - fromWidth) < 1) {
      setRenderedClaudeOpen(nextOpen);
      setPullWidth(null);
      if (app.showClaude() !== nextOpen) {
        suppressClaudeTransition = true;
        app.setShowClaude(nextOpen);
      }
      finishClaudeMotion();
      return;
    }
    setClaudeAnimating(true);
    setPullWidth(fromWidth);
    const duration = 280;
    const startTime = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      // Matches Zen's ease-out curve (cubic-bezier(0.22, 1, 0.36, 1)).
      const eased = 1 - Math.pow(1 - t, 3.5);
      setPullWidth(Math.round(fromWidth + (toWidth - fromWidth) * eased));
      if (t < 1) {
        claudeAnimRaf = requestAnimationFrame(step);
      } else {
        claudeAnimRaf = 0;
        setRenderedClaudeOpen(nextOpen);
        setPullWidth(null);
        if (app.showClaude() !== nextOpen) {
          suppressClaudeTransition = true;
          app.setShowClaude(nextOpen);
        }
        finishClaudeMotion();
      }
    };
    claudeAnimRaf = requestAnimationFrame(step);
  };

  let claudeInitialized = false;
  let suppressClaudeTransition = false;
  let wasFullscreen = app.claudeFullscreen();
  createEffect(
    () => ({ open: app.showClaude(), full: app.claudeFullscreen() }),
    ({ open, full }) => {
      // Switching to or from the Claude tab snaps, like any tab switch.
      const tabSwitch = full !== wasFullscreen;
      wasFullscreen = full;
      if (!claudeInitialized || tabSwitch) {
        claudeInitialized = true;
        suppressClaudeTransition = false;
        cancelClaudeAnimation();
        finishClaudeMotion();
        setPullWidth(null);
        setRenderedClaudeOpen(open);
        return;
      }
      if (suppressClaudeTransition) {
        suppressClaudeTransition = false;
        return;
      }
      const current = pullWidth() ?? (renderedClaudeOpen() ? claudeWidth() : 0);
      const target = open ? claudeWidth() : 0;
      animateClaudeTo(current, target, open);
    },
  );

  onSettled(() => () => {
    cancelClaudeAnimation();
  });

  const claudeOpen = () => renderedClaudeOpen();
  const claudeMounted = () =>
    claudeOpen() || pullWidth() !== null || claudeAnimating();
  const claudeSlotWidth = () => {
    const pulled = pullWidth();
    if (pulled !== null) {
      return pulled > 0 ? pulled + Math.min(gap, pulled) : 0;
    }
    return claudeOpen() ? claudeWidth() + gap : 0;
  };
  const claudeInnerWidth = () => {
    if (claudeAnimating()) return claudeWidth();
    const pulled = pullWidth();
    if (pulled !== null) {
      return Math.max(minClaude, pulled);
    }
    return claudeWidth();
  };
  const claudePullCardStyle = () => {
    const pulled = pullWidth();
    if (pulled === null) return undefined;
    const progress = Math.min(1, pulled / Math.max(120, minClaude * 0.6));
    const offset = Math.round((1 - progress) * 18);
    const scale = 0.96 + 0.04 * progress;
    return `opacity:${progress.toFixed(3)};transform:translate3d(${offset}px,0,0) scale(${scale.toFixed(4)})`;
  };
  const activePage = () => {
    if (app.settingsOpen()) return undefined;
    const ref = parseTabKey(app.active());
    if (ref?.type !== "page" || ref.id === claudePageId) return undefined;
    const spec = points.pages.items().find((page) => page.id === ref.id);
    return spec ? { spec, state: ref.state } : undefined;
  };
  const showingOverview = () =>
    !app.settingsOpen() &&
    !activePage() &&
    !app.claudeFullscreen() &&
    !app.activeNote();
  const showingKind = (kind: "canvas" | "markdown" | "interactive") => {
    if (app.settingsOpen() || activePage()) return false;
    const note = app.activeNote();
    return !!note && isKind(note, kind);
  };
  const showingCanvas = () => showingKind("canvas");
  const showingMarkdown = () => showingKind("markdown");
  const showingInteractive = () => showingKind("interactive");

  let tintInitialized = false;
  let lastTintedSpaceId = "";
  createEffect(
    () => {
      const space = app.activeSpace();
      return { id: space.id, tint: spaceTint(space) };
    },
    ({ id, tint }) => {
      if (!tintInitialized || id === lastTintedSpaceId) {
        tintInitialized = true;
        lastTintedSpaceId = id;
        setSpaceTint(tint);
      } else {
        lastTintedSpaceId = id;
        // A swipe or smooth sidebar slide blends the tint by scroll distance;
        // a timed crossfade here would race ahead of the fingers.
        if (!isScrollDrivingTint()) transitionSpaceTint(tint);
      }
    },
  );

  const maxClaude = () => Math.max(minClaude, Math.round(window.innerWidth * 0.6));
  const clampClaude = (width: number) =>
    Math.round(Math.max(minClaude, Math.min(maxClaude(), width)));
  const saveClaudeWidth = () => {
    writePreference(claudeWidthKey, claudeWidth());
  };
  const closeThreshold = minClaude * 0.5;
  const handlePullStart = () => {
    cancelClaudeAnimation();
    setClaudeAnimating(false);
    document.documentElement.dataset.resizing = "";
  };
  const handlePull = (rawWidth: number) => {
    setPullWidth(Math.max(0, Math.min(maxClaude(), Math.round(rawWidth))));
  };
  const handlePullEnd = (rawWidth: number) => {
    const clampedPull = Math.max(0, Math.min(maxClaude(), Math.round(rawWidth)));
    delete document.documentElement.dataset.resizing;
    if (clampedPull < closeThreshold) {
      animateClaudeTo(clampedPull, 0, false);
      return;
    }
    const target = clampClaude(clampedPull);
    setClaudeWidth(target);
    saveClaudeWidth();
    animateClaudeTo(clampedPull, target, true);
  };
  function startClaudeResize(event: PointerEvent) {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    document.documentElement.dataset.resizing = "";
    let lastX = event.clientX;
    let rafId = 0;
    const move = (moveEvent: PointerEvent) => {
      lastX = moveEvent.clientX;
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        setClaudeWidth(clampClaude(window.innerWidth - gap - lastX));
      });
    };
    const stop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      setClaudeWidth(clampClaude(window.innerWidth - gap - lastX));
      delete document.documentElement.dataset.resizing;
      finishClaudeMotion();
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
      saveClaudeWidth();
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  }

  let workbench!: HTMLDivElement;
  onSettled(() => trackWorkspaceScroll(workbench));
  // Shared by the sidebar and the horizontal tab strip (drag and drop).
  const sidebarState = createSidebarState();

  return (
    <div
      class="zen-window shell"
      data-mode={floating() ? "compact" : "expanded"}
      data-collapsed={app.sidebarCollapsed() ? "" : undefined}
      data-library={app.libraryMode() !== "closed" ? app.libraryMode() : undefined}
      data-mac={isMac ? "" : undefined}
      data-tabs={app.tabLayout()}
      data-claude-full={app.claudeFullscreen() && claudeOpen() ? "" : undefined}
      style={`--sidebar-w:${railed() ? railWidth : app.sidebarWidth()}px;--sidebar-full-w:${app.sidebarWidth()}px`}
    >
      <div class="window-tint live-tint" aria-hidden="true" />
      <div class="window-tint window-tint-next live-tint" aria-hidden="true" />
      {/* Before the sidebar on purpose: Electron applies app regions in DOM
          order, so a drag region placed later would cover the no-drag
          sidebar buttons in the title bar. */}
      <div
        class="app-drag pointer-events-none fixed inset-x-0 top-0 z-1 h-(--gap)"
        aria-hidden="true"
      />
      <SidebarContext value={sidebarState}>
        <div class="workbench" ref={workbench} inert={app.syncing()}>
          <div class="sidebar-slot">
            <Sidebar state={sidebarState} />
          </div>
          <main class="content">
            <div class="content-main flex min-h-0 min-w-0 flex-1 flex-col gap-1.5">
              <Show when={app.tabLayout() === "horizontal"}>
                <TabStrip />
              </Show>
              <div
                class="zen-card content-card"
                onClick={() => {
                  if (
                    app.libraryMode() === "wide" ||
                    app.libraryMode() === "compact"
                  ) {
                    app.setLibraryMode("closed");
                  }
                }}
              >
                <Show when={app.ready()}>
                  <div
                    class="overview-host"
                    data-active={showingOverview() ? "" : undefined}
                    aria-hidden={showingOverview() ? undefined : "true"}
                    inert={!showingOverview()}
                  >
                    <Show when={showingOverview()}>
                      <Overview />
                    </Show>
                  </div>
                  <div
                    class="canvas-view-host"
                    data-active={showingCanvas() ? "" : undefined}
                    aria-hidden={showingCanvas() ? undefined : "true"}
                    inert={!showingCanvas()}
                  >
                    <Show when={app.activeNote()}>
                      {(note) =>
                        isKind(note(), "canvas") ? (
                          <NoteBanners note={note()} />
                        ) : null
                      }
                    </Show>
                    <Canvas active={showingCanvas()} />
                  </div>
                  <div
                    class="markdown-view-host"
                    data-active={showingMarkdown() ? "" : undefined}
                    aria-hidden={showingMarkdown() ? undefined : "true"}
                    inert={!showingMarkdown()}
                  >
                    <NoteView active={showingMarkdown()} />
                  </div>
                  <div
                    class="interactive-view-host"
                    data-active={showingInteractive() ? "" : undefined}
                    aria-hidden={showingInteractive() ? undefined : "true"}
                    inert={!showingInteractive()}
                  >
                    <InteractiveView active={showingInteractive()} />
                  </div>
                </Show>
                <Switch>
                  <Match when={app.settingsOpen()}>
                    <SettingsPage />
                  </Match>
                  <Match when={activePage()}>
                    {(page) => (
                      <Dynamic
                        component={page().spec.view}
                        state={page().state}
                        active={true}
                      />
                    )}
                  </Match>
                </Switch>
                <ScrollRail />
                <ClaudeHandle
                  onPullStart={handlePullStart}
                  onPull={handlePull}
                  onPullEnd={handlePullEnd}
                />
                <StatusPill />
              </div>
            </div>
            <div
                class="claude-slot"
                data-open={claudeOpen() ? "" : undefined}
                data-pulling={pullWidth() !== null ? "" : undefined}
                style={`--claude-slot-w:${claudeSlotWidth()}px;--claude-inner-w:${claudeInnerWidth()}px`}
                aria-hidden={!claudeOpen() && pullWidth() === null ? "true" : undefined}
                inert={!claudeOpen() && pullWidth() === null}
              >
                <div
                  class="split-handle"
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize Claude panel"
                  aria-valuemin={minClaude}
                  aria-valuenow={claudeWidth()}
                  tabindex={claudeOpen() ? 0 : -1}
                  onPointerDown={startClaudeResize}
                  onDblClick={() => {
                    setClaudeWidth(380);
                    saveClaudeWidth();
                  }}
                  onKeyDown={(event) => {
                    const step = event.shiftKey ? 48 : 16;
                    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                    event.preventDefault();
                    setClaudeWidth(
                      clampClaude(claudeWidth() + (event.key === "ArrowLeft" ? step : -step)),
                    );
                    saveClaudeWidth();
                  }}
                />
                <div class="zen-card claude-card" style={claudePullCardStyle()}>
                  <Show when={claudeMounted()}>
                    <ClaudePanel />
                  </Show>
                </div>
              </div>
          </main>
        </div>
        <CommandPalette />
      </SidebarContext>
      <AppDialogs />
    </div>
  );
}

export function App(props: { app: AppStore }) {
  const app = props.app;
  return (
    <AppContext value={app}>
      <ServicesContext value={app.services}>
        <PreviewContext value={app}>
          <Shell />
        </PreviewContext>
      </ServicesContext>
    </AppContext>
  );
}
