/** @jsxImportSource @solidjs/web */
import { Loader, Sparkles, X } from "lucide";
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
import { setSpaceTint, themeTint, transitionSpaceTint } from "./sidebar/tint";
import { Button } from "./ui/Button";
import { Icon } from "./ui/Icon";
import { isMac, shortcutLabel } from "./ui/Kbd";
import { ActivityPage } from "./views/ActivityPage";
import { NoteView } from "./views/NoteView";
import { readPreference, writePreference } from "./app/preferences";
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
 * Pull handle on the right edge of the canvas for the Claude panel. Rendered
 * by the app shell rather than Excalidraw, so it never competes with
 * Excalidraw's own corner controls. Click to open; or grab it and drag left
 * to pull the panel out at the width you release it at.
 */
function ClaudeHandle(props: { onPull: (clientX: number) => void; onPullEnd: () => void }) {
  const app = useApp();
  const dragThreshold = 6;

  function start(event: PointerEvent) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    let dragging = false;
    const move = (moveEvent: PointerEvent) => {
      if (!dragging && startX - moveEvent.clientX < dragThreshold) return;
      if (!dragging) {
        dragging = true;
        document.documentElement.dataset.resizing = "";
        app.setShowClaude(true);
      }
      props.onPull(moveEvent.clientX);
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      if (dragging) {
        delete document.documentElement.dataset.resizing;
        props.onPullEnd();
      } else {
        app.setShowClaude(true);
      }
    };
    // Window listeners, not pointer capture: the handle unmounts as soon as
    // the panel opens mid-drag.
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }

  return (
    <Show when={!app.showClaude()}>
      <button
        type="button"
        class="group app-no-drag absolute top-1/2 right-0 z-5 flex h-24 w-5 -translate-y-1/2 cursor-grab items-center justify-end pr-1.5 outline-none active:cursor-grabbing"
        aria-label={`Open Claude (${shortcutLabel("Shift+J")})`}
        title={`Claude (${shortcutLabel("Shift+J")}) — click or drag to open`}
        onPointerDown={start}
        onClick={(event: MouseEvent) => event.stopPropagation()}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          app.setShowClaude(true);
        }}
      >
        <span class="flex h-14 w-1.5 items-center justify-center overflow-hidden rounded-full bg-surface-fg/25 shadow-(--card-shadow) transition-[width,background-color] duration-150 ease-out group-hover:w-6 group-hover:bg-surface group-focus-visible:w-6 group-focus-visible:bg-surface">
          <span class="opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100">
            <Icon icon={Sparkles} size={14} />
          </span>
        </span>
      </button>
    </Show>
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
  const showingMarkdown = () =>
    !app.settingsOpen() &&
    !app.showingActivity() &&
    app.activeNote()?.kind === "markdown";
  const showingActivity = () => !app.settingsOpen() && app.showingActivity();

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

  const maxClaude = () => Math.max(minClaude, Math.round(window.innerWidth * 0.6));
  const clampClaude = (width: number) =>
    Math.round(Math.max(minClaude, Math.min(maxClaude(), width)));
  const saveClaudeWidth = () => {
    writePreference(claudeWidthKey, claudeWidth(), "itonox-claude-width");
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
                    <ClaudeHandle
                      onPull={(clientX) =>
                        setClaudeWidth(clampClaude(window.innerWidth - gap - clientX))
                      }
                      onPullEnd={saveClaudeWidth}
                    />
                  </div>
                  <div
                    class="markdown-view-host"
                    data-active={showingMarkdown() ? "" : undefined}
                    aria-hidden={showingMarkdown() ? undefined : "true"}
                    inert={!showingMarkdown()}
                  >
                    <NoteView active={showingMarkdown()} />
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
                <StatusPill />
              </div>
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
