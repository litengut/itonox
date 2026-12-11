import { isMac } from "./platform";
import {
  eventToKeyCombo,
  getEffectiveKeys,
  SHORTCUT_DEFINITIONS,
} from "./keybindings";
import { extensionDialogOpen } from "./extensions";
import type { AppStore } from "./register";

/**
 * Install the app's keyboard shortcuts on the window (capture phase, so they
 * win over Excalidraw and the inputs). Returns the cleanup.
 */
const canvasCombos = new Set(["Mod+[", "Mod+]"]);

const inCanvas = (event: KeyboardEvent) =>
  event.target instanceof Element && !!event.target.closest(".excalidraw");

export function installShortcuts(app: AppStore): () => void {
  const blocked = () =>
    !!(
      app.form() ||
      app.gitForm() ||
      app.pdfExportOpen() ||
      extensionDialogOpen() ||
      app.editingTag() ||
      document.querySelector('[role="dialog"][aria-modal="true"]:not(.palette)')
    );

  function keydown(event: KeyboardEvent) {
    // AltGr is reported as Ctrl+Alt on Windows and Linux; it types characters.
    if (event.isComposing || event.getModifierState("AltGraph")) return;
    // Let the Shortcuts panel's "Record Keys" / rebind inputs capture any combo.
    if (document.querySelector('[data-recording-keys="true"]')) return;

    const combo = eventToKeyCombo(event);
    if (combo) {
      // Leave Excalidraw its own keys (⌘[ / ⌘] reorder).
      if (canvasCombos.has(combo) && inCanvas(event)) return;

      const overrides = app.keybindings();
      const matched = SHORTCUT_DEFINITIONS.find(
        (def) =>
          def.rebindable && getEffectiveKeys(def.id, overrides).includes(combo),
      );

      if (matched) {
        if (blocked()) return;
        // Close-tab (Mod+W) should always swallow default window-close even when no note is active.
        if (matched.id === "close-tab") {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (app.syncing() || event.repeat) return;
          const cmd = app.commands().find((c) => c.id === "close-tab");
          if (cmd) {
            app.setPaletteOpen(false);
            cmd.run();
          }
          return;
        }
        if (matched.id === "palette") {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (app.syncing() || event.repeat) return;
          app.setPaletteQuery("");
          app.setPaletteOpen(!app.paletteOpen());
          return;
        }
        if (matched.id === "prev-space" || matched.id === "next-space") {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (app.syncing()) return;
          app.setPaletteOpen(false);
          app.switchSpaceBy(matched.id === "next-space" ? 1 : -1);
          return;
        }
        if (matched.id === "toggle-compact") {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (event.repeat) return;
          app.toggleSidebar();
          return;
        }
        if (matched.id === "toggle-sidebar") {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (event.repeat) return;
          app.toggleSidebarCollapsed();
          return;
        }
        const cmd = app.commands().find((c) => c.id === matched.id);
        if (cmd) {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (app.syncing() || event.repeat) return;
          app.setPaletteOpen(false);
          cmd.run();
          return;
        }
      }
    }

    // Built-in tab navigation: ⌘1–9 and Ctrl+Tab / Ctrl+Shift+Tab
    if (event.altKey) return;
    const primary = isMac ? event.metaKey : event.ctrlKey;
    const key = event.key.toUpperCase();
    const cycle = event.ctrlKey && !event.metaKey && event.key === "Tab";
    if (!primary && !cycle) return;

    const digit = !event.shiftKey && /^[1-9]$/.test(key) ? Number(key) : 0;
    if (!digit && !cycle) return;
    if (blocked()) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    if (app.syncing()) return;

    // ⌘1–9 address the open tabs, matching the hints on the tab rows.
    const tabs = cycle ? [...app.pinnedTabs(), ...app.tabs()] : app.tabs();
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
  }

  window.addEventListener("keydown", keydown, true);
  return () => window.removeEventListener("keydown", keydown, true);
}
