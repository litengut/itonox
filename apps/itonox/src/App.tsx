/** @jsxImportSource @solidjs/web */
import { Loader, X } from "lucide";
import {
  createEffect,
  createSignal,
  Match,
  onSettled,
  Show,
  Switch,
} from "solid-js";
import { OneNoteConflictBanner, SettingsPage } from "../onenote/OneNoteUI";
import { AppContext, useApp } from "./app/context";
import { createAppStore } from "./app/store";
import { Canvas } from "./canvas/Canvas";
import { ClaudePanel } from "./claude/ClaudePanel";
import { AppDialogs } from "./dialogs/AppDialogs";
import { CommandPalette } from "./palette/CommandPalette";
import { Sidebar } from "./sidebar/Sidebar";
import { createSidebarState, SidebarContext } from "./sidebar/state";
import {
  isScrollDrivingTint,
  setSpaceTint,
  spaceTint,
  transitionSpaceTint,
} from "./sidebar/tint";
import { Button } from "./ui/Button";
import { Icon } from "./ui/Icon";
import { isMac, shortcutLabel } from "./ui/Kbd";
import { ActivityPage } from "./views/ActivityPage";
import { InteractiveView } from "./views/InteractiveView";
import { startInteractivePreload } from "./interactive/preload";
import { NoteView } from "./views/NoteView";
import { readPreference, writePreference } from "./app/preferences";
import { onRail, railSourceAt, type RailSource } from "./app/scrollRail";
import { Overview } from "./views/Overview";
import { TabStrip } from "./tabs/TabStrip";
import "./styles/tailwind.css";
import "./styles/zen.css";
import "./styles/shell.css";

const claudeWidthKey = "claudeWidth";
const minClaude = 300;
const gap = 8;
const railWidth = 56;

function loadClaudeWidth() {
  const saved = Number(
    readPreference<number | string>(claudeWidthKey, "itonox-claude-width"),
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

function StatusPill() {
  const app = useApp();
  const text = () => {
    const status = app.saveStatus();
    return status === "Saving…" || status === "Save failed" ? status : "";
  };

  // Messages are transient: clear one after a while.
  createEffect(
    () => app.message(),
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
        <div class="status-pill" role="status" aria-live="polite">
          <span class="status-pill-text" title={app.message()}>
            {app.message()}
          </span>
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
          class="status-pill"
          role="status"
          aria-live="polite"
          data-tone={text() === "Save failed" ? "error" : undefined}
        >
          <Show when={text() === "Saving…"}>
            <Icon icon={Loader} size={13} class="spin" />
          </Show>
          <span class="status-pill-text">{text()}</span>
        </div>
      </Match>
      <Match when={app.indexProgress()}>
        <button
          type="button"
          class="status-pill"
          role="status"
          aria-live="polite"
          title="Show AI activity"
          onClick={() => app.showActivity()}
        >
          <Icon icon={Loader} size={13} class="spin" />
          <span class="status-pill-text">{app.indexProgress()}</span>
        </button>
      </Match>
    </Switch>
  );
}

/**
 * Pull handle on the right edge of the content card for the Claude panel.
 * Rendered by the app shell rather than Excalidraw, so it never competes with
 * Excalidraw's own corner controls.
 *
 * It is also the scrollbar of the view under it (see app/scrollRail.ts): when
 * that view scrolls, the handle is its thumb, sized and placed by the scroll
 * position. Drag it up or down to scroll; drag it sideways to pull the panel
 * open, resize it or push it shut; click to toggle the panel. Over a view
 * that doesn't scroll it is a short grip in the middle of the edge.
 */
function ClaudeHandle(props: {
  onPullStart: () => void;
  onPull: (width: number) => void;
  onPullEnd: (width: number) => void;
}) {
  const app = useApp();
  const dragThreshold = 6;
  const morphMs = 300;
  const inset = 6;
  /** As tall as the grip: the thumb never gets smaller than the handle. */
  const minThumb = 56;

  let button!: HTMLButtonElement;
  const [thumb, setThumb] = createSignal<{ top: number; height: number } | null>(
    null,
  );
  const [morphing, setMorphing] = createSignal(false);
  let source: RailSource | null = null;
  let scrubbing = false;
  let refreshFrame = 0;
  let morphTimer = 0;

  /** Thumb box (relative to the content card) for a source, or null if it doesn't scroll. */
  function geometry(next: RailSource) {
    const card = button.parentElement;
    if (!card) return null;
    const metrics = next.metrics();
    const range = metrics.height - metrics.client;
    if (range <= 1) return null;
    const bounds = card.getBoundingClientRect();
    const rect = next.rect();
    const trackTop = Math.max(rect.top, bounds.top) - bounds.top + inset;
    const trackBottom = Math.min(rect.bottom, bounds.bottom) - bounds.top - inset;
    const track = trackBottom - trackTop;
    if (track < minThumb * 1.5) return null;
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

  /** Re-reads the scroller under the handle and places the thumb. */
  function refresh() {
    refreshFrame = 0;
    const card = button.parentElement;
    if (!card) return;
    const bounds = card.getBoundingClientRect();
    const next = railSourceAt(
      bounds.right - 10,
      bounds.top + bounds.height / 2,
      button,
    );
    const box = next ? geometry(next) : null;
    const nextSource = box ? next : null;
    const current = thumb();
    // Animate only switching views or turning between grip and thumb; while
    // scrolling the thumb follows the content directly.
    if (nextSource !== source && !scrubbing) {
      setMorphing(true);
      window.clearTimeout(morphTimer);
      morphTimer = window.setTimeout(() => setMorphing(false), morphMs);
    }
    source = nextSource;
    if (!box) {
      if (current) setThumb(null);
    } else if (
      !current ||
      Math.abs(current.top - box.top) > 0.25 ||
      Math.abs(current.height - box.height) > 0.25
    ) {
      setThumb({ top: box.top, height: box.height });
    }
  }

  function scheduleRefresh() {
    if (!refreshFrame) refreshFrame = requestAnimationFrame(refresh);
  }

  onSettled(() => {
    const card = button.parentElement;
    if (!card) return;
    const onScroll = ({ target }: Event) => {
      if (target instanceof HTMLElement && target.matches(".rail-scroll")) {
        scheduleRefresh();
      }
    };
    card.addEventListener("scroll", onScroll, { capture: true, passive: true });
    // Typing in the Markdown editor grows it without a scroll event.
    card.addEventListener("input", scheduleRefresh, { capture: true });
    const resize = new ResizeObserver(scheduleRefresh);
    resize.observe(card);
    // Switching views (data-active / hidden) and content changing size.
    const mutations = new MutationObserver(scheduleRefresh);
    mutations.observe(card, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["data-active", "hidden"],
    });
    const stopRail = onRail(scheduleRefresh);
    scheduleRefresh();
    return () => {
      card.removeEventListener("scroll", onScroll, { capture: true });
      card.removeEventListener("input", scheduleRefresh, { capture: true });
      resize.disconnect();
      mutations.disconnect();
      stopRail();
      cancelAnimationFrame(refreshFrame);
      window.clearTimeout(morphTimer);
    };
  });

  function start(event: PointerEvent) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    // Capture, so drags keep going over iframes (interactive notes).
    button.setPointerCapture(event.pointerId);
    const scroller = thumb() ? source : null;
    const box = scroller ? geometry(scroller) : null;
    const startTop = scroller?.metrics().top ?? 0;
    const wasOpen = app.showClaude();
    const startX = event.clientX;
    const startY = event.clientY;
    let lastX = startX;
    let gesture: "pending" | "pull" | "scrub" = "pending";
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
      const pullBy = startX - moveEvent.clientX;
      const scrubBy = moveEvent.clientY - startY;
      if (gesture === "pending") {
        if (
          scroller &&
          box &&
          Math.abs(scrubBy) >= dragThreshold &&
          Math.abs(scrubBy) > Math.abs(pullBy)
        ) {
          gesture = "scrub";
          scrubbing = true;
        } else if (
          wasOpen ? Math.abs(pullBy) >= dragThreshold : pullBy >= dragThreshold
        ) {
          gesture = "pull";
          props.onPullStart();
        } else {
          return;
        }
      }
      if (gesture === "scrub") {
        scroller!.scrollTo(startTop + scrubBy * box!.ratio);
      } else {
        schedulePull();
      }
    };
    const stop = (stopEvent: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      scrubbing = false;
      if (gesture === "pull") {
        props.onPullEnd(rawWidth());
      } else if (gesture === "pending" && stopEvent.type === "pointerup") {
        app.setShowClaude(!wasOpen);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }

  /** The handle covers the view's right edge: pass wheel scrolling through. */
  function wheel(event: WheelEvent) {
    const target = source ?? railSourceAt(event.clientX, event.clientY, button);
    if (!target) return;
    const unit =
      event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? target.rect().height : 1;
    target.scrollBy(event.deltaY * unit);
  }

  const label = () =>
    `${app.showClaude() ? "Close" : "Open"} Claude (${shortcutLabel("Shift+J")})`;

  return (
    <button
      ref={button}
      type="button"
      class="claude-handle app-no-drag"
      data-mode={thumb() ? "scroll" : "handle"}
      data-morphing={morphing() ? "" : undefined}
      style={
        thumb()
          ? `top:${thumb()!.top}px;height:${thumb()!.height}px`
          : undefined
      }
      aria-label={label()}
      aria-expanded={app.showClaude() ? "true" : "false"}
      title={`${label()} — click, or drag sideways${thumb() ? "; drag up or down to scroll" : ""}`}
      onPointerDown={start}
      onWheel={wheel}
      onClick={(event: MouseEvent) => event.stopPropagation()}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        app.setShowClaude(!app.showClaude());
      }}
    >
      <span class="claude-handle-grip" />
    </button>
  );
}

function Shell() {
  const app = useApp();
  startInteractivePreload(app);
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
  createEffect(
    () => app.showClaude(),
    (open) => {
      if (!claudeInitialized) {
        claudeInitialized = true;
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
  const showingOverview = () =>
    !app.settingsOpen() && !app.showingActivity() && !app.activeNote();
  const showingCanvas = () =>
    !app.settingsOpen() &&
    !app.showingActivity() &&
    app.activeNote()?.kind === "canvas";
  const showingMarkdown = () =>
    !app.settingsOpen() &&
    !app.showingActivity() &&
    app.activeNote()?.kind === "markdown";
  const showingInteractive = () =>
    !app.settingsOpen() &&
    !app.showingActivity() &&
    app.activeNote()?.kind === "interactive";
  const showingActivity = () => !app.settingsOpen() && app.showingActivity();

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
    writePreference(claudeWidthKey, claudeWidth(), "itonox-claude-width");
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
      style={`--sidebar-w:${railed() ? railWidth : app.sidebarWidth()}px;--sidebar-full-w:${app.sidebarWidth()}px`}
    >
      <div class="window-tint live-tint" aria-hidden="true" />
      <div class="window-tint window-tint-next live-tint" aria-hidden="true" />
      {/* Before the sidebar on purpose: Electron applies app regions in DOM
          order, so a drag region placed later would cover the no-drag
          sidebar buttons in the title bar. */}
      <div class="drag-strip" aria-hidden="true" />
      <SidebarContext value={sidebarState}>
        <div class="workbench" ref={workbench} inert={app.syncing()}>
          <div class="sidebar-slot">
            <Sidebar state={sidebarState} />
          </div>
          <main class="content">
            <div class="content-main">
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
                    <Overview />
                  </div>
                  <div
                    class="canvas-view-host"
                    data-active={showingCanvas() ? "" : undefined}
                    aria-hidden={showingCanvas() ? undefined : "true"}
                    inert={!showingCanvas()}
                  >
                    <Show when={app.activeNote()}>
                      {(note) =>
                        note().kind === "canvas" ? (
                          <OneNoteConflictBanner note={note()} />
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
                  <Match when={showingActivity()}>
                    <ActivityPage />
                  </Match>
                </Switch>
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
      </SidebarContext>
      <CommandPalette />
      <AppDialogs />
    </div>
  );
}

export function App() {
  const app = createAppStore();
  return (
    <AppContext value={app}>
      <Shell />
    </AppContext>
  );
}
