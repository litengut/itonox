import { createSignal } from "solid-js";
import { readPreference, writePreference } from "@nox/core/preferences";
import {
  defaultLibraryTint,
  libraryThemeId,
  parseCustomTheme,
  type SpaceCustomTheme,
} from "./themes";

export const sidebarModeKey = "sidebarMode";
export const sidebarWidthKey = "sidebarWidth";
export const sidebarCollapsedKey = "sidebarCollapsed";
export const sidebarCollapsedStyleKey = "sidebarCollapsedStyle";
export const tabLayoutKey = "tabLayout";

export const minSidebarWidth = 200;
export const maxSidebarWidth = 420;

export type SidebarMode = "expanded" | "compact";

/** What collapsing the sidebar leaves behind: an icon rail or nothing. */
export type SidebarCollapsedStyle = "rail" | "hidden";

/**
 * Where open tabs live: in the sidebar under the tags ("vertical"), or as a
 * browser-style strip above the content with only tags in the sidebar.
 */
export type TabLayout = "vertical" | "horizontal";

/** Whether the sidebar's leftmost Library drawer is open, and in which layout. */
export type LibraryMode = "closed" | "compact" | "wide" | "settings";

export function clampSidebarWidth(width: number) {
  return Math.round(Math.max(minSidebarWidth, Math.min(maxSidebarWidth, width)));
}

export function loadSidebarWidth() {
  const saved = Number(
    readPreference(sidebarWidthKey),
  );
  return Number.isFinite(saved) && saved > 0
    ? clampSidebarWidth(saved)
    : Math.max(208, Math.min(296, Math.round(window.innerWidth * 0.23)));
}

/** What the sidebar's layout needs from the app. */
export type SidebarLayoutHost = {
  /** The shown space's ID. */
  activeSpaceId: () => string;
  switchSpace: (id: string) => void;
};

/**
 * How the sidebar is laid out (mode, collapsing, tab layout, width), the
 * Library drawer and its tint, and which theme the theme editor is open on.
 * The layout is saved as preferences.
 */
export function createSidebarLayout(host: SidebarLayoutHost) {
  const [libraryMode, setLibraryMode] = createSignal<LibraryMode>("closed");
  const [editingThemeSpaceId, setEditingThemeSpaceId] = createSignal<
    string | null
  >(null);
  const [sidebarMode, setSidebarModeSignal] = createSignal<SidebarMode>(
    readPreference(sidebarModeKey) === "compact"
      ? "compact"
      : "expanded",
  );
  const [sidebarCollapsed, setSidebarCollapsedSignal] = createSignal(
    readPreference(
      sidebarCollapsedKey
    ) === true ||
      readPreference(
        sidebarCollapsedKey
      ) === "true",
  );
  const [collapsedStyle, setCollapsedStyleSignal] =
    createSignal<SidebarCollapsedStyle>(
      readPreference(
        sidebarCollapsedStyleKey
      ) === "hidden"
        ? "hidden"
        : "rail",
    );
  const [tabLayout, setTabLayoutSignal] = createSignal<TabLayout>(
    readPreference(tabLayoutKey) === "horizontal"
      ? "horizontal"
      : "vertical",
  );
  const [sidebarWidth, setSidebarWidthSignal] = createSignal(
    loadSidebarWidth(),
  );

  // The Library drawer has its own theme, separate from every space's.
  const [libraryTint, setLibraryTintSignal] = createSignal<SpaceCustomTheme>(
    parseCustomTheme(readPreference("libraryTheme")) ??
      defaultLibraryTint(),
  );
  const setLibraryTint = (tint: SpaceCustomTheme) => {
    setLibraryTintSignal(tint);
    writePreference("libraryTheme", tint);
  };

  const setSidebarMode = (mode: SidebarMode) => {
    setSidebarModeSignal(mode);
    writePreference(sidebarModeKey, mode);
  };
  const toggleSidebar = () => {
    if (sidebarMode() === "compact") {
      setSidebarMode("expanded");
      if (sidebarCollapsed()) setSidebarCollapsed(false);
    } else {
      setSidebarMode("compact");
    }
  };
  const setSidebarCollapsed = (collapsed: boolean) => {
    setSidebarCollapsedSignal(collapsed);
    writePreference(sidebarCollapsedKey, collapsed);
  };
  const toggleSidebarCollapsed = () => {
    if (sidebarMode() === "compact") {
      setSidebarMode("expanded");
      setSidebarCollapsed(false);
      return;
    }
    setSidebarCollapsed(!sidebarCollapsed());
  };
  const setCollapsedStyle = (style: SidebarCollapsedStyle) => {
    setCollapsedStyleSignal(style);
    writePreference(
      sidebarCollapsedStyleKey,
      style
    );
  };
  const toggleCollapsedStyle = () =>
    setCollapsedStyle(collapsedStyle() === "rail" ? "hidden" : "rail");
  const setTabLayout = (layout: TabLayout) => {
    setTabLayoutSignal(layout);
    writePreference(tabLayoutKey, layout);
  };
  const toggleTabLayout = () =>
    setTabLayout(tabLayout() === "horizontal" ? "vertical" : "horizontal");
  let sidebarWidthTimer: ReturnType<typeof setTimeout> | undefined;
  const setSidebarWidth = (width: number) => {
    const value = clampSidebarWidth(width);
    setSidebarWidthSignal(value);
    clearTimeout(sidebarWidthTimer);
    sidebarWidthTimer = setTimeout(() => {
      sidebarWidthTimer = undefined;
      writePreference(sidebarWidthKey, value);
    }, 200);
  };

  const openThemeEditor = (spaceId?: string) => {
    const target = spaceId ?? host.activeSpaceId();
    if (target !== libraryThemeId && target !== host.activeSpaceId())
      host.switchSpace(target);
    setEditingThemeSpaceId(target);
  };
  const closeThemeEditor = () => setEditingThemeSpaceId(null);

  return {
    sidebarMode,
    setSidebarMode,
    toggleSidebar,
    sidebarCollapsed,
    setSidebarCollapsed,
    toggleSidebarCollapsed,
    collapsedStyle,
    setCollapsedStyle,
    toggleCollapsedStyle,
    tabLayout,
    setTabLayout,
    toggleTabLayout,
    sidebarWidth,
    setSidebarWidth,
    libraryMode,
    setLibraryMode,
    libraryTint,
    setLibraryTint,
    editingThemeSpaceId,
    openThemeEditor,
    closeThemeEditor,
  };
}

export type SidebarLayout = ReturnType<typeof createSidebarLayout>;
