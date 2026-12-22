import type { Accessor } from "solid-js";
import type { SpaceCustomTheme } from "./themes";
import type { LibraryMode } from "./sidebarState";

declare module "@nox/core/extensions/services" {
  /**
   * The sidebar's layout, the Library drawer and the theme editor (what the
   * sidebar package adds to the interface `@nox/core` declares for it).
   */
  interface SidebarService {
    /** Toggles compact mode: the sidebar hides until the left edge is hovered. */
    toggleCompact: () => void;
    toggleCollapsed: () => void;
    toggleCollapsedStyle: () => void;
    toggleTabLayout: () => void;
    width: Accessor<number>;
    setWidth: (width: number) => void;
    libraryMode: Accessor<LibraryMode>;
    setLibraryMode: (mode: LibraryMode) => void;
    /** Theme of the Library drawer, separate from every space's theme. */
    libraryTint: Accessor<SpaceCustomTheme>;
    setLibraryTint: (tint: SpaceCustomTheme) => void;
    /** Space id whose theme editor is open, or null. */
    editingThemeSpaceId: Accessor<string | null>;
    /** Opens the theme editor for a space, or for the Library (`libraryThemeId`). */
    openThemeEditor: (spaceId?: string) => void;
    closeThemeEditor: () => void;
  }
}
