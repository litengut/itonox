/** @jsxImportSource @solidjs/web */
import { nox } from "@nox/core/bridge";
import {
  createMenuController,
  Menu,
  MenuContextTrigger,
} from "@ui-sdk/solid/menu";
import {
  ArrowLeft,
  ArrowRight,
  GitBranch,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
} from "lucide";
import { createEffect, createMemo, For, onSettled, Show } from "solid-js";
import { createSignal } from "solid-js";
import { SyncFooter } from "./SyncFooter";
import { NoxLogo } from "@nox/ui/NoxLogo";
import { Button } from "@nox/ui/Button";
import { Icon } from "@nox/ui/Icon";
import { Panel } from "@nox/ui/Panel";
import { isUnclaimedEscape } from "@nox/ui/keys";
import { titleWithKey } from "@nox/core/commands";
import { isMac } from "@nox/ui/Kbd";
import { Essentials } from "./Essentials";
import { LibraryPage } from "./LibraryPage";
import { SearchBox } from "./SearchBox";
import { SidebarMenu } from "./SidebarMenu";
import { SpacePage } from "./SpacePage";
import { SpaceSwitcher } from "./SpaceSwitcher";
import { contextTargetOf, type SidebarState } from "../state";
import {
  claimScrollTint,
  isScrollDrivingTint,
  releaseScrollTint,
  setScrollTint,
  setSpaceTint,
  spaceTint,
  transitionSpaceTint,
  type Tint,
} from "../tint";
import "./sidebar.css";
import { useServices } from "@nox/core/extensions";
import { appBranch } from "@nox/core/branch";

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
  const services = useServices();
  const collapsed = () => services.sidebar.collapsed();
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
        title={titleWithKey(`${collapsed() ? "Expand" : "Collapse"} sidebar`, services.commands.keyLabel("sidebar.toggleCollapsed"))}
        onClick={(event) => {
          services.sidebar.toggleCollapsed();
          // A mouse click (detail > 0) must not leave focus here: the next key
          // press or window switch would draw the keyboard focus ring on it.
          if (event.detail > 0) event.currentTarget.blur();
        }}
      >
        <Icon icon={collapsed() ? PanelLeftOpen : PanelLeftClose} size={16} />
      </Button>
      <Show when={!props.collapsed}>
        <span class="titlebar-spacer">
          <span class="titlebar-brand">
            <NoxLogo class="titlebar-logo" />
          </span>
          <Show when={appBranch}>
            <span class="branch" title={`Branch ${appBranch}`}>
              <Icon icon={GitBranch} size={11} />
              <span>{appBranch}</span>
            </span>
          </Show>
        </span>
      </Show>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Back"
        title="Back"
        disabled={!services.spaces.canGoBack()}
        onClick={() => services.spaces.back()}
      >
        <Icon icon={ArrowLeft} size={16} />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Forward"
        title="Forward"
        disabled={!services.spaces.canGoForward()}
        onClick={() => services.spaces.forward()}
      >
        <Icon icon={ArrowRight} size={16} />
      </Button>
    </>
  );
}

/**
 * The Zen sidebar: search, essentials, one page per space, space switcher.
 * `state` comes from the shell, which provides it as SidebarContext so the
 * horizontal tab strip shares the sidebar's drag and drop.
 */
export function Sidebar(props: { state: SidebarState }) {
  const services = useServices();
  const state = props.state;
  const menu = createMenuController();
  /** Out of the columns and floating over the content on hover (Zen's compact mode). */
  const floating = () =>
    services.sidebar.mode() === "compact" ||
    (collapsed() && services.sidebar.collapsedStyle() === "hidden");
  /** Collapsed to the narrow icon rail. */
  const railed = () => collapsed() && services.sidebar.collapsedStyle() === "rail";
  const collapsed = () => services.sidebar.collapsed();
  const libraryOpen = () => services.sidebar.libraryMode() !== "closed";
  const modeHoverable = () => floating() || railed();
  /**
   * Opens on hover: the hidden sidebar from the window edge, and the icon
   * rail, which widens to the full sidebar over the content (like Zen).
   * Disabled while the Library drawer is open so hovering its left rail never
   * pops the floating sidebar over it.
   */
  const hoverable = () => modeHoverable() && !libraryOpen();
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
    () => [services.spaces.activeKey(), services.spaces.active().id] as const,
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
    (hidden) => nox?.setWindowButtonsVisible?.(!hidden),
  );

  createEffect(modeHoverable, (isFloating) => {
    window.clearTimeout(hideTimer);
    window.clearTimeout(openTimer);
    window.clearTimeout(rehoverTimer);
    setPeek(false);
    // Like Zen: turning compact mode on with the pointer still over the
    // sidebar (on the toggle button) lets it slide away, then brings it back
    // because it is hovered. It hides once the pointer leaves.
    if (isFloating && !libraryOpen() && pointerOverSidebar())
      rehoverTimer = window.setTimeout(() => {
        if (!modeHoverable() || libraryOpen() || !pointerOverSidebar()) return;
        pointerInside = true;
        showPeek();
      }, 280);
  });

  // ------------------------------------------------------------- resize
  function startResize(event: PointerEvent) {
    if (event.button !== 0) return;
    event.preventDefault();
    const pointerId = event.pointerId;
    const handle = event.currentTarget as HTMLElement;
    const root = document.documentElement;
    // Captured so the drag keeps going over iframes (interactive notes). The
    // handle captures (so double-click still reaches it), but snapping to the
    // hidden sidebar or opening the rail peek unmounts it mid-drag: the
    // capture then moves to the root instead of stranding the drag.
    handle.setPointerCapture(pointerId);
    const left = aside.getBoundingClientRect().left;
    root.dataset.resizing = "";
    // Zen's snapping: narrower than ~150px collapses to the rail, dragging the
    // rail wider than that expands it again. Batched to rAF so pointermove
    // never triggers multiple layout passes per frame.
    let pendingX = 0;
    let raf = 0;
    const apply = () => {
      raf = 0;
      const width = pendingX - left;
      if (width < snapWidth) {
        if (!services.sidebar.collapsed()) services.sidebar.setCollapsed(true);
        return;
      }
      if (services.sidebar.collapsed()) services.sidebar.setCollapsed(false);
      services.sidebar.setWidth(clampWidth(width));
    };
    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      pendingX = moveEvent.clientX;
      if (!raf) raf = window.requestAnimationFrame(apply);
    };
    const lost = (lostEvent: PointerEvent) => {
      if (lostEvent.pointerId !== pointerId) return;
      if (!handle.isConnected && !root.hasPointerCapture(pointerId)) {
        try {
          root.setPointerCapture(pointerId);
          return;
        } catch {
          // The pointer is no longer down: end the drag below.
        }
      }
      stop();
    };
    const stop = (stopEvent?: Event) => {
      if (stopEvent instanceof PointerEvent && stopEvent.pointerId !== pointerId)
        return;
      if (raf) {
        window.cancelAnimationFrame(raf);
        apply();
      }
      delete root.dataset.resizing;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("blur", stop);
      document.removeEventListener("lostpointercapture", lost, true);
      if (root.hasPointerCapture(pointerId)) root.releasePointerCapture(pointerId);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("blur", stop);
    document.addEventListener("lostpointercapture", lost, true);
  }

  // ----------------------------------- native horizontal scroll-snap spaces
  // Slot 0 = Library (left end), 1..N = Spaces.
  const activeIndex = createMemo(() =>
    Math.max(
      0,
      services.spaces.state().spaces.findIndex(({ id }) => id === services.spaces.active().id),
    ),
  );
  const [currentSlot, setCurrentSlot] = createSignal(activeIndex() + 1);
  const [libraryPeeking, setLibraryPeeking] = createSignal(false);
  const lastSlot = () => services.spaces.state().spaces.length;

  let syncedSlot = -1;
  let programmaticTarget: number | null = null;
  // During a click/shortcut space switch the tint blends straight from the
  // origin space to the target in lockstep with the smooth scroll, instead of
  // stepping through every space in between or racing ahead of the slide.
  let programmaticTint: {
    from: Tint;
    to: Tint;
    start: number;
    target: number;
  } | null = null;
  function slotTint(slot: number): Tint {
    if (slot <= 0) return services.sidebar.libraryTint();
    const spaces = services.spaces.state().spaces;
    const space = spaces[Math.max(0, Math.min(spaces.length - 1, slot - 1))];
    return space ? spaceTint(space) : services.sidebar.libraryTint();
  }
  function beginProgrammaticTint(targetSlot: number) {
    const width = viewport?.clientWidth ?? 0;
    if (width <= 0) {
      programmaticTint = null;
      return;
    }
    const start = viewport.scrollLeft / width;
    if (Math.abs(targetSlot - start) < 0.01 || start < 0.5) {
      programmaticTint = null;
      return;
    }
    claimScrollTint();
    programmaticTint = {
      from: slotTint(Math.round(start)),
      to: slotTint(targetSlot),
      start,
      target: targetSlot,
    };
  }
  let scrollEndFallback = 0;

  // Chromium fires `scrollend` once momentum and snapping have settled; only
  // fall back to a debounce timer where it is missing.
  const supportsScrollEnd = "onscrollend" in window;
  const restoreSnap = () => viewport?.style.removeProperty("scroll-snap-type");

  // While a swipe is between Space 1 (slot 1) and the Library (slot 0), the
  // sidebar, the content card and the drawer follow the fingers 1:1. Only
  // these three elements get inline transform/opacity, so nothing inherits a
  // per-frame change (a custom property on .shell would restyle Excalidraw's
  // whole subtree every frame).
  let swipeEls: {
    content: HTMLElement | null;
    drawer: HTMLElement | null;
    space1: HTMLElement | null;
  } | null = null;
  let pendingSwipeClear: "open" | "close" | null = null;
  function setLibrarySwipeProgress(progress: number | null) {
    const shell = aside?.closest<HTMLElement>(".shell");
    if (!shell) return;
    if (progress === null) {
      pendingSwipeClear = null;
      if (!swipeEls) return;
      for (const el of [
        aside,
        swipeEls.content,
        swipeEls.drawer,
        swipeEls.space1,
      ]) {
        el?.style.removeProperty("transform");
        el?.style.removeProperty("opacity");
      }
      swipeEls = null;
      // Dropping `transition: none` in the same style pass lets whatever is
      // left (usually a few px) ease into the settled state instead of popping.
      delete shell.dataset.librarySwiping;
      setLibraryPeeking(false);
      return;
    }
    if (!swipeEls) {
      swipeEls = {
        content: shell.querySelector<HTMLElement>(".workbench > .content"),
        drawer: shell.querySelector<HTMLElement>(".library-drawer"),
        space1: (viewport?.children[1] as HTMLElement | undefined) ?? null,
      };
      shell.dataset.librarySwiping = "";
      setLibraryPeeking(true);
    }
    const p = Math.max(0, Math.min(1, progress));
    const width = viewport?.clientWidth ?? 0;
    // Zen motion: Space sidebar stays in place and recedes into the background
    // (scale down + fade) while the Library slides cleanly over it from the left edge.
    aside.style.opacity = Math.max(0, 1 - p * 1.8).toFixed(4);
    aside.style.transform = `scale(${(1 - 0.08 * p).toFixed(4)})`;
    if (swipeEls.space1 && width > 0) {
      swipeEls.space1.style.transform = `translate3d(${(-p * width).toFixed(2)}px, 0, 0)`;
    }
    if (swipeEls.content) {
      swipeEls.content.style.transform = `translate3d(calc(${p.toFixed(4)} * (var(--library-target-w) - var(--content-base-x, var(--sidebar-w, 248px)))), 0, 0)`;
    }
    if (swipeEls.drawer) {
      swipeEls.drawer.style.opacity = "1";
      swipeEls.drawer.style.transform = `translate3d(calc(${(-(1 - p)).toFixed(4)} * var(--library-target-w)), 0, 0)`;
    }
  }
  function finishLibrarySwipe(targetSlot: number) {
    if (!swipeEls) return;
    const wantOpen = targetSlot === 0;
    const modeMatches = wantOpen
      ? services.sidebar.libraryMode() !== "closed"
      : services.sidebar.libraryMode() === "closed";
    if (modeMatches) {
      setLibrarySwipeProgress(null);
      return;
    }
    // Keep the three layers pinned at the exact endpoint until SolidJS flushes
    // data-library / data-open onto the DOM, preventing a 1-frame snap-back.
    setLibrarySwipeProgress(wantOpen ? 1 : 0);
    pendingSwipeClear = wantOpen ? "open" : "close";
  }

  // Swiping on the open Library drawer scrolls the (hidden) space viewport
  // back toward Space 1 by hand, with snapping paused, so closing tracks the
  // fingers exactly like opening. On release it settles on the nearer end.
  let libraryDrag = false;
  let libraryDragTimer = 0;
  let libraryFlick = 0;
  let libraryFlickTimer = 0;
  function endLibraryDrag() {
    libraryDrag = false;
    const width = viewport?.clientWidth ?? 0;
    if (width <= 0) return restoreSnap();
    const pos = viewport.scrollLeft / width;
    if (pos >= 0.998 || pos <= 0.002) {
      const targetSlot = Math.round(pos);
      viewport.scrollLeft = targetSlot * width;
      restoreSnap();
      finishLibrarySwipe(targetSlot);
      return;
    }
    // Snapping comes back in commitScrollPosition once this lands.
    viewport.scrollTo({ left: pos > 0.3 ? width : 0, behavior: "smooth" });
  }
  function onLibraryWheel(event: WheelEvent) {
    if (!viewport) return;
    if (!libraryDrag) {
      if (
        currentSlot() !== 0 ||
        event.deltaX <= 0 ||
        Math.abs(event.deltaX) <= Math.abs(event.deltaY)
      )
        return;
      // Opened from another space: Space 1 isn't what sits behind the drawer,
      // so close on a deliberate flick instead of dragging Space 1 in.
      if (activeIndex() !== 0) {
        libraryFlick += event.deltaX;
        window.clearTimeout(libraryFlickTimer);
        libraryFlickTimer = window.setTimeout(() => (libraryFlick = 0), 140);
        if (libraryFlick >= 48) {
          libraryFlick = 0;
          scrollToActiveSpace();
        }
        return;
      }
      libraryDrag = true;
      programmaticTarget = null;
      programmaticTint = null;
      window.clearTimeout(scrollEndFallback);
      viewport.style.scrollSnapType = "none";
    }
    const width = viewport.clientWidth;
    viewport.scrollLeft = Math.max(
      0,
      Math.min(width, viewport.scrollLeft + event.deltaX),
    );
    window.clearTimeout(libraryDragTimer);
    libraryDragTimer = window.setTimeout(endLibraryDrag, 90);
  }

  // Trackpad swipes between spaces: native mandatory snapping settles at a
  // fixed speed no matter how hard you flick. While the fingers are down the
  // browser scrolls natively (compositor-smooth, passive listener) with
  // snapping paused; once they lift, the OS momentum tail is cut off and the
  // browser's smooth scroll settles on the slot the flick was heading for
  // straight away.
  let swipe: {
    startSlot: number;
    samples: { t: number; dx: number }[];
    released: boolean;
    lastAbs: number;
    decaying: number;
  } | null = null;
  let swipeAxis: "x" | "y" | null = null;
  let swipeAxisTimer = 0;
  let swipeIdleTimer = 0;
  let swipeAnimating = false;
  let glideTarget = 0;
  // The settle defers the space switch to its end so the main content doesn't
  // re-render halfway through.
  let deferSpaceSwitch = false;
  function lockUserScroll(locked: boolean) {
    // overflow hidden stops wheel/momentum scrolling but still allows
    // programmatic scrollLeft writes.
    if (locked) viewport.style.overflowX = "hidden";
    else viewport?.style.removeProperty("overflow-x");
  }
  function cancelSwipeAnim() {
    swipeAnimating = false;
    deferSpaceSwitch = false;
    lockUserScroll(false);
  }
  function swipeVelocity(now: number): number {
    // px/ms over the last ~80ms of finger movement.
    const recent = swipe?.samples.filter(({ t }) => now - t <= 80) ?? [];
    if (recent.length < 2) return 0;
    const span = Math.max(16, now - recent[0]!.t);
    return recent.reduce((sum, { dx }) => sum + dx, 0) / span;
  }
  function releaseSwipe() {
    if (!swipe || swipe.released || !viewport) return;
    swipe.released = true;
    const width = viewport.clientWidth;
    if (width <= 0) {
      swipe = null;
      restoreSnap();
      return;
    }
    lockUserScroll(true);
    const now = performance.now();
    const velocity = swipeVelocity(now);
    const from = viewport.scrollLeft;
    const pos = from / width;
    const minSlot = Math.max(0, Math.min(swipe.startSlot - 1, Math.floor(pos)));
    const maxSlot = Math.min(
      lastSlot(),
      Math.max(swipe.startSlot + 1, Math.ceil(pos)),
    );
    // Project where the flick would coast to; a quick flick always commits.
    let target = Math.round(pos + (velocity * 180) / width);
    if (Math.abs(velocity) > 0.35) {
      target = velocity > 0 ? Math.ceil(pos - 0.02) : Math.floor(pos + 0.02);
    }
    target = Math.max(minSlot, Math.min(maxSlot, target));
    const to = target * width;
    const distance = to - from;
    if (Math.abs(distance) < 0.5) {
      viewport.scrollLeft = to;
      finishSwipe();
      return;
    }
    // Hand the settle to the browser's own (compositor-driven) smooth scroll
    // right as the fingers lift, instead of waiting out the OS momentum tail
    // and then the slow native snap.
    swipeAnimating = true;
    deferSpaceSwitch = true;
    glideTarget = to;
    viewport.scrollTo({ left: to, behavior: "smooth" });
  }
  function finishSwipe() {
    // Keep the released swipe around (with user scrolling locked) so its
    // momentum tail can't move the viewport; the axis timer releases it.
    swipeAnimating = false;
    deferSpaceSwitch = false;
    commitScrollPosition();
  }
  function endSwipeGesture() {
    swipeAxis = null;
    if (swipe?.released && !swipeAnimating) {
      swipe = null;
      lockUserScroll(false);
    }
  }
  function onViewportWheel(event: WheelEvent) {
    if (!viewport || event.ctrlKey || event.deltaMode !== 0) return;
    if (aside?.hasAttribute("data-collapsed")) return;
    const now = performance.now();
    // Lock each gesture to one axis so vertical list scrolling is untouched.
    if (!swipeAxis) {
      if (event.deltaX === 0 && event.deltaY === 0) return;
      swipeAxis = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? "x" : "y";
    }
    window.clearTimeout(swipeAxisTimer);
    swipeAxisTimer = window.setTimeout(endSwipeGesture, 120);
    if (swipeAxis !== "x") return;
    const width = viewport.clientWidth;
    if (width <= 0) return;
    const abs = Math.abs(event.deltaX);
    if (swipe?.released) {
      // Ignore the OS momentum tail of a released swipe; a sharp increase
      // means new fingers on the pad, which starts a fresh swipe.
      if (abs <= swipe.lastAbs * 1.4 + 2) {
        swipe.lastAbs = abs;
        return;
      }
      cancelSwipeAnim();
      swipe = null;
    }
    if (!swipe) {
      window.clearTimeout(scrollEndFallback);
      window.clearTimeout(libraryDragTimer);
      libraryDrag = false;
      programmaticTarget = null;
      programmaticTint = null;
      viewport.style.scrollSnapType = "none";
      swipe = {
        startSlot: Math.round(viewport.scrollLeft / width),
        samples: [],
        released: false,
        lastAbs: abs,
        decaying: 0,
      };
    }
    swipe.samples.push({ t: now, dx: event.deltaX });
    if (swipe.samples.length > 12) swipe.samples.shift();
    // Fingers lifted: macOS hands over to a smoothly decaying momentum stream.
    swipe.decaying = abs < swipe.lastAbs && abs > 0 ? swipe.decaying + 1 : 0;
    swipe.lastAbs = abs;
    window.clearTimeout(swipeIdleTimer);
    if (swipe.decaying >= 3) {
      releaseSwipe();
    } else {
      swipeIdleTimer = window.setTimeout(releaseSwipe, 60);
    }
  }

  function scrollToSlot(slot: number, behavior: ScrollBehavior = "smooth") {
    if (!viewport) return;
    cancelSwipeAnim();
    swipe = null;
    swipeAxis = null;
    window.clearTimeout(scrollEndFallback);
    scrollEndFallback = 0;
    window.clearTimeout(libraryDragTimer);
    libraryDrag = false;
    restoreSnap();
    setLibrarySwipeProgress(null);
    const width = viewport.clientWidth;
    syncedSlot = slot;
    programmaticTarget = behavior === "smooth" ? slot : null;
    if (behavior === "smooth") beginProgrammaticTint(slot);
    else programmaticTint = null;
    setCurrentSlot(slot);
    if (width > 0) {
      if (behavior === "instant") viewport.scrollLeft = slot * width;
      else viewport.scrollTo({ left: slot * width, behavior });
    }
  }

  function scrollToActiveSpace() {
    // When closing from the fixed Library drawer (slot 0), jump viewport
    // instantaneously while the sidebar fades back in so scroll-snap can
    // never pull scrollLeft back to 0.
    const fromLibrary = currentSlot() === 0;
    scrollToSlot(activeIndex() + 1, fromLibrary ? "instant" : "smooth");
    transitionSpaceTint(spaceTint(services.spaces.active()), 220);
  }

  function commitScrollPosition() {
    window.clearTimeout(scrollEndFallback);
    scrollEndFallback = 0;
    // A hand-driven close swipe is still in progress (programmatic scrollLeft
    // writes fire their own scrollend): leave it alone until release.
    if (libraryDrag || (swipe && !swipe.released)) return;
    if (swipeAnimating) {
      // Only the glide's own scrollend settles it, not a stray earlier one.
      if (Math.abs(viewport.scrollLeft - glideTarget) > 1) return;
      swipeAnimating = false;
      deferSpaceSwitch = false;
      // The momentum tail already ended mid-glide: let the user scroll again.
      if (swipeAxis === null) {
        swipe = null;
        lockUserScroll(false);
      }
    }
    restoreSnap();
    programmaticTarget = null;
    programmaticTint = null;
    releaseScrollTint();
    const width = viewport.clientWidth;
    const spaces = services.spaces.state().spaces;
    if (width <= 0 || !spaces.length) {
      setLibrarySwipeProgress(null);
      return;
    }
    const slot = Math.max(
      0,
      Math.min(spaces.length, Math.round(viewport.scrollLeft / width)),
    );
    syncedSlot = slot;
    setCurrentSlot(slot);
    finishLibrarySwipe(slot);
    if (slot >= 1 && slot <= spaces.length) {
      const target = spaces[slot - 1]!;
      if (target.id !== services.spaces.active().id) {
        services.spaces.switchTo(target.id);
      }
      setSpaceTint(spaceTint(target));
    } else if (slot === 0) {
      setSpaceTint(services.sidebar.libraryTint());
    }
  }

  function onViewportScroll() {
    const width = viewport.clientWidth;
    const spaces = services.spaces.state().spaces;
    if (width <= 0 || !spaces.length) return;
    const slotPos = Math.max(
      0,
      Math.min(spaces.length, viewport.scrollLeft / width),
    );
    if (programmaticTint) {
      const { from, to, start, target } = programmaticTint;
      const progress = (slotPos - start) / (target - start);
      setScrollTint(from, to, Math.max(0, Math.min(1, progress)));
    } else if (slotPos < 1) {
      // Between the Library drawer (its own theme) and the first space.
      setScrollTint(services.sidebar.libraryTint(), spaceTint(spaces[0]!), slotPos);
    } else {
      const spacePos = Math.max(0, Math.min(spaces.length - 1, slotPos - 1));
      const lo = Math.floor(spacePos);
      const hi = Math.min(spaces.length - 1, Math.ceil(spacePos));
      setScrollTint(
        spaceTint(spaces[lo]!),
        hi !== lo ? spaceTint(spaces[hi]!) : null,
        spacePos - lo,
      );
    }
    // Drive the Library drawer, sidebar, and main content card 1:1 with the
    // user's fingers while swiping between Space 1 (slot 1) and Library (slot 0).
    if (programmaticTarget === null && slotPos < 0.998 && slotPos > 0.002) {
      pendingSwipeClear = null;
      setLibrarySwipeProgress(1 - slotPos);
    } else if (programmaticTarget === null && slotPos <= 0.002) {
      if (syncedSlot !== 0) {
        syncedSlot = 0;
        setCurrentSlot(0);
      }
      finishLibrarySwipe(0);
    } else {
      finishLibrarySwipe(Math.round(slotPos));
    }
    // Update the main view as soon as a user swipe crosses halfway into another
    // space instead of waiting for `scrollend` after momentum/snap finishes.
    if (programmaticTarget !== null) {
      if (Math.abs(slotPos - programmaticTarget) < 0.02) {
        programmaticTarget = null;
      }
    } else if (slotPos >= 0.998) {
      const nearestSlot = Math.round(slotPos);
      if (nearestSlot !== syncedSlot) {
        if (
          !deferSpaceSwitch &&
          nearestSlot >= 1 &&
          nearestSlot <= spaces.length
        ) {
          const target = spaces[nearestSlot - 1]!;
          syncedSlot = nearestSlot;
          setCurrentSlot(nearestSlot);
          if (target.id !== services.spaces.active().id) {
            services.spaces.switchTo(target.id);
          }
        }
      }
    }
    // Never commit mid-gesture: a debounce firing while the fingers rest
    // halfway would drop the 1:1 progress and pop the layout.
    if (!supportsScrollEnd && !libraryDrag && !swipeAnimating && !swipe) {
      window.clearTimeout(scrollEndFallback);
      scrollEndFallback = window.setTimeout(commitScrollPosition, 160);
    }
  }

  // Return from the wide Library drawer if dismissed from the peeking content card,
  // and release pinned 1:1 swipe styles once data-library has flushed to the DOM.
  createEffect(
    () => services.sidebar.libraryMode(),
    (mode) => {
      if (
        (pendingSwipeClear === "open" && mode !== "closed") ||
        (pendingSwipeClear === "close" && mode === "closed")
      ) {
        pendingSwipeClear = null;
        queueMicrotask(() => {
          if (pendingSwipeClear === null) setLibrarySwipeProgress(null);
        });
      }
      if (mode === "closed" && currentSlot() === 0) {
        scrollToActiveSpace();
      }
    },
  );

  // The palette can open an extension query.
  // Reveal the active space without changing the user's sidebar preferences.
  createEffect(state.revealQuery, (request) => {
    if (!request) return;
    if (currentSlot() !== activeIndex() + 1) scrollToActiveSpace();
    const frame = requestAnimationFrame(() => {
      showPeek();
      requestAnimationFrame(() => {
        const selector = `[data-current] [data-sidebar-query="${CSS.escape(request.expression)}"]`;
        const row = viewport.querySelector<HTMLElement>(selector);
        row?.scrollIntoView({ block: "nearest", inline: "nearest" });
        row?.focus({ preventScroll: true });
      });
    });
    return () => cancelAnimationFrame(frame);
  });

  // Settings live in the Library drawer: opening them (⌘, the palette, a
  // menu) slides the drawer open on its Settings list.
  createEffect(
    () => services.ui.settingsOpen(),
    (open) => {
      if (open && currentSlot() !== 0) scrollToSlot(0);
    },
  );

  // Recolor the window when the Library's own theme is edited while it is open.
  createEffect(
    () => services.sidebar.libraryTint(),
    (tint) => {
      if (currentSlot() === 0 && !isScrollDrivingTint()) setSpaceTint(tint);
    },
  );

  // Dismiss any open floating peek when entering the Library drawer so it
  // doesn't stay stuck on top of the drawer just opened from a compact sidebar.
  createEffect(
    () => currentSlot() === 0,
    (inLibrary) => {
      if (!inLibrary) return;
      window.clearTimeout(hideTimer);
      window.clearTimeout(openTimer);
      window.clearTimeout(rehoverTimer);
      hidePending = false;
      pointerInside = false;
      setPeek(false);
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
      cancelSwipeAnim();
      swipe = null;
      restoreSnap();
      const fromLibrary = syncedSlot === 0;
      syncedSlot = targetSlot;
      programmaticTarget = fromLibrary ? null : targetSlot;
      if (fromLibrary) programmaticTint = null;
      else beginProgrammaticTint(targetSlot);
      setCurrentSlot(targetSlot);
      if (width > 0) {
        if (fromLibrary) viewport.scrollLeft = targetSlot * width;
        else viewport.scrollTo({ left: targetSlot * width, behavior: "smooth" });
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
    viewport.addEventListener("wheel", onViewportWheel, { passive: true });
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
    // Escape always closes the Library, wherever focus is, unless something
    // above it (a dialog, menu, the palette, an input) handled it first.
    const onEscape = (event: KeyboardEvent) => {
      if (!isUnclaimedEscape(event) || currentSlot() !== 0 || services.ui.paletteOpen()) return;
      event.preventDefault();
      scrollToActiveSpace();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keydown", onEscape);
    window.addEventListener("keyup", onKey);
    window.addEventListener("blur", onBlur);
    return () => {
      viewport.removeEventListener("scroll", onViewportScroll);
      viewport.removeEventListener("wheel", onViewportWheel);
      cancelSwipeAnim();
      window.clearTimeout(swipeAxisTimer);
      window.clearTimeout(swipeIdleTimer);
      viewport.removeEventListener("scrollend", commitScrollPosition);
      resizeObserver.disconnect();
      document.removeEventListener("pointermove", trackPointer);
      document.documentElement.removeEventListener("pointerleave", onWindowLeave);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keydown", onEscape);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("blur", onBlur);
      window.clearTimeout(hideTimer);
      window.clearTimeout(rehoverTimer);
      window.clearTimeout(scrollEndFallback);
      window.clearTimeout(libraryDragTimer);
      window.clearTimeout(libraryFlickTimer);
    };
  });

  return (
    <>
      <Show when={floating() && !libraryOpen()}>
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
        data-railed={railed() ? "" : undefined}
        data-collapsed={railed() && !peek() ? "" : undefined}
        data-rail-peek={railed() && peek() ? "" : undefined}
        data-peek={peek() ? "" : undefined}
        data-meta={state.metaHeld() ? "" : undefined}
        data-library={services.sidebar.libraryMode() !== "closed" ? services.sidebar.libraryMode() : undefined}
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
                  title={titleWithKey("Search", services.commands.keyLabel("workbench.palette"))}
                  onClick={() => {
                    services.ui.setPaletteQuery("");
                    services.ui.setPaletteOpen(true);
                  }}
                >
                  <Icon icon={Search} size={16} />
                </Button>
              </div>
            </Show>

            <Panel as="header" class="sidebar-top">
              <Show when={!railShown()}>
                <SearchBox />
              </Show>
              <Essentials />
            </Panel>

            <div class="viewport" ref={viewport}>
              <div class="page library-trigger-page" aria-hidden="true" />
              <For each={services.spaces.state().spaces} keyed={(space) => space.id}>
                {(space, index) => (
                  <SpacePage
                    space={space()}
                    current={currentSlot() === index() + 1}
                  />
                )}
              </For>
            </div>

            <Panel as="footer" class="sidebar-bottom">
              <Show when={!railShown()}>
                <SyncFooter />
              </Show>

              <div class="bottom-bar">
                <Show when={!railShown()}>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Edit theme"
                    title="Edit space theme"
                    onClick={() =>
                      services.sidebar.editingThemeSpaceId()
                        ? services.sidebar.closeThemeEditor()
                        : services.sidebar.openThemeEditor()
                    }
                  >
                    <Icon icon={Palette} size={16} />
                  </Button>
                </Show>
                <SpaceSwitcher
                  onPickSpace={(id) => {
                    if (id === services.spaces.active().id) scrollToActiveSpace();
                    else services.spaces.switchTo(id);
                  }}
                />
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="New space"
                  title="New space"
                  onClick={() => services.spaces.create()}
                >
                  <Icon icon={Plus} size={16} />
                </Button>
              </div>
            </Panel>
          </MenuContextTrigger>
          <SidebarMenu controller={menu} />
        </Menu>
      </aside>
      {/* Outside the aside: the sidebar is its own stacking context below
          .content, which would swallow the half of the handle that hangs
          over the content. */}
      <Show when={!floating() && !libraryOpen() && !(railed() && peek())}>
        <div
          class="resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          aria-valuemin={minWidth}
          aria-valuemax={maxWidth}
          aria-valuenow={railed() ? railWidth : services.sidebar.width()}
          tabindex={0}
          title="Drag to resize, double-click to reset"
          onPointerDown={startResize}
          onDblClick={() => services.sidebar.setWidth(defaultWidth())}
          onKeyDown={(event) => {
            const step = event.shiftKey ? 32 : 12;
            if (event.key === "ArrowLeft" && !railed()) {
              event.preventDefault();
              services.sidebar.setWidth(clampWidth(services.sidebar.width() - step));
            } else if (event.key === "ArrowRight") {
              event.preventDefault();
              if (railed()) services.sidebar.setCollapsed(false);
              else services.sidebar.setWidth(clampWidth(services.sidebar.width() + step));
            }
          }}
        />
      </Show>
      <LibraryPage
        current={currentSlot() === 0}
        peeking={libraryPeeking()}
        onSelectSpace={(id) => {
          if (id === services.spaces.active().id) scrollToActiveSpace();
          else services.spaces.switchTo(id);
        }}
        onCreateSpace={() => services.spaces.create()}
        onReturnToSpace={scrollToActiveSpace}
        onSwipeWheel={onLibraryWheel}
      />
    </>
  );
}
