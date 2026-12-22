/** @jsxImportSource @solidjs/web */
import { Dynamic } from "@solidjs/web";
import {
  createEffect,
  createSignal,
  lazy,
  Loading,
  Match,
  onSettled,
  Show,
  Switch,
} from "solid-js";
import { NoteBanners } from "@nox/workspace/NoteBanners";
import { SettingsPage } from "../settings/SettingsPage";
import { points, useServices } from "@nox/core/extensions";
import { isKind } from "@nox/core/notes";
import { parseTabKey } from "@nox/core/spaces";
import { claudePageId } from "@nox/agent/chat";
import { AppDialogs } from "../dialogs/AppDialogs";
import { AfterFirstOpen } from "@nox/ui/AfterFirstOpen";
import { Sidebar } from "@nox/sidebar/ui/Sidebar";
import { createSidebarState, SidebarContext } from "@nox/sidebar/state";
import {
  isScrollDrivingTint,
  setSpaceTint,
  spaceTint,
  transitionSpaceTint,
} from "@nox/sidebar/tint";
import { isMac } from "@nox/ui/Kbd";
import { NoteView } from "@nox/workspace/NoteView";
import { writePreference } from "@nox/core/preferences";
import { Overview } from "@nox/workspace/Overview";
import { TabStrip } from "@nox/sidebar/ui/TabStrip";
import { ClaudeHandle } from "./ClaudeHandle";
import {
  claudeWidthKey,
  gap,
  loadClaudeWidth,
  minClaude,
  railWidth,
} from "./claudeWidth";
import { ScrollRail } from "./ScrollRail";
import { StatusPill } from "./StatusPill";
import { trackWorkspaceScroll } from "./trackWorkspaceScroll";
import { rememberEditor, warmOnIdle } from "./warmEditor";

// Excalidraw and React load with the first canvas, the assistant with its panel.
const Canvas = lazy(() => import("@nox/canvas/Canvas"), { export: "Canvas" });
const CommandPalette = lazy(() => import("@nox/sidebar/ui/CommandPalette"), {
  export: "CommandPalette",
});
const InteractiveView = lazy(
  () => import("@nox/interactive/renderer/InteractiveView"),
  { export: "InteractiveView" },
);
const ClaudePanel = lazy(() => import("@nox/agent/ui/ClaudePanel"), {
  export: "ClaudePanel",
});

export function Shell() {
  const services = useServices();
  // Compact mode and a collapsed sidebar with the "hidden" style both take
  // the sidebar out of the window's columns; it floats in on hover.
  const floating = () =>
    services.sidebar.mode() === "compact" ||
    (services.sidebar.collapsed() && services.sidebar.collapsedStyle() === "hidden");
  const railed = () => services.sidebar.collapsed() && services.sidebar.collapsedStyle() === "rail";
  const [claudeWidth, setClaudeWidth] = createSignal(loadClaudeWidth());
  const [pullWidth, setPullWidth] = createSignal<number | null>(null);
  const [claudeAnimating, setClaudeAnimating] = createSignal(false);
  const [renderedClaudeOpen, setRenderedClaudeOpen] = createSignal(
    services.chat.showClaude(),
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
      if (services.chat.showClaude() !== nextOpen) {
        suppressClaudeTransition = true;
        services.chat.setShowClaude(nextOpen);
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
        if (services.chat.showClaude() !== nextOpen) {
          suppressClaudeTransition = true;
          services.chat.setShowClaude(nextOpen);
        }
        finishClaudeMotion();
      }
    };
    claudeAnimRaf = requestAnimationFrame(step);
  };

  let claudeInitialized = false;
  let suppressClaudeTransition = false;
  let wasFullscreen = services.chat.claudeFullscreen();
  createEffect(
    () => ({ open: services.chat.showClaude(), full: services.chat.claudeFullscreen() }),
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
    if (services.ui.settingsOpen()) return undefined;
    const ref = parseTabKey(services.spaces.activeKey());
    if (ref?.type !== "page" || ref.id === claudePageId) return undefined;
    const spec = points.pages.items().find((page) => page.id === ref.id);
    return spec ? { spec, state: ref.state } : undefined;
  };
  const showingOverview = () =>
    !services.ui.settingsOpen() &&
    !activePage() &&
    !services.chat.claudeFullscreen() &&
    !services.spaces.activeNote();
  const showingKind = (kind: "canvas" | "markdown" | "interactive") => {
    if (services.ui.settingsOpen() || activePage()) return false;
    const note = services.spaces.activeNote();
    return !!note && isKind(note, kind);
  };
  const showingCanvas = () => showingKind("canvas");
  const showingMarkdown = () => showingKind("markdown");
  const showingInteractive = () => showingKind("interactive");
  // Mounted from the first canvas on and kept, so its pool of warm canvases stays.
  const [canvasUsed, setCanvasUsed] = createSignal(false);
  createEffect(showingCanvas, (showing) => {
    if (showing) setCanvasUsed(true);
  });
  const [interactiveUsed, setInteractiveUsed] = createSignal(false);
  createEffect(showingInteractive, (showing) => {
    if (showing) setInteractiveUsed(true);
  });
  createEffect(services.library.ready, (ready) => {
    if (ready) warmOnIdle();
  });
  createEffect(
    () => (services.library.ready() ? services.spaces.activeNote()?.properties.kind : undefined),
    (kind) => rememberEditor(kind),
  );

  let tintInitialized = false;
  let lastTintedSpaceId = "";
  createEffect(
    () => {
      const space = services.spaces.active();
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
      data-collapsed={services.sidebar.collapsed() ? "" : undefined}
      data-library={services.sidebar.libraryMode() !== "closed" ? services.sidebar.libraryMode() : undefined}
      data-mac={isMac ? "" : undefined}
      data-tabs={services.sidebar.tabLayout()}
      data-claude-full={services.chat.claudeFullscreen() && claudeOpen() ? "" : undefined}
      style={`--sidebar-w:${railed() ? railWidth : services.sidebar.width()}px;--sidebar-full-w:${services.sidebar.width()}px`}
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
        <div class="workbench" ref={workbench} inert={services.library.busy()}>
          <div class="sidebar-slot">
            <Sidebar state={sidebarState} />
          </div>
          <main class="content">
            <div class="content-main flex min-h-0 min-w-0 flex-1 flex-col gap-1.5">
              <Show when={services.sidebar.tabLayout() === "horizontal"}>
                <TabStrip />
              </Show>
              <div
                class="zen-card content-card"
                onClick={() => {
                  if (
                    services.sidebar.libraryMode() === "wide" ||
                    services.sidebar.libraryMode() === "compact"
                  ) {
                    services.sidebar.setLibraryMode("closed");
                  }
                }}
              >
                <Show when={services.library.ready()}>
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
                    <Show when={services.spaces.activeNote()}>
                      {(note) =>
                        isKind(note(), "canvas") ? (
                          <NoteBanners note={note()} />
                        ) : null
                      }
                    </Show>
                    <Show when={canvasUsed()}>
                      <Loading fallback={null}>
                        <Canvas active={showingCanvas()} />
                      </Loading>
                    </Show>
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
                    <Show when={interactiveUsed()}>
                      <Loading fallback={null}>
                        <InteractiveView active={showingInteractive()} />
                      </Loading>
                    </Show>
                  </div>
                </Show>
                <Switch>
                  <Match when={services.ui.settingsOpen()}>
                    <SettingsPage />
                  </Match>
                  <Match when={activePage()}>
                    {(page) => (
                      <Loading fallback={null}>
                        <Dynamic
                          component={page().spec.view}
                          state={page().state}
                          active={true}
                        />
                      </Loading>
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
                    <Loading fallback={null}>
                      <ClaudePanel />
                    </Loading>
                  </Show>
                </div>
              </div>
          </main>
        </div>
        <AfterFirstOpen when={services.ui.paletteOpen()}>
          <CommandPalette />
        </AfterFirstOpen>
      </SidebarContext>
      <AppDialogs />
    </div>
  );
}
