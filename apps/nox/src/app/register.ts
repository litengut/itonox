import type { ItonoxBridge } from "../../electron/bridge";
import type { AppStore as Store } from "@itonox/store/types";

// Aliased: inside the augmentation, the module's own `AppStore` would shadow the import.
declare module "@itonox/core/register" {
  interface Register {
    store: Store;
    bridge: ItonoxBridge;
  }
}
