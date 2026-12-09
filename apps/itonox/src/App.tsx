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
import { setSpaceTint, themeTint, transitionSpaceTint } from "./sidebar/tint";
import { Button } from "./ui/Button";
import { Icon } from "./ui/Icon";
import { isMac } from "./ui/Kbd";
import { ActivityPage } from "./views/ActivityPage";
import { NoteView } from "./views/NoteView";
import { Overview } from "./views/Overview";
import "./styles/tailwind.css";
import "./styles/zen.css";
import "./styles/shell.css";

const claudeWidthKey = "itonox-claude-width";
const minClaude = 300;
const gap = 8;
const railWidth = 56;

function loadClaudeWidth() {
  try {
    const saved = Number(localStorage.getItem(claudeWidthKey));
    if (Number.isFinite(saved) && saved >= minClaude) return saved;
  } catch {}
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

function Shell() {
  const app = useApp();
  // Compact mode and a collapsed sidebar with the "hidden" style both take
  // the sidebar out of the window's columns; it floats in on hover.
  const floating = () =>
    app.sidebarMode() === "compact" ||
    (app.sidebarCollapsed() && app.collapsedStyle() === "hidden");
  const railed = () => app.sidebarCollapsed() && app.collapsedStyle() === "rail";
  const [claudeWidth, setClaudeWidth] = createSignal(loadClaudeWidth());
  const showingOverview = () =>
    !app.settingsOpen() && !app.showingActivity() && !app.activeNote();
  const showingCanvas = () =>
    !app.settingsOpen() &&
    !app.showingActivity() &&
    app.activeNote()?.kind === "canvas";
  // All notes is built the first time it's shown and then kept, hidden while
  // a note is open. Rebuilding hundreds of cards (and their drawing previews)
  // on every space switch froze the window for a quarter of a second.
  const [overviewMounted, setOverviewMounted] = createSignal(false);
  createEffect(showingOverview, (showing) => {
    if (showing) setOverviewMounted(true);
  });
  // Keep Excalidraw mounted once opened so switching spaces or tabs never
  // pays the cost of unmounting and recreating the canvas engine.
  const [canvasMounted, setCanvasMounted] = createSignal(false);
  createEffect(showingCanvas, (showing) => {
    if (showing) setCanvasMounted(true);
  });
  // Also build it in the background once the notes are loaded and the app is
  // idle, so its drawing previews are generated before it's first opened.
  createEffect(
    () => app.ready(),
    (ready) => {
      if (!ready || overviewMounted()) return;
      const handle = window.requestIdleCallback(() => setOverviewMounted(true), {
        timeout: 5000,
      });
      return () => window.cancelIdleCallback(handle);
    },
  );

  createEffect(
    () => app.appearance(),
    (appearance) => {
      document.documentElement.classList.toggle("dark", appearance === "dark");
    },
  );
  let tintInitialized = false;
  createEffect(
    () => app.activeSpace().theme,
    (theme) => {
      const tint = themeTint(theme);
      if (!tintInitialized) {
        tintInitialized = true;
        setSpaceTint(tint);
      } else {
        transitionSpaceTint(tint);
      }
    },
  );
  createEffect(
    () => app.activeNote()?.title,
    (title) => {
      document.title = [title, app.appTitle].filter(Boolean).join(" — ");
    },
  );

  const maxClaude = () => Math.max(minClaude, Math.round(window.innerWidth * 0.6));
  const clampClaude = (width: number) =>
    Math.round(Math.max(minClaude, Math.min(maxClaude(), width)));
  const saveClaudeWidth = () => {
    try {
      localStorage.setItem(claudeWidthKey, String(claudeWidth()));
    } catch {}
  };
  function startClaudeResize(event: PointerEvent) {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    document.documentElement.dataset.resizing = "";
    const move = (moveEvent: PointerEvent) =>
      setClaudeWidth(clampClaude(window.innerWidth - gap - moveEvent.clientX));
    const stop = () => {
      delete document.documentElement.dataset.resizing;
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

  return (
    <div
      class="zen-window shell"
      data-mode={floating() ? "compact" : "expanded"}
      data-collapsed={app.sidebarCollapsed() ? "" : undefined}
      data-mac={isMac ? "" : undefined}
      style={`--sidebar-w:${railed() ? railWidth : app.sidebarWidth()}px;--sidebar-full-w:${app.sidebarWidth()}px`}
    >
      <div class="window-tint live-tint" aria-hidden="true" />
      {/* Before the sidebar on purpose: Electron applies app regions in DOM
          order, so a drag region placed later would cover the no-drag
          sidebar buttons in the title bar. */}
      <div class="drag-strip" aria-hidden="true" />
      <div class="workbench" ref={workbench} inert={app.syncing()}>
        <div class="sidebar-slot live-tint">
          <Sidebar />
        </div>
        <main class="content">
          <div class="zen-card content-card">
            <Show when={overviewMounted()}>
              <div class="overview-host" hidden={!showingOverview()}>
                <Overview />
              </div>
            </Show>
            <Show when={canvasMounted()}>
              <div class="canvas-view-host" hidden={!showingCanvas()}>
                <Show when={app.activeNote()}>
                  {(note) =>
                    note().kind === "canvas" ? (
                      <OneNoteConflictBanner note={note()} />
                    ) : null
                  }
                </Show>
                <Canvas active={showingCanvas()} />
              </div>
            </Show>
            <Switch>
              <Match when={app.settingsOpen()}>
                <SettingsPage />
              </Match>
              <Match when={app.showingActivity()}>
                <ActivityPage />
              </Match>
              <Match when={app.activeNote()?.kind === "markdown"}>
                <NoteView />
              </Match>
            </Switch>
            <StatusPill />
          </div>
          <Show when={app.showClaude() && app.activeNote()}>
            <div
              class="split-handle"
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize Claude panel"
              aria-valuemin={minClaude}
              aria-valuenow={claudeWidth()}
              tabindex={0}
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
            <div class="zen-card claude-card" style={`width:${claudeWidth()}px`}>
              <ClaudePanel />
            </div>
          </Show>
        </main>
      </div>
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
