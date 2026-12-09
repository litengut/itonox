import { isMac } from "./helpers";
import type { AppStore } from "./types";

/**
 * Install the app's keyboard shortcuts on the window (capture phase, so they
 * win over Excalidraw and the inputs). Returns the cleanup.
 */
export function installShortcuts(app: AppStore): () => void {
  const blocked = () =>
    !!(
      app.form() ||
      app.gitForm() ||
      app.oneNoteExportOpen() ||
      app.deleteOneNoteTarget() ||
      app.editingTag() ||
      document.querySelector('[role="dialog"][aria-modal="true"]:not(.palette)')
    );

  function keydown(event: KeyboardEvent) {
    if (event.isComposing) return;

    // Space switching uses Alt, so handle it before the Alt bail-out below.
    if (
      event.altKey &&
      !event.shiftKey &&
      (event.metaKey || event.ctrlKey) &&
      (event.key === "ArrowRight" || event.key === "ArrowLeft")
    ) {
      if (blocked()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (app.syncing()) return;
      app.setPaletteOpen(false);
      app.switchSpaceBy(event.key === "ArrowRight" ? 1 : -1);
      return;
    }

    // Zen's sidebar shortcuts: Ctrl+Alt+C (compact mode), Ctrl+Alt+Z (collapse).
    // Alt changes `key` on macOS, so match the physical key.
    if (
      event.ctrlKey &&
      event.altKey &&
      !event.shiftKey &&
      !event.metaKey &&
      (event.code === "KeyC" || event.code === "KeyZ")
    ) {
      if (blocked()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      if (event.code === "KeyC") app.toggleSidebar();
      else app.toggleSidebarCollapsed();
      return;
    }

    if (event.altKey || event.getModifierState("AltGraph")) return;
    const primary = isMac ? event.metaKey : event.ctrlKey;
    const key = event.key.toUpperCase();
    const cycle = event.ctrlKey && !event.metaKey && event.key === "Tab";
    if (!primary && !cycle) return;

    const digit = !event.shiftKey && /^[1-9]$/.test(key) ? Number(key) : 0;
    const shortcut = event.shiftKey ? `Shift+${key}` : key === "N" ? "T" : key;
    const command = app.commands().find((item) => item.shortcut === shortcut);
    if (!command && !digit && !cycle && shortcut !== "K" && shortcut !== "W")
      return;
    if (blocked()) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    if (app.syncing() || (event.repeat && !cycle && !digit)) return;
    if (shortcut === "K") {
      app.setPaletteQuery("");
      app.setPaletteOpen(!app.paletteOpen());
      return;
    }

    if (cycle || digit) {
      const tabs = [...app.pinnedTabs(), ...app.tabs()];
      if (!tabs.length) return;
      const active = app.active();
      const index = tabs.findIndex((tab) => tab.id === active);
      const step = event.shiftKey ? -1 : 1;
      const start = index < 0 && step === -1 ? 0 : index;
      const target = cycle
        ? tabs[(start + step + tabs.length) % tabs.length]
        : digit === 9
        ? tabs.at(-1)
        : tabs[digit - 1];
      if (target) {
        app.setPaletteOpen(false);
        app.open(target.id);
      }
      return;
    }
    if (command) {
      app.setPaletteOpen(false);
      command.run();
    }
  }

  window.addEventListener("keydown", keydown, true);
  return () => window.removeEventListener("keydown", keydown, true);
}
