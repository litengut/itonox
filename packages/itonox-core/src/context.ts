import { createContext, useContext } from "solid-js";
import type { AppStore } from "./register";

/** The app store. `App` provides it: `<AppContext value={store}>`. */
export const AppContext = createContext<AppStore>();

export function useApp(): AppStore {
  return useContext(AppContext);
}
