/** @jsxImportSource @solidjs/web */
import {
  createMenuController,
  Menu,
  MenuContextTrigger,
} from "@ui-sdk/solid/menu";
import {
  ArrowLeft,
  ArrowRight,
  Download,
  GitBranch,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
} from "lucide";
import { createEffect, createMemo, For, onSettled, Show } from "solid-js";
import { createSignal } from "solid-js";
import { OneNoteSyncFooter } from "../../onenote/OneNoteUI";
import { useApp } from "../app/context";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { isMac, shortcutLabel } from "../ui/Kbd";
import { Essentials } from "./Essentials";
import { SearchBox } from "./SearchBox";
import { SidebarMenu } from "./SidebarMenu";
import { SpacePage } from "./SpacePage";
import { SpaceSwitcher } from "./SpaceSwitcher";
import {
  contextTargetOf,
  createSidebarState,
  SidebarContext,
} from "./state";
import {
  settleTarget,
  swipeOffset,
  swipeProgress,
  swipeVelocity,
  type WheelSample,
} from "./swipe";
import {
  setSwipeTintCrossfade,
  settleSwipeTint,
  themeTint,
} from "./tint";
import "./sidebar.css";

const minWidth = 200;
const maxWidth = 420;
const clampWidth = (width: number) =>
  Math.round(Math.max(minWidth, Math.min(maxWidth, width)));
/** Dragging the sidebar narrower than this collapses it, wider expands it. */
const snapWidth = 150;
const railWidth = 56;
const flashMs = 900;
/** Width of the left-edge strip that reveals the compact sidebar (CSS too). */
const hotZoneWidth = 6;
const hideDelay = 300;
const defaultWidth = () =>
  Math.max(208, Math.min(296, Math.round(window.innerWidth * 0.23)));

/** Sidebar toggle, back and forward: the Zen toolbar buttons. */
function NavButtons(props: { collapsed?: boolean }) {
  const app = useApp();
  const collapsed = () => app.sidebarCollapsed();
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        class="nav-toggle"
        aria-label={collapsed() ? "Expand sidebar" : "Collapse sidebar"}
        aria-expanded={collapsed() ? "false" : "true"}
        aria-controls="note-sidebar"
        aria-keyshortcuts="Meta+Shift+E Control+Shift+E"
        title={`${collapsed() ? "Expand" : "Collapse"} sidebar (${shortcutLabel("Shift+E")})`}
        onClick={() => app.toggleSidebarCollapsed()}
      >
        <Icon icon={collapsed() ? PanelLeftOpen : PanelLeftClose} size={16} />
      </Button>
      <Show when={!props.collapsed}>
        <span class="titlebar-spacer">
          <Show when={app.branch}>
            <span class="branch" title={`Branch ${app.branch}`}>
              <Icon icon={GitBranch} size={11} />
              <span>{app.branch}</span>
            </span>
          </Show>
        </span>
      </Show>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Back"
        title="Back"
        disabled={!app.canGoBack()}
        onClick={() => app.goBack()}
      >
        <Icon icon={ArrowLeft} size={16} />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Forward"
        title="Forward"
        disabled={!app.canGoForward()}
        onClick={() => app.goForward()}
      >
        <Icon icon={ArrowRight} size={16} />
      </Button>
    </>
  );
}

type Phase = "idle" | "drag" | "settle" | "handoff";

/** The Zen sidebar: search, essentials, one page per space, space switcher. */
export function Sidebar() {
  const app = useApp();
  const state = createSidebarState();
  const menu = createMenuController();
  /** Out of the columns and floating over the content on hover (Zen's compact mode). */
  const floating = () =>
    app.sidebarMode() === "compact" ||
    (collapsed() && app.collapsedStyle() === "hidden");
  /** Collapsed to the narrow icon rail. */
  const railed = () => collapsed() && app.collapsedStyle() === "rail";
  const collapsed = () => app.sidebarCollapsed();
  /**
   * Opens on hover: the hidden sidebar from the window edge, and the icon
   * rail, which widens to the full sidebar over the content (like Zen).
   */
  const hoverable = () => floating() || railed();
  /** Showing the narrow rail layout (not while hovered open). */
  const railShown = () => railed() && !peek();
  createEffect(railShown, (shown) => {
    state.setRailShown(shown);
  });

  let aside!: HTMLElement;
  let viewport!: HTMLDivElement;
  let strip!: HTMLDivElement;

  // ----------------------------------------------------- compact peek
  const [peek, setPeek] = createSignal(false);
  let pointerInside = false;
  let hideTimer = 0;
  let openTimer = 0;
  /** The rail opens after a short hover, so crossing it doesn't expand it. */
  const railOpenDelay = 160;

  const busy = () => {
    const focused = document.activeElement;
    return (
      menu.isOpen() ||
      !!state.renamingId() ||
      !!state.renamingSpace() ||
      !!state.draggedTab() ||
      (focused instanceof HTMLElement &&
        aside.contains(focused) &&
        focused.matches("input, textarea"))
    );
  };
  let hidePending = false;
  function scheduleHide(delay = hideDelay) {
    window.clearTimeout(hideTimer);
    hidePending = true;
    hideTimer = window.setTimeout(() => {
      hidePending = false;
      if (!pointerInside && !busy()) setPeek(false);
      else if (!pointerInside) scheduleHide(delay);
    }, delay);
  }
  function showPeek() {
    window.clearTimeout(hideTimer);
    window.clearTimeout(openTimer);
    hidePending = false;
    if (hoverable()) setPeek(true);
  }
  /**
   * Hides the revealed compact sidebar once the pointer is away from it.
   * Tracked from pointer moves rather than enter/leave events, which never
   * fire when the pointer jumps straight from the edge into the content.
   */
  let rehoverTimer = 0;
  let lastPointer: { x: number; y: number } | null = null;
  /** Whether the pointer is over the sidebar's (docked or floating) box. */
  function pointerOverSidebar() {
    if (!lastPointer) return false;
    const width = aside.offsetWidth;
    return lastPointer.x >= 0 && lastPointer.x <= width && lastPointer.y >= 0;
  }
  function trackPointer(event: PointerEvent) {
    lastPointer = { x: event.clientX, y: event.clientY };
    if (!hoverable() || !peek()) return;
    const rect = aside.getBoundingClientRect();
    const near =
      event.clientX <= hotZoneWidth ||
      (event.clientX >= rect.left &&
        event.clientX <= rect.right + 4 &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom);
    pointerInside = near;
    if (near) {
      window.clearTimeout(hideTimer);
      hidePending = false;
    } else if (!hidePending) scheduleHide();
  }

  // Like Zen: a keyboard or programmatic change of the active tab or space
  // flashes the hidden sidebar so the new selection is visible. Navigating by
  // clicking inside the sidebar (pointer inside) never flashes.
  createEffect(
    () => [app.active(), app.activeSpace().id] as const,
    () => {
      if (!floating() || pointerInside) return;
      setPeek(true);
      scheduleHide(flashMs);
    },
    { defer: true },
  );

  // macOS traffic lights: hidden while the sidebar is collapsed or hidden in
  // compact mode, and shown again while a hidden sidebar is peeked open.
  createEffect(
    () => (collapsed() || floating()) && !peek(),
    (hidden) => window.itonox?.setWindowButtonsVisible?.(!hidden),
  );

  createEffect(hoverable, (isFloating) => {
    window.clearTimeout(hideTimer);
    window.clearTimeout(openTimer);
    window.clearTimeout(rehoverTimer);
    setPeek(false);
    // Like Zen: turning compact mode on with the pointer still over the
    // sidebar (on the toggle button) lets it slide away, then brings it back
    // because it is hovered. It hides once the pointer leaves.
    if (isFloating && pointerOverSidebar())
      rehoverTimer = window.setTimeout(() => {
        if (!hoverable() || !pointerOverSidebar()) return;
        pointerInside = true;
        showPeek();
      }, 280);
  });

  // ------------------------------------------------------------- resize
  function startResize(event: PointerEvent) {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    const left = aside.getBoundingClientRect().left;
    document.documentElement.dataset.resizing = "";
    // Zen's snapping: narrower than ~150px collapses to the rail, dragging the
    // rail wider than that expands it again.
    const move = (moveEvent: PointerEvent) => {
      const width = moveEvent.clientX - left;
      if (width < snapWidth) {
        if (!app.sidebarCollapsed()) app.setSidebarCollapsed(true);
        return;
      }
      if (app.sidebarCollapsed()) app.setSidebarCollapsed(false);
      app.setSidebarWidth(clampWidth(width));
    };
    const stop = () => {
      delete document.documentElement.dataset.resizing;
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  }

  // ------------------------------------------------- swipe between spaces
  const [phase, setPhase] = createSignal<Phase>("idle");
  const [settleKind, setSettleKind] = createSignal<"snap" | "back">("snap");
  const activeIndex = createMemo(() =>
    Math.max(
      0,
      app.spaces().findIndex(({ id }) => id === app.activeSpace().id),
    ),
  );

  // Keep the strip aligned with the active space when not dragging/settling.
  createEffect(
    () => activeIndex(),
    (idx) => {
      if (strip && phase() === "idle") {
        strip.style.transform = `translate3d(calc(${-idx} * 100%), 0, 0)`;
      }
    },
  );

  let gesture = false;
  let gestureWidth = 0;
  let gestureIndex = 0;
  let raw = 0;
  let peak = 0;
  let dragOffset = 0;
  let samples: WheelSample[] = [];
  let idleTimer = 0;
  let settleTimer = 0;
  let lockUntil = 0;

  function applyDragTint(currentOffset: number, width: number, index: number) {
    const spaces = app.spaces();
    const neighbor =
      currentOffset === 0
        ? undefined
        : spaces[index + (currentOffset > 0 ? -1 : 1)];
    setSwipeTintCrossfade(
      neighbor ? themeTint(neighbor.theme) : null,
      swipeProgress(currentOffset, width),
    );
  }

  function finishGesture() {
    if (!gesture) return;
    gesture = false;
    window.clearTimeout(idleTimer);
    const spaces = app.spaces();
    const index = activeIndex();
    const width = gestureWidth || viewport.clientWidth;
    const delta = settleTarget(dragOffset, peak, index, spaces.length, width);
    const now = performance.now();
    if (delta) {
      const target = spaces[index + delta]!;
      const targetIndex = index + delta;
      // Switch the workspace immediately on release, keep the strip at the
      // exact pixel position where the fingers left it, then smoothly glide
      // from that half-dragged position to the full target position.
      strip.dataset.phase = "handoff";
      strip.dataset.settle = "snap";
      setPhase("handoff");
      setSettleKind("snap");
      const currentPx = -index * width + dragOffset;
      strip.style.transform = `translate3d(${currentPx}px, 0, 0)`;
      settleSwipeTint(themeTint(target.theme), 240);
      app.switchSpace(target.id);
      // Commit the handoff position with transition:none before enabling settle.
      void strip.offsetWidth;
      strip.dataset.phase = "settle";
      setPhase("settle");
      strip.style.transform = `translate3d(${-targetIndex * width}px, 0, 0)`;
      lockUntil = now + 260;
      settleTimer = window.setTimeout(() => {
        strip.dataset.phase = "idle";
        setPhase("idle");
        strip.style.transform = `translate3d(calc(${-targetIndex} * 100%), 0, 0)`;
      }, 250);
    } else {
      strip.dataset.settle = "back";
      strip.dataset.phase = "settle";
      setSettleKind("back");
      setPhase("settle");
      void strip.offsetWidth;
      strip.style.transform = `translate3d(${-index * width}px, 0, 0)`;
      settleSwipeTint(themeTint(app.activeSpace().theme), 280);
      lockUntil = now + 180;
      settleTimer = window.setTimeout(() => {
        strip.dataset.phase = "idle";
        setPhase("idle");
        strip.style.transform = `translate3d(calc(${-index} * 100%), 0, 0)`;
      }, 290);
    }
  }

  function onWheel(event: WheelEvent) {
    if (event.ctrlKey) return; // pinch zoom
    const now = performance.now();
    const horizontal =
      Math.abs(event.deltaX) > Math.abs(event.deltaY) && Math.abs(event.deltaX) >= 1;

    if (!gesture) {
      // A vertical scroll belongs to the lists.
      if (!horizontal) return;
      event.preventDefault();
      if (app.spaces().length < 2 || now < lockUntil || phase() !== "idle") return;
      window.clearTimeout(settleTimer);
      gesture = true;
      gestureWidth = viewport.clientWidth;
      gestureIndex = activeIndex();
      raw = 0;
      peak = 0;
      dragOffset = 0;
      samples = [];
      strip.dataset.phase = "drag";
      setPhase("drag");
    } else event.preventDefault();

    const width = gestureWidth;
    raw = Math.max(-width * 2, Math.min(width * 2, raw - event.deltaX));
    samples.push({ time: now, dx: event.deltaX });
    samples = samples.filter((sample) => now - sample.time <= 220);
    const velocity = swipeVelocity(samples, now);
    if (Math.abs(velocity) > Math.abs(peak)) peak = velocity;

    dragOffset = swipeOffset(raw, gestureIndex, app.spaces().length, width);
    // Apply GPU transform + opacity directly in the wheel handler for 0-frame
    // lag, 1:1 finger tracking without premature snapping.
    strip.style.transform = `translate3d(${-gestureIndex * width + dragOffset}px, 0, 0)`;
    applyDragTint(dragOffset, width, gestureIndex);

    // Settle only once the fingers lift and wheel events stop arriving.
    window.clearTimeout(idleTimer);
    idleTimer = window.setTimeout(finishGesture, 140);
  }

  // --------------------------------------------------------- listeners
  onSettled(() => {
    aside.addEventListener("wheel", onWheel, { passive: false });
    document.addEventListener("pointermove", trackPointer);
    const onWindowLeave = () => {
      pointerInside = false;
      if (hoverable() && peek() && !hidePending) scheduleHide();
    };
    document.documentElement.addEventListener("pointerleave", onWindowLeave);
    const modifier = isMac ? "Meta" : "Control";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === modifier) state.setMetaHeld(event.type === "keydown");
    };
    const onBlur = () => state.setMetaHeld(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("blur", onBlur);
    return () => {
      aside.removeEventListener("wheel", onWheel);
      document.removeEventListener("pointermove", trackPointer);
      document.documentElement.removeEventListener("pointerleave", onWindowLeave);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("blur", onBlur);
      window.clearTimeout(hideTimer);
      window.clearTimeout(rehoverTimer);
      window.clearTimeout(idleTimer);
      window.clearTimeout(settleTimer);
    };
  });

  return (
    <SidebarContext value={state}>
      <Show when={floating()}>
        <div
          class="hot-zone"
          aria-hidden="true"
          onPointerEnter={showPeek}
          onPointerLeave={() => scheduleHide()}
        />
      </Show>
      <aside
        id="note-sidebar"
        ref={aside}
        class="sidebar"
        aria-label="Sidebar"
        data-mode={floating() ? "compact" : "expanded"}
        data-collapsed={railed() && !peek() ? "" : undefined}
        data-rail-peek={railed() && peek() ? "" : undefined}
        data-peek={peek() ? "" : undefined}
        data-meta={state.metaHeld() ? "" : undefined}
        data-phase={phase()}
        onPointerEnter={() => {
          pointerInside = true;
          if (!railed()) return showPeek();
          window.clearTimeout(openTimer);
          openTimer = window.setTimeout(() => {
            if (pointerInside) showPeek();
          }, railOpenDelay);
        }}
        onPointerLeave={() => {
          pointerInside = false;
          window.clearTimeout(openTimer);
          if (hoverable()) scheduleHide();
        }}
        onFocusIn={() => showPeek()}
        onFocusOut={() => {
          if (hoverable()) scheduleHide();
        }}
      >
        <Menu
          controller={menu}
          onOpenChange={(open) => {
            if (!open && hoverable()) scheduleHide();
          }}
        >
          <MenuContextTrigger
            class="sidebar-inner"
            tabindex={0}
            onContextMenu={(event) =>
              state.setContext(contextTargetOf(event.target))
            }
            onPointerDown={(event) => {
              if (event.pointerType === "touch")
                state.setContext(contextTargetOf(event.target));
            }}
            onKeyDown={(event) => {
              if (
                event.key === "ContextMenu" ||
                (event.shiftKey && event.key === "F10")
              )
                state.setContext(contextTargetOf(event.target));
            }}
          >
            <Show
              when={railShown()}
              fallback={
                <div class="titlebar" data-mac={isMac ? "" : undefined}>
                  <NavButtons />
                </div>
              }
            >
              <div class="rail-nav">
                <NavButtons collapsed />
              </div>
              <div class="rail-search">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Search"
                  title={`Search (${shortcutLabel("K")})`}
                  onClick={() => {
                    app.setPaletteQuery("");
                    app.setPaletteOpen(true);
                  }}
                >
                  <Icon icon={Search} size={16} />
                </Button>
              </div>
            </Show>

            <Show when={!railShown()}>
              <SearchBox />
            </Show>
            <Essentials />

            <div class="viewport" ref={viewport}>
              <div
                ref={strip}
                class="strip"
                data-phase={phase()}
                data-settle={settleKind()}
              >
                <For each={app.spaces()} keyed={(space) => space.id}>
                  {(space) => (
                    <SpacePage
                      space={space()}
                      current={space().id === app.activeSpace().id}
                    />
                  )}
                </For>
              </div>
            </div>

            <Show when={!railShown()}>
              <OneNoteSyncFooter />
            </Show>

            <footer class="bottom-bar">
              <Show when={!railShown()}>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Import"
                  title="Import PDF, Markdown or Excalidraw file"
                  onClick={() => app.openImport()}
                >
                  <Icon icon={Download} size={16} />
                </Button>
              </Show>
              <SpaceSwitcher />
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="New space"
                title="New space"
                onClick={() => app.addSpace()}
              >
                <Icon icon={Plus} size={16} />
              </Button>
            </footer>
          </MenuContextTrigger>
          <SidebarMenu controller={menu} />
        </Menu>

        <Show when={!floating()}>
          <div
            class="resizer"
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize sidebar"
            aria-valuemin={minWidth}
            aria-valuemax={maxWidth}
            aria-valuenow={railed() ? railWidth : app.sidebarWidth()}
            tabindex={0}
            title="Drag to resize, double-click to reset"
            onPointerDown={startResize}
            onDblClick={() => app.setSidebarWidth(defaultWidth())}
            onKeyDown={(event) => {
              const step = event.shiftKey ? 32 : 12;
              if (event.key === "ArrowLeft" && !railed()) {
                event.preventDefault();
                app.setSidebarWidth(clampWidth(app.sidebarWidth() - step));
              } else if (event.key === "ArrowRight") {
                event.preventDefault();
                if (railed()) app.setSidebarCollapsed(false);
                else app.setSidebarWidth(clampWidth(app.sidebarWidth() + step));
              }
            }}
          />
        </Show>
      </aside>
    </SidebarContext>
  );
}
