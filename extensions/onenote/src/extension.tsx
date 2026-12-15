/** @jsxImportSource @solidjs/web */
import { defineExtension, points } from "@itonox/core/extensions";
import { isKind } from "@itonox/core/notes";
import { prop } from "@itonox/core/properties";
import "./augment";
import { queryPoints } from "@itonox/query/points";
import { Cloud, RefreshCw, Search, Upload, type IconNode } from "lucide";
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
import { oneNoteContributions } from "./properties";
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

export const oneNoteExtension = defineExtension({
  id: "onenote",
  name: "OneNote sync",
  requires: ["query"],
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
    ext.contribute(points.contextKeys, {
      key: "onenoteLinked",
      value: () => {
        const note = app.activeNote();
        return !!note && !!prop(note, "onenote:link") && isKind(note, "canvas");
      },
    });
    const cmd = (id: `onenote.${string}`, title: string, icon: IconNode, run: () => unknown, extra: { category?: string; when?: string } = {}) =>
      ext.contribute(points.commands, {
        id,
        title,
        icon,
        category: extra.category ?? "Settings and sync",
        when: extra.when,
        run: () => void run(),
      });
    cmd("onenote.sync", "Sync OneNote notebooks", RefreshCw, () => syncFromSettings(app));
    cmd("onenote.forceSync", "Force sync OneNote notebooks", RefreshCw, () => syncFromSettings(app, "force"));
    cmd("onenote.pull", "Pull from OneNote (download only)", RefreshCw, () => pullFromOneNote(app));
    cmd("onenote.debugMapping", "Debug OneNote mapping", Search, openOneNoteMappingDebug, { when: "onenoteLinked" });
    cmd("onenote.exportCanvas", "Export canvas to OneNote", Upload, () => setOneNoteExportOpen(true), {
      category: "Canvas",
      when: "activeNoteKind == canvas",
    });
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
    ext.contribute(queryPoints.defaultQueries, {
      id: "onenote",
      expression: "has:onenote-path",
      name: "OneNote",
      layout: { as: "tree", by: "onenote:path" },
    });
    ext.contribute(queryPoints.treeDecorators, oneNoteTreeDecorator(actions));
    ext.contribute(queryPoints.operators, {
      prefix: "in",
      description: "Notes synced with OneNote (in:onenote)",
      suggest: () => ["onenote"],
      match: (note, argument) =>
        argument.toLowerCase() === "onenote" && !!prop(note, "onenote:link"),
    });
    for (const property of oneNoteContributions) ext.contribute(points.properties, property);
    ext.contribute(points.exporters, {
      id: "onenote",
      label: "OneNote",
      run: () => setOneNoteExportOpen(true),
    });
  },
});
