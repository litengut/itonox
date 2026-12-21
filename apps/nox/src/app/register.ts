import type { NoxBridge } from "../../electron/bridge";
import type { AppStore as Store } from "@nox/store/types";

// Aliased: inside the augmentation, the module's own `AppStore` would shadow the import.
declare module "@nox/core/register" {
  interface Register {
    store: Store;
    bridge: NoxBridge;
  }
}
