import {
  ArrowLeft,
  ArrowRight,
  FileText,
  FolderInput,
  Layers,
  Palette,
  PanelLeft,
  PanelTop,
  PenLine,
  Pin,
  PinOff,
  Star,
  X,
} from "lucide";
import { defineExtension, points } from "@itonox/core/extensions";
import { isMac } from "@itonox/core/platform";
import { numberArg, stringArg, type CommandSpec, type KeybindingSpec } from "@itonox/core/commands";
import { spaceIconNodes } from "./model";

/** Tabs, spaces and the sidebar: their commands and keys. */
export const sidebarExtension = defineExtension({
  id: "sidebar",
  name: "Sidebar",
  locked: true,
  activate(ext) {
    const app = ext.app.store;
    const hasTab = "activeTab != none";
    const otherSpaces = () =>
      app
        .spaces()
        .filter((item) => item.id !== app.activeSpace().id)
        .map((item) => ({
          title: item.name,
          args: { id: item.id },
          icon: spaceIconNodes[item.icon] ?? Layers,
        }));
    const tabId = () => app.active();

    const commands: CommandSpec[] = [
      {
        id: "sidebar.toggleCompact",
        category: "Workspace",
        title: "Toggle compact mode",
        icon: PanelLeft,
        run: () => app.toggleSidebar(),
      },
      {
        id: "sidebar.toggleCollapsed",
        category: "Workspace",
        get title() {
          return app.sidebarCollapsed() ? "Expand sidebar" : "Collapse sidebar";
        },
        icon: PanelLeft,
        run: () => app.toggleSidebarCollapsed(),
      },
      {
        id: "sidebar.toggleCollapsedStyle",
        category: "Workspace",
        get title() {
          return app.collapsedStyle() === "rail"
            ? "Hide sidebar when collapsed"
            : "Collapse to icon rail";
        },
        icon: PanelLeft,
        run: () => app.toggleCollapsedStyle(),
      },
      {
        id: "sidebar.toggleTabLayout",
        category: "Workspace",
        get title() {
          return app.tabLayout() === "horizontal"
            ? "Show tabs in the sidebar"
            : "Show tabs on top (horizontal tabs)";
        },
        icon: PanelTop,
        run: () => app.toggleTabLayout(),
      },
      {
        id: "tabs.reopen",
        category: "Workspace",
        title: "Reopen closed tab",
        icon: FileText,
        run: () => app.reopenTab(),
      },
      {
        id: "tabs.keep",
        category: "Current tab",
        title: "Keep tab open",
        icon: Pin,
        when: hasTab,
        run: () => {
          const id = tabId();
          if (id) app.keepTab(id);
        },
      },
      {
        id: "tabs.close",
        category: "Current tab",
        title: "Close tab",
        icon: X,
        when: hasTab,
        run: () => {
          const id = tabId();
          if (id) app.closeTab(id);
        },
      },
      {
        id: "tabs.pin",
        category: "Spaces",
        get title() {
          const id = tabId();
          return id && app.activeSpace().pinned.includes(id) ? "Unpin tab" : "Pin tab in space";
        },
        get icon() {
          const id = tabId();
          return id && app.activeSpace().pinned.includes(id) ? PinOff : Pin;
        },
        when: hasTab,
        run: () => {
          const id = tabId();
          if (id) app.togglePin(id);
        },
      },
      {
        id: "tabs.essential",
        category: "Spaces",
        get title() {
          const id = tabId();
          return id && app.spacesState().essentials.includes(id)
            ? "Remove from Essentials"
            : "Add to Essentials";
        },
        icon: Star,
        when: hasTab,
        run: () => {
          const id = tabId();
          if (id) app.toggleEssential(id);
        },
      },
      {
        id: "tabs.moveToSpace",
        category: "Spaces",
        title: "Move tab to space",
        icon: FolderInput,
        when: `${hasTab} && spaceCount > 1`,
        choices: otherSpaces,
        run: (args) => {
          const id = tabId();
          if (id) app.moveTabToSpace(id, stringArg(args, "id"));
        },
      },
      {
        id: "tabs.switchTo",
        category: "Navigation",
        title: "Switch to tab 1–8 / last tab",
        palette: false,
        run: (args) => {
          // ⌘1–9 address the open tabs, matching the hints on the tab rows; 9 is the last.
          const index = numberArg(args, "index");
          const tabs = app.tabs();
          const target = index === 9 ? tabs.at(-1) : tabs[index - 1];
          if (target) app.open(target.id);
        },
      },
      {
        id: "tabs.cycle",
        category: "Navigation",
        title: "Next / previous tab",
        palette: false,
        run: (args) => {
          const step = numberArg(args, "step") < 0 ? -1 : 1;
          const tabs = [...app.pinnedTabs(), ...app.tabs()];
          if (!tabs.length) return;
          const index = tabs.findIndex((tab) => tab.id === app.active());
          const start = index < 0 && step === -1 ? 0 : index;
          const target = tabs[(start + step + tabs.length) % tabs.length];
          if (target) app.open(target.id);
        },
      },
      {
        id: "spaces.new",
        category: "Spaces",
        title: "New space",
        icon: Layers,
        run: () => app.addSpace(),
      },
      {
        id: "spaces.next",
        category: "Spaces",
        title: "Next space",
        icon: ArrowRight,
        run: () => void app.switchSpaceBy(1),
      },
      {
        id: "spaces.previous",
        category: "Spaces",
        title: "Previous space",
        icon: ArrowLeft,
        run: () => void app.switchSpaceBy(-1),
      },
      {
        id: "spaces.switch",
        category: "Spaces",
        title: "Switch to space",
        icon: Layers,
        when: "spaceCount > 1",
        choices: otherSpaces,
        run: (args) => app.switchSpace(stringArg(args, "id")),
      },
      {
        id: "spaces.editTheme",
        category: "Spaces",
        title: "Edit space theme",
        icon: Palette,
        run: () => app.openThemeEditor(app.activeSpace().id),
      },
      {
        id: "spaces.rename",
        category: "Spaces",
        title: "Rename space",
        icon: PenLine,
        run: () => {
          const space = app.activeSpace();
          app.ask({
            title: "Rename space",
            label: "Space name",
            value: space.name,
            confirm: (value) => {
              const name = value.trim();
              if (!name) throw new Error("Enter a space name.");
              app.editSpace(space.id, { name });
            },
          });
        },
      },
    ];

    const digits = Array.from({ length: 9 }, (_, i): KeybindingSpec => ({
      key: `Mod+${i + 1}`,
      command: "tabs.switchTo",
      args: { index: i + 1 },
    }));
    const cycle: KeybindingSpec[] = isMac
      ? [
          { key: "Ctrl+Tab", command: "tabs.cycle", args: { step: 1 } },
          { key: "Ctrl+Shift+Tab", command: "tabs.cycle", args: { step: -1 } },
        ]
      : [
          { key: "Mod+Tab", command: "tabs.cycle", args: { step: 1 } },
          { key: "Mod+Shift+Tab", command: "tabs.cycle", args: { step: -1 } },
        ];
    const keys: KeybindingSpec[] = [
      { key: "Ctrl+Alt+C", command: "sidebar.toggleCompact", allow: ["syncing"] },
      { key: "Mod+Shift+B", command: "sidebar.toggleCompact", allow: ["syncing"] },
      { key: "Mod+Shift+E", command: "sidebar.toggleCollapsed", allow: ["syncing"] },
      { key: "Mod+Shift+T", command: "tabs.reopen" },
      { key: "Mod+W", command: "tabs.close" },
      { key: "Mod+S", command: "tabs.keep", when: hasTab },
      { key: "Mod+Alt+ArrowLeft", command: "spaces.previous", allow: ["repeat"] },
      { key: "Mod+Alt+ArrowRight", command: "spaces.next", allow: ["repeat"] },
      ...digits,
      ...cycle,
    ];

    for (const command of commands) ext.contribute(points.commands, command);
    for (const key of keys) ext.contribute(points.keybindings, key);
  },
});
