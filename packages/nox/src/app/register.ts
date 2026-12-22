import type { NoxBridge } from "../bridge";

declare module "@nox/core/register" {
  interface Register {
    bridge: NoxBridge;
  }
}
