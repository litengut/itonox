import { app, BrowserWindow } from "electron";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { logger } from "./logger";
import { legacyStoragePath } from "./protocol";

/**
 * The packaged app used to load from `itonox://app`, and browser storage
 * belongs to an origin, so `nox://app` would start without the session, the
 * palette's memory and interactive notes' device-only state. Copy the old
 * origin's localStorage over once per profile (keys already set on the new
 * origin win). public/boot.js then renames the `itonox`-prefixed keys.
 */
async function moveLegacyStorage() {
  const done = path.join(app.getPath("userData"), "storage-moved-to-nox");
  if (existsSync(done)) return;
  const window = new BrowserWindow({
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  try {
    await window.loadURL(`itonox://app${legacyStoragePath}`);
    const entries: unknown = await window.webContents.executeJavaScript(
      "Object.entries(localStorage)",
    );
    if (Array.isArray(entries) && entries.length) {
      await window.loadURL(`nox://app${legacyStoragePath}`);
      await window.webContents.executeJavaScript(
        `for (const [key, value] of ${JSON.stringify(entries)})
           if (localStorage.getItem(key) === null) localStorage.setItem(key, value);`,
      );
    }
    await fs.writeFile(done, "");
    logger.info(`Moved ${Array.isArray(entries) ? entries.length : 0} storage keys to nox://app.`);
  } catch (error) {
    logger.warn("Could not move browser storage from itonox://app:", error);
  } finally {
    window.destroy();
  }
}
let legacyStorageMove: Promise<void> | undefined;
/** Moves the legacy storage once per run; later calls share the first one's result. */
export const legacyStorageMoved = () => (legacyStorageMove ??= moveLegacyStorage());
