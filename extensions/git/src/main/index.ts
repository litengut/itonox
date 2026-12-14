import { defineMainExtension } from "@itonox/core/mainExtensions";
import type { GitApi } from "../types";
import { createGitSync, type GitSync } from "./gitSync";

/** Git's main-process handlers on `ext:git:<method>`. */
export const gitMainExtension = defineMainExtension({
  id: "git",
  activateMain(ext) {
    // One Git sync per library: picking another notes folder replaces it.
    let current: { library: ReturnType<typeof ext.library>; git: GitSync } | undefined;
    const git = () => {
      const library = ext.library();
      if (current?.library !== library)
        current = { library, git: createGitSync(ext.userData, library) };
      return current.git;
    };
    const queued = { queued: true };
    const handlers: { [K in keyof GitApi]: (...args: Parameters<GitApi[K]>) => ReturnType<GitApi[K]> } = {
      settings: () => git().getSyncSettings(),
      configure: (settings) => git().configure(settings),
      sync: () => git().sync(),
      status: () => git().syncStatus(),
      log: (options) => git().history(options),
      test: (settings) => git().testRemote(settings),
      "auto-commit": () => git().autoCommit(),
    };
    // Commit the last edits before quitting so local history has them; never
    // while Git is turned off.
    ext.beforeQuit(async () => {
      if (ext.enabled()) await git().autoCommit();
    });
    for (const [method, fn] of Object.entries(handlers))
      // Testing a remote is network only; everything else touches the library.
      ext.handle(method, fn as (...args: never[]) => unknown, method === "test" ? {} : queued);
  },
});
