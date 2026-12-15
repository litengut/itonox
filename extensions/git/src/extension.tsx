/** @jsxImportSource @solidjs/web */
import { defineExtension, points, type ExtensionApp } from "@itonox/core/extensions";
import { GitBranch, RefreshCw } from "lucide";
import { createGitState, type GitState } from "./state";
import { gitAgentTools } from "./agentTools";
import { GitDialog } from "./ui/GitDialog";
import { GitSettingsSection } from "./ui/GitSettingsSection";
import { createGitSyncProvider } from "./ui/gitSyncProvider";

function gitCommands(app: ExtensionApp, git: GitState) {
  return [
    {
      id: "git-sync",
      group: "Settings and sync" as const,
      label: "Sync notes with Git",
      icon: RefreshCw,
      shortcutLabel: app.shortcutLabel("git-sync"),
      run: () => void git.sync(),
    },
    {
      group: "Settings and sync" as const,
      label: "Git sync settings",
      icon: GitBranch,
      run: () => void git.showSettings(),
    },
  ];
}

export const gitExtension = defineExtension({
  id: "git",
  name: "Git sync",
  description:
    "Commit edits to local Git history and sync note files with a Git remote.",
  activate(ext) {
    const { app } = ext;
    const git = createGitState(app);
    ext.registerShortcut(
      {
        id: "git-sync",
        label: "Sync notes with Git",
        category: "Claude & sync",
        defaultKeys: ["Mod+Shift+G"],
        when: "Global",
        rebindable: true,
      },
      "open-settings",
    );
    ext.contribute(points.settingsSections, {
      id: "git",
      label: "Git sync",
      hint: "Remote backup",
      description: "Back up note files and conversations to a Git remote.",
      icon: GitBranch,
      order: 500,
      component: () => <GitSettingsSection state={git} />,
    });
    ext.contribute(points.syncProviders, createGitSyncProvider(app, git));
    ext.registerCommands(() => gitCommands(app, git));
    ext.contribute(points.dialogs, { component: () => <GitDialog state={git} />, open: () => !!git.form() });
    ext.on("notes.saved", () => git.onSaved());
    ext.registerAgentTools(gitAgentTools(git));
  },
});
