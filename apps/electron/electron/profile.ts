import { app } from "electron";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync } from "node:fs";
import path from "node:path";

/**
 * Chooses the user-data folder. The app was called Itonox before; keep its
 * folder so existing settings, the saved notes-folder location, and browser
 * profiles carry over. NOX_USER_DATA (development builds only; ITONOX_USER_DATA
 * still works) runs with separate settings and, through its
 * library-location.json, a separate library: for testing.
 * Call after `app.setName`, and before logging starts.
 */
export function configureUserData() {
  const userDataOverride =
    !app.isPackaged && (process.env.NOX_USER_DATA || process.env.ITONOX_USER_DATA);
  app.setPath(
    "userData",
    userDataOverride || path.join(app.getPath("appData"), "Itonox"),
  );
  return app.getPath("userData");
}

/** Git branch of the checkout this unpackaged build runs from. */
function checkoutBranch() {
  if (app.isPackaged) return undefined;
  const override = (process.env.NOX_BRANCH ?? process.env.ITONOX_BRANCH)?.trim();
  if (override) return override;
  try {
    const branch = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
      cwd: import.meta.dirname,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 2000,
    }).trim();
    return branch && branch !== "HEAD" ? branch : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Gives each branch its own Chromium profile so checkouts of different
 * branches can run side by side without contending for the same localStorage
 * database. The notes library stays shared. Sets the `userData` path to that
 * profile, so call it after `configureUserData` and read the library's
 * user-data folder first.
 */
export function configureProfile() {
  const devUrl = !app.isPackaged && process.env.NOX_DEV_URL;
  const devOrigin =
    devUrl && /^http:\/\/127\.0\.0\.1:\d+\/$/.test(devUrl) ? devUrl : undefined;
  const branch = checkoutBranch();
  const profileBase = devOrigin
    ? path.join(app.getPath("appData"), "Itonox Dev")
    : app.getPath("userData");
  const branchProfile =
    branch && branch !== "main"
      ? `${profileBase} (${branch.replace(/[^\w.-]+/g, "-")})`
      : profileBase;
  if (branchProfile !== profileBase && !existsSync(branchProfile)) {
    try {
      // Start new branch profiles with the base profile's settings.
      cpSync(
        path.join(profileBase, "Local Storage"),
        path.join(branchProfile, "Local Storage"),
        { recursive: true },
      );
    } catch {}
  }
  if (branchProfile !== app.getPath("userData")) {
    app.setPath("userData", branchProfile);
  }
  return { devOrigin, branch };
}
