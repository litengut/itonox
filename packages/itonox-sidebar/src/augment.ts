import type { Accessor } from "solid-js";

/** What the sidebar package offers for layout toggles and space dialogs. */
export type SidebarService = {
  toggleCompact: () => void;
  collapsed: Accessor<boolean>;
  toggleCollapsed: () => void;
  collapsedStyle: Accessor<"rail" | "hidden">;
  toggleCollapsedStyle: () => void;
  tabLayout: Accessor<"vertical" | "horizontal">;
  toggleTabLayout: () => void;
  openThemeEditor: (spaceId?: string) => void;
  newSpace: () => void;
};

declare module "@itonox/core/extensions/services" {
  interface Services {
    sidebar: SidebarService;
  }
  interface ServiceOwners {
    sidebar: "sidebar";
  }
}
