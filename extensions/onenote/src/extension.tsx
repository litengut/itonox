/** @jsxImportSource @solidjs/web */
import { defineExtension, type ExtensionApp } from "@itonox/core/extensions";
import { registerDefaultQuery } from "@itonox/core/spaces";
import { registerTreeDecorator } from "@itonox/sidebar/treeDecorators";
import { registerTagGroup } from "@itonox/tags/tagGroups";
import { registerTagParents } from "@itonox/tags/tagParents";
import { Cloud, NotebookTabs, RefreshCw, Search, Upload } from "lucide";
import { createEffect } from "solid-js";
import { OneNoteDeleteDialog } from "./ui/OneNoteDeleteDialog";
import {
  OneNoteExportDialog,
  oneNoteExportOpen,
  setOneNoteExportOpen,
} from "./ui/OneNoteExportDialog";
import {
  OneNoteMappingDialog,
  oneNoteMappingOpen,
  openOneNoteMappingDebug,
} from "./ui/OneNoteMappingDialog";
import { createOneNoteActions } from "./actions";
import { registerOneNoteProperties } from "./properties";
import { oneNoteGroupTags, oneNoteParents } from "./tags";
import { oneNoteTreeDecorator } from "./tree";
import { createOneNoteSyncProvider } from "./ui/OneNoteSyncProvider";
import {
  createOneNoteSettings,
  OneNoteConflictBanner,
  OneNoteSettingsSection,
  pullFromOneNote,
  syncFromSettings,
} from "./ui/OneNoteUI";

/** The Settings section: sign-in, notebooks and sync. */
function OneNoteSettingsPanel(props: { setBusy: (busy: boolean) => void }) {
  const settings = createOneNoteSettings();
  createEffect(
    () => !!settings.busy(),
    (busy) => props.setBusy(busy),
  );
  return <OneNoteSettingsSection settings={settings} />;
}

function oneNoteCommands(app: ExtensionApp) {
  const note = app.activeNote();
  return [
    {
      group: "Settings and sync" as const,
      label: "Sync OneNote notebooks",
      icon: RefreshCw,
      run: () => syncFromSettings(app),
    },
    {
      group: "Settings and sync" as const,
      label: "Force sync OneNote notebooks",
      icon: RefreshCw,
      run: () => syncFromSettings(app, "force"),
    },
    {
      group: "Settings and sync" as const,
      label: "Pull from OneNote (download only)",
      icon: RefreshCw,
      run: () => void pullFromOneNote(app),
    },
    ...(note?.oneNote && note.kind === "canvas"
      ? [
          {
            group: "Settings and sync" as const,
            label: "Debug OneNote mapping",
            icon: Search,
            run: openOneNoteMappingDebug,
          },
        ]
      : []),
    ...(note?.kind === "canvas"
      ? [
          {
            group: "Canvas" as const,
            label: "Export canvas to OneNote",
            icon: Upload,
            run: () => setOneNoteExportOpen(true),
          },
        ]
      : []),
  ];
}

export const oneNoteExtension = defineExtension({
  id: "onenote",
  name: "OneNote sync",
  description: "Sync canvases with OneNote notebooks on SharePoint.",
  activate(ext, app) {
    const actions = createOneNoteActions(app);
    ext.registerSettingsSection({
      id: "onenote",
      label: "OneNote sync",
      hint: "Notebooks & account",
      description: "Sign in, pick notebooks and keep them in sync with OneNote.",
      icon: Cloud,
      component: OneNoteSettingsPanel,
    });
    ext.registerSyncProvider(createOneNoteSyncProvider(app));
    ext.registerCommands(() => oneNoteCommands(app));
    ext.registerNoteBanner(OneNoteConflictBanner);
    ext.registerDialog({ component: OneNoteDeleteDialog });
    ext.registerDialog({
      component: () => <OneNoteExportDialog exportDrawing={actions.exportDrawing} />,
      open: oneNoteExportOpen,
    });
    ext.registerDialog({ component: OneNoteMappingDialog, open: oneNoteMappingOpen });
    // New spaces start with the synced notebooks as a tree folder: every
    // synced page carries the `onenote` tag.
    ext.track(registerDefaultQuery({ expression: "onenote", name: "OneNote", tree: true }));
    ext.track(registerTreeDecorator(oneNoteTreeDecorator(actions)));
    ext.registerOnTagAdded(actions.onTagAdded);
    ext.track(
      registerTagGroup({
        id: "onenote",
        name: "OneNote",
        icon: NotebookTabs,
        tags: oneNoteGroupTags,
        prefixes: ["onenote/"],
        // Synced pages keep their location tags; interactive notes never sync.
        owns: (note) => !!note.oneNote && note.kind !== "interactive",
        hiddenOnCards: ["onenote"],
      }),
    );
    ext.track(
      registerTagParents({
        id: "onenote",
        label: "OneNote",
        parents: (notes) => oneNoteParents(notes.map((note) => note.oneNote)),
      }),
    );
    // Notebook, section group, section and sync status as read-only properties.
    ext.track(registerOneNoteProperties());
    ext.registerExportTarget({
      id: "onenote",
      label: "OneNote",
      run: () => setOneNoteExportOpen(true),
    });
  },
});
