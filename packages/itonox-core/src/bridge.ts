import type { AppBridge } from "./register";

/**
 * The preload bridge, claimed once at startup.
 *
 * Preload hands the bridge out a single time (`window.itonoxClaim`), and this
 * module is evaluated before any interactive note's code runs, so that code
 * finds no Git, agent or file access on `window`. In development the claimed
 * bridge survives hot module reloads in `import.meta.hot.data`.
 */
function claim(): AppBridge | null {
  if (typeof window === "undefined") return null;
  const hot = import.meta.hot;
  const bridge =
    (hot?.data?.bridge as AppBridge | undefined) ??
    window.itonoxClaim?.() ??
    null;
  if (hot?.data) hot.data.bridge = bridge;
  return bridge;
}

/**
 * Typed as present: Electron always provides it, and the app's code never runs
 * without it. Only tests and plain browsers lack it; `hasBridge()` guards those.
 */
export const itonox = claim() as AppBridge;

/** False in tests and plain browsers, where there is no Electron preload. */
export const hasBridge = () => !!itonox;
