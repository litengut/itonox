/** @jsxImportSource @solidjs/web */
import { defineExtension, points } from "@itonox/core/extensions";
import { defineCommand } from "@itonox/core/commands";
import { GitBranch, RefreshCw } from "lucide";
import { createGitState, type GitState } from "./state";
import { GitDialog } from "./ui/GitDialog";
import { GitSettingsSection } from "./ui/GitSettingsSection";
import { createGitSyncProvider } from "./ui/gitSyncProvider";

export const gitExtension = defineExtension({
  id: "git",
  name: "Git sync",
  description:
    "Commit edits to local Git history and sync note files with a Git remote.",
  activate(ext) {
    const { services } = ext;
    const git = createGitState(services);
    ext.contribute(
      points.commands,
      defineCommand({
        id: "git.sync",
        category: "Settings and sync",
        title: "Sync notes with Git",
        icon: RefreshCw,
        agent: {
          name: "sync_git",
          description:
            "Sync notes with the configured Git remote. Runs after your reply finishes, because syncing pauses editing.",
          label: "Queued Git sync",
        },
        run: (_args, ctx) => {
          if (ctx.source !== "agent") return void git.sync();
          ctx.afterTurn(() => void git.sync());
          return { status: "Git sync will start when this reply finishes." };
        },
      }),
    );
    ext.contribute(points.commands, {
      id: "git.settings",
      category: "Settings and sync",
      title: "Git sync settings",
      icon: GitBranch,
      run: () => void git.showSettings(),
    });
    ext.contribute(points.keybindings, { key: "Mod+Shift+G", command: "git.sync", weight: "extension" });
    ext.contribute(points.settingsSections, {
      id: "git",
      label: "Git sync",
      hint: "Remote backup",
      description: "Back up note files and conversations to a Git remote.",
      icon: GitBranch,
      order: 500,
      component: () => <GitSettingsSection state={git} />,
    });
    ext.contribute(points.syncProviders, createGitSyncProvider(services, git));
    ext.contribute(points.dialogs, { component: () => <GitDialog state={git} />, open: () => !!git.form() });
    ext.on("notes.saved", () => git.onSaved());
  },
});
