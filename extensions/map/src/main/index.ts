import { BrowserWindow, type WebContents } from "electron";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { MainExtension, MainExtensionContext } from "@nox/core/mainExtensions";
import type {
  MapAppearanceMode,
  MapAvailability,
  MapFrame,
  MapNativeEvent,
  MapNoteItem,
  MapStyleMode,
} from "../types";

interface NativeAddon {
  create(
    nativeWindowHandle: Buffer,
    onEvent: (json: string) => void,
  ): unknown;
  setFrame(
    handle: unknown,
    x: number,
    y: number,
    width: number,
    height: number,
    cornerRadius: number,
  ): void;
  setVisible(handle: unknown, visible: boolean): void;
  setNotes(handle: unknown, json: string): void;
  setAppearance(handle: unknown, mode: string): void;
  setMapType(handle: unknown, mode: string): void;
  fitAll(handle: unknown): void;
  focusNote(handle: unknown, noteId: string): void;
  destroy(handle: unknown): void;
}

let cachedAddon: NativeAddon | null | undefined;
let loadError: string | undefined;

function candidateAddonPaths(): string[] {
  const here = import.meta.dirname;
  const unpackedHere = here.replace("app.asar", "app.asar.unpacked");
  return [
    path.join(unpackedHere, "nox_apple_maps.node"),
    path.join(here, "nox_apple_maps.node"),
    path.resolve(here, "../../native/build/nox_apple_maps.node"),
    path.resolve(here, "../../../extensions/map/native/build/nox_apple_maps.node"),
    path.resolve(process.cwd(), "extensions/map/native/build/nox_apple_maps.node"),
    path.resolve(process.cwd(), "../../extensions/map/native/build/nox_apple_maps.node"),
  ];
}

function loadAddon(): NativeAddon | null {
  if (cachedAddon !== undefined) return cachedAddon;
  if (process.platform !== "darwin") {
    loadError = "Apple Maps is only available on macOS.";
    cachedAddon = null;
    return null;
  }

  const req = createRequire(import.meta.url);
  for (const candidate of candidateAddonPaths()) {
    if (!existsSync(candidate)) continue;
    try {
      cachedAddon = req(candidate) as NativeAddon;
      return cachedAddon;
    } catch (err) {
      loadError = err instanceof Error ? err.message : String(err);
    }
  }

  if (!loadError) {
    loadError =
      "Apple Maps native module (nox_apple_maps.node) is not built. Run `bun run --cwd extensions/map build:native`.";
  }
  cachedAddon = null;
  return null;
}

/** Resolve `nox://assets/<name>` and `nox://node/<id>/assets/<name>` (or the older `itonox://`) preview images to local file paths for Swift. */
function resolvePreviewImage(
  ext: MainExtensionContext,
  raw: string | undefined,
): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^(?:nox|itonox):\/\/assets\//.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const name = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
      if (name && !name.includes("/") && !name.includes("\\")) {
        return ext.library().sharedAssetPath(name);
      }
    } catch {
      return undefined;
    }
  }
  if (/^(?:nox|itonox):\/\/node\//.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const parts = url.pathname
        .split("/")
        .filter(Boolean)
        .map(decodeURIComponent);
      if (parts.length === 3 && parts[1] === "assets") {
        return ext.library().assetPath(parts[0]!, parts[2]!);
      }
    } catch {
      return undefined;
    }
  }
  return trimmed;
}

export const mapMainExtension: MainExtension = {
  id: "map",
  activateMain(ext) {
    const handles = new Map<number, unknown>();
    const lastFrames = new Map<number, MapFrame>();

    function windowFor(sender: WebContents): BrowserWindow | null {
      const win = BrowserWindow.fromWebContents(sender);
      return win && !win.isDestroyed() ? win : null;
    }

    function hideForWindow(winId: number) {
      const handle = handles.get(winId);
      const addon = loadAddon();
      if (!handle || !addon) return;
      try {
        addon.setVisible(handle, false);
      } catch {}
    }

    function applyFrame(
      sender: WebContents,
      winId: number,
      handle: unknown,
      addon: NativeAddon,
      frame: MapFrame,
    ) {
      lastFrames.set(winId, frame);
      const zoom = sender.isDestroyed() ? 1 : sender.getZoomFactor() || 1;
      addon.setFrame(
        handle,
        (Number(frame.x) || 0) * zoom,
        (Number(frame.y) || 0) * zoom,
        Math.max(0, (Number(frame.width) || 0) * zoom),
        Math.max(0, (Number(frame.height) || 0) * zoom),
        Math.max(0, (Number(frame.cornerRadius) || 0) * zoom),
      );
    }

    function destroyForWindow(winId: number) {
      const handle = handles.get(winId);
      lastFrames.delete(winId);
      if (!handle) return;
      handles.delete(winId);
      try {
        loadAddon()?.destroy(handle);
      } catch (err) {
        ext.log.error("Failed to destroy Apple Maps view:", err);
      }
    }

    function getOrCreateHandle(sender: WebContents): { handle: unknown; addon: NativeAddon; winId: number } | null {
      const addon = loadAddon();
      if (!addon) return null;
      const win = windowFor(sender);
      if (!win) return null;
      const winId = win.id;
      let handle = handles.get(winId);
      if (!handle) {
        const nativeBuf = win.getNativeWindowHandle();
        handle = addon.create(nativeBuf, (json: string) => {
          try {
            const event = JSON.parse(json) as MapNativeEvent;
            if (!sender.isDestroyed()) {
              ext.emit("event", event);
            }
          } catch {}
        });
        handles.set(winId, handle);
        win.once("closed", () => destroyForWindow(winId));
        // Hide the native overlay on renderer reload/navigation so it never
        // stays stranded on top of another view (like All notes).
        sender.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => {
          if (isMainFrame && !isInPlace) hideForWindow(winId);
        });
        sender.on("render-process-gone", () => hideForWindow(winId));
        // Re-apply frame in native points whenever Electron zoom changes.
        sender.on("zoom-changed", () => {
          const frame = lastFrames.get(winId);
          const currentHandle = handles.get(winId);
          if (frame && currentHandle) {
            applyFrame(sender, winId, currentHandle, addon, frame);
          }
        });
      }
      return { handle, addon, winId };
    }

    ext.handle("available", (): MapAvailability => {
      const addon = loadAddon();
      return addon ? { available: true } : { available: false, reason: loadError };
    });

    ext.handle(
      "attach",
      (sender: WebContents): MapAvailability => {
        const pair = getOrCreateHandle(sender);
        if (!pair) {
          return { available: false, reason: loadError ?? "Unable to attach Apple Maps view." };
        }
        return { available: true };
      },
      { sender: true },
    );

    ext.handle(
      "set-frame",
      (sender: WebContents, frame: MapFrame) => {
        const pair = getOrCreateHandle(sender);
        if (!pair || !frame) return;
        applyFrame(sender, pair.winId, pair.handle, pair.addon, frame);
      },
      { sender: true },
    );

    ext.handle(
      "set-visible",
      (sender: WebContents, visible: boolean) => {
        const win = windowFor(sender);
        if (!win) return;
        const handle = handles.get(win.id);
        const addon = loadAddon();
        if (!handle || !addon) return;
        addon.setVisible(handle, Boolean(visible));
      },
      { sender: true },
    );

    ext.handle(
      "set-notes",
      (sender: WebContents, notes: MapNoteItem[]) => {
        const pair = getOrCreateHandle(sender);
        if (!pair || !Array.isArray(notes)) return;
        const resolved = notes.map((item) => ({
          ...item,
          previewImage: resolvePreviewImage(ext, item.previewImage),
        }));
        pair.addon.setNotes(pair.handle, JSON.stringify(resolved));
      },
      { sender: true },
    );

    ext.handle(
      "set-appearance",
      (sender: WebContents, mode: MapAppearanceMode) => {
        const pair = getOrCreateHandle(sender);
        if (!pair) return;
        pair.addon.setAppearance(pair.handle, mode || "auto");
      },
      { sender: true },
    );

    ext.handle(
      "set-map-type",
      (sender: WebContents, mode: MapStyleMode) => {
        const pair = getOrCreateHandle(sender);
        if (!pair) return;
        pair.addon.setMapType(pair.handle, mode || "standard");
      },
      { sender: true },
    );

    ext.handle(
      "fit-all",
      (sender: WebContents) => {
        const win = windowFor(sender);
        if (!win) return;
        const handle = handles.get(win.id);
        const addon = loadAddon();
        if (!handle || !addon) return;
        addon.fitAll(handle);
      },
      { sender: true },
    );

    ext.handle(
      "focus-note",
      (sender: WebContents, noteId: string) => {
        const win = windowFor(sender);
        if (!win) return;
        const handle = handles.get(win.id);
        const addon = loadAddon();
        if (!handle || !addon) return;
        addon.focusNote(handle, String(noteId));
      },
      { sender: true },
    );

    ext.handle(
      "destroy",
      (sender: WebContents) => {
        const win = windowFor(sender);
        if (!win) return;
        destroyForWindow(win.id);
      },
      { sender: true },
    );

    ext.beforeQuit(async () => {
      for (const winId of [...handles.keys()]) {
        destroyForWindow(winId);
      }
    });
  },
};
