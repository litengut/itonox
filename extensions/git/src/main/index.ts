import { defineMainExtension } from "@itonox/core/mainExtensions";
import type { GitApi } from "../types";
import { createGitHub } from "./github";
import { createGitSync, type GitSync } from "./gitSync";

/** Git's main-process handlers on `ext:git:<method>`. */
export const gitMainExtension = defineMainExtension({
  id: "git",
  activateMain(ext) {
    const github = createGitHub(ext.userData);
    // One Git sync per library: picking another notes folder replaces it.
    let current: { library: ReturnType<typeof ext.library>; git: GitSync } | undefined;
    const git = () => {
      const library = ext.library();
      if (current?.library !== library)
        current = { library, git: createGitSync(ext.userData, library, github.gitEnv) };
      return current.git;
    };
    const queued = { queued: true };
    const handlers: { [K in keyof GitApi]: (...args: Parameters<GitApi[K]>) => ReturnType<GitApi[K]> } = {
      "sign-in": () => github.start(),
      "finish-sign-in": () => github.finish(),
      repos: () => github.repositories(),
      connect: async (choice) => {
        const remote = await github.repository(choice);
        await git().configure({ remote, branch: "main", autoCommit: true });
      },
      "use-remote": async (remote) => {
        await git().configure({ remote, branch: "main", autoCommit: true });
      },
      disconnect: async () => {
        await git().configure({ remote: "", branch: "main", autoCommit: true });
      },
      "cancel-sign-in": async () => github.cancel(),
      "sign-out": async () => {
        await github.signOut();
        await git().configure({ remote: "", branch: "main", autoCommit: true });
      },
      sync: () => git().sync(),
      status: async () => ({ ...(await git().syncStatus()), account: await github.account() }),
      log: (options) => git().history(options),
      "auto-commit": () => git().autoCommit(),
    };
    // Commit the last edits before quitting so local history has them; never
    // while Git is turned off.
    ext.beforeQuit(async () => {
      if (ext.enabled()) await git().autoCommit();
    });
    // Signing in waits on the browser, so it must not hold the library queue.
    const unqueued = new Set(["sign-in", "finish-sign-in", "cancel-sign-in"]);
    for (const [method, fn] of Object.entries(handlers))
      ext.handle(method, fn as (...args: never[]) => unknown, unqueued.has(method) ? {} : queued);
  },
});
