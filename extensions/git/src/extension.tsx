/** @jsxImportSource @solidjs/web */
import { defineExtension, points } from "@nox/core/extensions";
import { defineCommand } from "@nox/core/commands";
import { GitBranch, RefreshCw } from "lucide";
import { lazy } from "solid-js";
import { createGitState, type GitState } from "./state";
import { createGitSyncProvider } from "./ui/gitSyncProvider";

const GitSettingsSection = lazy(() => import("./ui/GitSettingsSection"), {
  export: "GitSettingsSection",
});

export const gitExtension = defineExtension({
  id: "git",
  name: "Git sync",
  description:
    "Commit edits to local Git history and sync notes with GitHub or any Git remote.",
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
            "Sync notes with the connected Git remote. Runs after your reply finishes, because syncing pauses editing.",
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
      run: () => services.ui.openSettings("git"),
    });
    ext.contribute(points.keybindings, { key: "Mod+Shift+G", command: "git.sync", weight: "extension" });
    ext.contribute(points.settingsSections, {
      id: "git",
      label: "Git sync",
      hint: "Remote backup",
      description: "Back up notes and conversations to GitHub or any Git remote.",
      icon: GitBranch,
      order: 500,
      component: () => <GitSettingsSection state={git} />,
    });
    ext.contribute(points.syncProviders, createGitSyncProvider(services, git));
    ext.on("notes.saved", () => git.onSaved());
  },
});
