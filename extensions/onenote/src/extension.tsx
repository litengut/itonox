/** @jsxImportSource @solidjs/web */
import { defineExtension, points, type ExtensionApp } from "@itonox/core/extensions";
import { registerDefaultQuery } from "@itonox/core/spaces";
import { registerTreeDecorator } from "@itonox/sidebar/treeDecorators";
import { Cloud, RefreshCw, Search, Upload } from "lucide";
import { createEffect } from "solid-js";
import { askDeleteOneNote, OneNoteDeleteDialog } from "./ui/OneNoteDeleteDialog";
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
import { oneNoteConflictActions } from "./conflict";
import { legacyConflict, migrateConflictLinks } from "./sync";
import { createOneNoteActions } from "./actions";
import { registerOneNoteProperties } from "./properties";
import { oneNoteTreeDecorator } from "./tree";
import { createOneNoteSyncProvider } from "./ui/OneNoteSyncProvider";
import {
  createOneNoteSettings,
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
  activate(ext) {
    const { app } = ext;
    const actions = createOneNoteActions(app);
    ext.contribute(points.settingsSections, {
      id: "onenote",
      label: "OneNote sync",
      hint: "Notebooks & account",
      description: "Sign in, pick notebooks and keep them in sync with OneNote.",
      icon: Cloud,
      order: 600,
      component: OneNoteSettingsPanel,
    });
    ext.contribute(points.syncProviders, createOneNoteSyncProvider(app));
    ext.registerCommands(() => oneNoteCommands(app));
    ext.contribute(points.conflictActions, {
      source: "onenote",
      actions: (note, other) => oneNoteConflictActions(app, note, other),
    });
    createEffect(
      () => app.notes().some((n) => legacyConflict(n)),
      (legacy) => {
        if (legacy) app.commitNotes(migrateConflictLinks(app.latestNotes()));
      },
    );
    ext.contribute(points.noteDeleters, askDeleteOneNote);
    ext.contribute(points.dialogs, { component: () => <OneNoteDeleteDialog app={app} /> });
    ext.contribute(points.dialogs, {
      component: () => <OneNoteExportDialog exportDrawing={actions.exportDrawing} />,
      open: oneNoteExportOpen,
    });
    ext.contribute(points.dialogs, { component: OneNoteMappingDialog, open: oneNoteMappingOpen });
    ext.track(registerDefaultQuery({ expression: "has:onenote-path", name: "OneNote", tree: true }));
    ext.track(registerTreeDecorator(oneNoteTreeDecorator(actions)));
    ext.track(registerOneNoteProperties());
    ext.contribute(points.exporters, {
      id: "onenote",
      label: "OneNote",
      run: () => setOneNoteExportOpen(true),
    });
  },
});
