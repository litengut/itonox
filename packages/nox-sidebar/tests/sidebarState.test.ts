import { beforeEach, describe, expect, it, vi } from "vitest";

const prefs = vi.hoisted(() => new Map<string, unknown>());
vi.mock("@nox/core/preferences", async (original) => ({
  ...(await original<object>()),
  readPreference: (key: string) => prefs.get(key),
  writePreference: (key: string, value: unknown) => {
    prefs.set(key, value);
  },
}));

import { createRoot } from "solid-js";
import { libraryThemeId } from "../src/themes";
import { clampSidebarWidth, createSidebarLayout, type SidebarLayoutHost } from "../src/sidebarState";

function setup() {
  const host: SidebarLayoutHost = { activeSpaceId: () => "home", switchSpace: vi.fn() };
  return { layout: createRoot(() => createSidebarLayout(host)), host };
}

beforeEach(() => {
  prefs.clear();
  vi.useRealTimers();
});

describe("layout preferences", () => {
  it("starts from the saved preferences", () => {
    prefs.set("sidebarMode", "compact");
    prefs.set("sidebarCollapsed", "true");
    prefs.set("sidebarCollapsedStyle", "hidden");
    prefs.set("tabLayout", "horizontal");
    const { layout } = setup();
    expect(layout.sidebarMode()).toBe("compact");
    expect(layout.sidebarCollapsed()).toBe(true);
    expect(layout.collapsedStyle()).toBe("hidden");
    expect(layout.tabLayout()).toBe("horizontal");
  });

  it("toggles the compact sidebar, expanding a collapsed one", () => {
    const { layout } = setup();
    layout.setSidebarCollapsed(true);
    layout.toggleSidebar();
    expect(prefs.get("sidebarMode")).toBe("compact");
    layout.toggleSidebar();
    expect(prefs.get("sidebarMode")).toBe("expanded");
    expect(prefs.get("sidebarCollapsed")).toBe(false);
  });

  it("clamps the width and saves it once the dragging pauses", () => {
    vi.useFakeTimers();
    const { layout } = setup();
    layout.setSidebarWidth(10);
    layout.setSidebarWidth(1000);
    expect(prefs.has("sidebarWidth")).toBe(false);
    vi.advanceTimersByTime(200);
    expect(prefs.get("sidebarWidth")).toBe(clampSidebarWidth(1000));
    expect(prefs.get("sidebarWidth")).toBe(420);
  });
});

describe("theme editor", () => {
  it("switches to another space's theme but not the Library's", () => {
    const { layout, host } = setup();
    layout.openThemeEditor("work");
    expect(host.switchSpace).toHaveBeenCalledWith("work");
    expect(layout.editingThemeSpaceId()).toBe("work");

    vi.mocked(host.switchSpace).mockClear();
    layout.openThemeEditor(libraryThemeId);
    layout.openThemeEditor();
    expect(host.switchSpace).not.toHaveBeenCalled();
    expect(layout.editingThemeSpaceId()).toBe("home");
    layout.closeThemeEditor();
    expect(layout.editingThemeSpaceId()).toBeNull();
  });
});
