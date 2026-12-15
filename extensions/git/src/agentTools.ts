import { defineAgentTool } from "@itonox/core/extensions";
import type { GitState } from "./state";

/** Agent tools of the Git extension. */
export function gitAgentTools(git: GitState) {
  return [
    defineAgentTool({
      name: "sync_git",
      description:
        "Sync notes with the configured Git remote. Runs after your reply finishes, because syncing pauses editing.",
      label: "Queued Git sync",
      commandId: "git.sync",
      inputSchema: {},
      run: (_args, { afterTurn }) => {
        afterTurn(() => void git.sync());
        return { status: "Git sync will start when this reply finishes." };
      },
    }),
  ];
}
