import type { ItonoxBridge } from "../../electron/bridge";

/**
 * The preload bridge, claimed once at startup.
 *
 * Preload hands the bridge out a single time (`window.itonoxClaim`), and this
 * module is evaluated before any interactive note's code runs, so that code
 * finds no Git, agent or file access on `window`. In development the claimed
 * bridge survives hot module reloads in `import.meta.hot.data`.
 */
function claim(): ItonoxBridge {
  if (typeof window === "undefined") return null as unknown as ItonoxBridge;
  const hot = import.meta.hot;
  const bridge =
    (hot?.data?.bridge as ItonoxBridge | undefined) ??
    window.itonoxClaim?.() ??
    null;
  if (hot?.data) hot.data.bridge = bridge;
  return bridge as ItonoxBridge;
}

export const itonox: ItonoxBridge = claim();

/** False in tests and plain browsers, where there is no Electron preload. */
export const hasBridge = () => !!itonox;
