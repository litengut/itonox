import { createContext, useContext } from "solid-js";
import type { AppStore } from "./register";

/** The app store. `App` provides it: `<AppContext value={store}>`. */
export const AppContext = createContext<AppStore>();

/**
 * What the note previews read from the app: three members of the store. The
 * interactive sandbox has no store and provides just these.
 */
export type PreviewApp = Pick<AppStore, "notesById" | "appearance" | "open">;
export const PreviewContext = createContext<PreviewApp>();

export function usePreviewApp(): PreviewApp {
  return useContext(PreviewContext);
}

export function useApp(): AppStore {
  return useContext(AppContext);
}
