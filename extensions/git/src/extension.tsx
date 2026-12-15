/** @jsxImportSource @solidjs/web */
import { defineExtension, type ExtensionApp } from "@itonox/core/extensions";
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
  activate(ext, app) {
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
    ext.registerSettingsSection({
      id: "git",
      label: "Git sync",
      hint: "Remote backup",
      description: "Back up note files and conversations to a Git remote.",
      icon: GitBranch,
      component: () => <GitSettingsSection state={git} />,
    });
    ext.registerSyncProvider(createGitSyncProvider(app, git));
    ext.registerCommands(() => gitCommands(app, git));
    ext.registerDialog({ component: () => <GitDialog state={git} />, open: () => !!git.form() });
    ext.registerOnSaved(git.onSaved);
    ext.registerAgentTools(gitAgentTools(git));
  },
});
