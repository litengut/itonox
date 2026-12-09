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
import { CreateSpacePage } from "./CreateSpacePage";
import { Essentials } from "./Essentials";
import { LibraryPage } from "./LibraryPage";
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
  setScrollTint,
  setSpaceTint,
  themeTint,
  transitionSpaceTint,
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
    // rail wider than that expands it again. Batched to rAF so pointermove
    // never triggers multiple layout passes per frame.
    let pendingX = 0;
    let raf = 0;
    const apply = () => {
      raf = 0;
      const width = pendingX - left;
      if (width < snapWidth) {
        if (!app.sidebarCollapsed()) app.setSidebarCollapsed(true);
        return;
      }
      if (app.sidebarCollapsed()) app.setSidebarCollapsed(false);
      app.setSidebarWidth(clampWidth(width));
    };
    const move = (moveEvent: PointerEvent) => {
      pendingX = moveEvent.clientX;
      if (!raf) raf = window.requestAnimationFrame(apply);
    };
    const stop = () => {
      if (raf) {
        window.cancelAnimationFrame(raf);
        apply();
      }
      delete document.documentElement.dataset.resizing;
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  }

  // ----------------------------------- native horizontal scroll-snap spaces
  // Slot 0 = Library (left end), 1..N = Spaces, N+1 = Create Space (right end).
  const activeIndex = createMemo(() =>
    Math.max(
      0,
      app.spaces().findIndex(({ id }) => id === app.activeSpace().id),
    ),
  );
  const [currentSlot, setCurrentSlot] = createSignal(activeIndex() + 1);
  const createSlot = () => app.spaces().length + 1;

  let syncedSlot = -1;
  let programmaticTarget: number | null = null;
  let scrollEndFallback = 0;

  function scrollToSlot(slot: number, behavior: ScrollBehavior = "smooth") {
    if (!viewport) return;
    const width = viewport.clientWidth;
    syncedSlot = slot;
    programmaticTarget = behavior === "smooth" ? slot : null;
    setCurrentSlot(slot);
    if (width > 0) viewport.scrollTo({ left: slot * width, behavior });
  }

  function scrollToActiveSpace() {
    scrollToSlot(activeIndex() + 1);
    transitionSpaceTint(themeTint(app.activeSpace().theme), 220);
  }

  function commitScrollPosition() {
    window.clearTimeout(scrollEndFallback);
    scrollEndFallback = 0;
    programmaticTarget = null;
    const width = viewport.clientWidth;
    const spaces = app.spaces();
    if (width <= 0 || !spaces.length) return;
    const slot = Math.max(
      0,
      Math.min(spaces.length + 1, Math.round(viewport.scrollLeft / width)),
    );
    syncedSlot = slot;
    setCurrentSlot(slot);
    if (slot >= 1 && slot <= spaces.length) {
      const target = spaces[slot - 1]!;
      if (target.id !== app.activeSpace().id) {
        app.switchSpace(target.id);
      }
      setSpaceTint(themeTint(target.theme));
    }
  }

  function onViewportScroll() {
    const width = viewport.clientWidth;
    const spaces = app.spaces();
    if (width <= 0 || !spaces.length) return;
    const slotPos = Math.max(
      0,
      Math.min(spaces.length + 1, viewport.scrollLeft / width),
    );
    const spacePos = Math.max(0, Math.min(spaces.length - 1, slotPos - 1));
    const lo = Math.floor(spacePos);
    const hi = Math.min(spaces.length - 1, Math.ceil(spacePos));
    setScrollTint(
      themeTint(spaces[lo]!.theme),
      hi !== lo ? themeTint(spaces[hi]!.theme) : null,
      spacePos - lo,
    );
    // Update the main view as soon as a user swipe crosses halfway into another
    // space instead of waiting for `scrollend` after momentum/snap finishes.
    if (programmaticTarget !== null) {
      if (Math.abs(slotPos - programmaticTarget) < 0.02) {
        programmaticTarget = null;
      }
    } else {
      const nearestSlot = Math.round(slotPos);
      if (
        nearestSlot !== syncedSlot &&
        nearestSlot >= 1 &&
        nearestSlot <= spaces.length
      ) {
        const target = spaces[nearestSlot - 1]!;
        syncedSlot = nearestSlot;
        setCurrentSlot(nearestSlot);
        if (target.id !== app.activeSpace().id) {
          app.switchSpace(target.id);
        }
      }
    }
    window.clearTimeout(scrollEndFallback);
    scrollEndFallback = window.setTimeout(commitScrollPosition, 160);
  }

  // Return from the wide Library drawer if dismissed from the peeking content card.
  createEffect(
    () => app.libraryMode(),
    (mode) => {
      if (mode === "closed" && currentSlot() === 0) {
        scrollToActiveSpace();
      }
    },
  );

  // Smoothly scroll the viewport when the active space changes via click,
  // keyboard shortcut, or adding/deleting a space.
  createEffect(
    () => activeIndex(),
    (idx) => {
      if (!viewport) return;
      const targetSlot = idx + 1;
      const width = viewport.clientWidth;
      if (syncedSlot < 0) {
        syncedSlot = targetSlot;
        setCurrentSlot(targetSlot);
        if (width > 0) viewport.scrollLeft = targetSlot * width;
        return;
      }
      if (targetSlot === syncedSlot) return;
      syncedSlot = targetSlot;
      programmaticTarget = targetSlot;
      setCurrentSlot(targetSlot);
      if (width > 0) {
        viewport.scrollTo({ left: targetSlot * width, behavior: "smooth" });
      }
    },
  );

  // --------------------------------------------------------- listeners
  onSettled(() => {
    const initialWidth = viewport.clientWidth;
    if (initialWidth > 0) {
      const slot = activeIndex() + 1;
      syncedSlot = slot;
      setCurrentSlot(slot);
      viewport.scrollLeft = slot * initialWidth;
    }
    viewport.addEventListener("scroll", onViewportScroll, { passive: true });
    viewport.addEventListener("scrollend", commitScrollPosition, {
      passive: true,
    });
    const resizeObserver = new ResizeObserver(() => {
      const width = viewport.clientWidth;
      if (width > 0) {
        const slot = railShown() ? activeIndex() + 1 : currentSlot();
        viewport.scrollLeft = slot * width;
      }
    });
    resizeObserver.observe(viewport);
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
      viewport.removeEventListener("scroll", onViewportScroll);
      viewport.removeEventListener("scrollend", commitScrollPosition);
      resizeObserver.disconnect();
      document.removeEventListener("pointermove", trackPointer);
      document.documentElement.removeEventListener("pointerleave", onWindowLeave);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("blur", onBlur);
      window.clearTimeout(hideTimer);
      window.clearTimeout(rehoverTimer);
      window.clearTimeout(scrollEndFallback);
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
        data-library={app.libraryMode() !== "closed" ? app.libraryMode() : undefined}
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
              <div class="page library-trigger-page" aria-hidden="true" />
              <For each={app.spaces()} keyed={(space) => space.id}>
                {(space, index) => (
                  <SpacePage
                    space={space()}
                    current={currentSlot() === index() + 1}
                  />
                )}
              </For>
              <CreateSpacePage
                current={currentSlot() === createSlot()}
                onCancel={scrollToActiveSpace}
              />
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
              <SpaceSwitcher
                onPickSpace={(id) => {
                  if (id === app.activeSpace().id) scrollToActiveSpace();
                  else app.switchSpace(id);
                }}
              />
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="New space"
                title="New space"
                onClick={() => {
                  if (railShown()) app.addSpace();
                  else scrollToSlot(createSlot());
                }}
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
      <LibraryPage
        current={currentSlot() === 0}
        onSelectSpace={(id) => {
          if (id === app.activeSpace().id) scrollToActiveSpace();
          else app.switchSpace(id);
        }}
        onCreateSpace={() => scrollToSlot(createSlot())}
        onReturnToSpace={scrollToActiveSpace}
      />
    </SidebarContext>
  );
}
