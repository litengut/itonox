/** @jsxImportSource @solidjs/web */
import "@nox/canvas/augment";
import { activeNoteOf, defineExtension, points } from "@nox/core/extensions";
import { resolvePage } from "./openPage";
import { oneNoteApi } from "./client";
import { isConflictCopy, isKind, noteTitle } from "@nox/core/notes";
import { prop } from "@nox/core/properties";
import "./augment";
import { startAutomaticSync } from "./automaticSync";
import { TreeQueryFolder } from "@nox/sidebar/ui/QueryFolders";
import { queryPoints } from "@nox/query/points";
import { Cloud, RefreshCw, Search, Upload, type IconNode } from "lucide";
import { createEffect, onCleanup } from "solid-js";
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
import { oneNoteSyncLink } from "./syncLink";
import { legacyConflict, migrateConflictLinks, unsyncedChangeCount } from "./sync";
import { createOneNoteActions, type OneNoteServices } from "./actions";
import { oneNoteContributions } from "./properties";
import { oneNoteQuery, oneNoteTreeDecorator } from "./tree";
import { createOneNoteSyncProvider } from "./ui/OneNoteSyncProvider";
import {
  createOneNoteSettings,
  OneNoteSettingsSection,
  pullFromOneNote,
  syncFromSettings,
} from "./ui/OneNoteUI";

/** The Settings section: sign-in, notebooks and sync. */
function OneNoteSettingsPanel(props: {
  setBusy: (busy: boolean) => void;
  services: OneNoteServices;
}) {
  const settings = createOneNoteSettings(props.services);
  createEffect(
    () => !!settings.busy(),
    (busy) => {
      props.setBusy(busy);
    },
  );
  onCleanup(() => {
    props.setBusy(false);
  });
  return <OneNoteSettingsSection services={props.services} settings={settings} />;
}

export const oneNoteExtension = defineExtension({
  id: "onenote",
  name: "OneNote sync",
  requires: ["query", "canvas"],
  description: "Sync canvases with OneNote notebooks on SharePoint.",
  always(ext) {
    ext.contribute(points.syncLinks, oneNoteSyncLink);
  },
  activate(ext) {
    const { services } = ext;
    ext.on("notes.saved", startAutomaticSync(services));
    const actions = createOneNoteActions(services);
    createEffect(
      () => services.library.ready(),
      (ready) => {
        if (!ready) return;
        const off = oneNoteApi.on<string>("open-page", (url) => {
          const pages = services.notes.latest().flatMap((note) => {
            const link = prop(note, "onenote:link");
            return link && !isConflictCopy(note) ? [{ id: note.id, title: noteTitle(note), link }] : [];
          });
          const id = resolvePage(url, pages);
          if (id) services.spaces.open({ type: "note", id }, { keep: true });
          else services.ui.message("Could not find a unique OneNote page. Sync your notebooks and try again.");
        });
        onCleanup(off);
      },
    );
    ext.contribute(points.settingsSections, {
      id: "onenote",
      label: "OneNote sync",
      hint: "Notebooks & account",
      description: "Sign in, pick notebooks and keep them in sync with OneNote.",
      icon: Cloud,
      order: 600,
      component: (props) => <OneNoteSettingsPanel {...props} services={services} />,
    });
    ext.contribute(points.syncProviders, createOneNoteSyncProvider(services));
    ext.contribute(points.contextKeys, {
      key: "onenoteLinked",
      value: () => {
        const note = activeNoteOf(services);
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
    cmd("onenote.sync", "Sync OneNote notebooks", RefreshCw, () => syncFromSettings(services));
    cmd("onenote.forceSync", "Force sync OneNote notebooks", RefreshCw, () => syncFromSettings(services, "force"));
    cmd("onenote.pull", "Pull from OneNote (download only)", RefreshCw, () => pullFromOneNote(services));
    cmd("onenote.debugMapping", "Debug OneNote mapping", Search, openOneNoteMappingDebug, { when: "onenoteLinked" });
    cmd("onenote.exportCanvas", "Export canvas to OneNote", Upload, () => setOneNoteExportOpen(true), {
      category: "Canvas",
      when: "activeNoteKind == canvas",
    });
    ext.contribute(points.conflictActions, {
      source: "onenote",
      actions: (note, other) => oneNoteConflictActions(services, note, other),
    });
    createEffect(
      () => services.notes.all().some((n) => legacyConflict(n)),
      (legacy) => {
        if (legacy) services.notes.commit(migrateConflictLinks(services.notes.latest()), "sync");
      },
    );
    // Every synced OneNote page carries the `onenote` tag.
    createEffect(
      () =>
        services.notes
          .all()
          .filter(
            (n) =>
              !isKind(n, "interactive") &&
              !!prop(n, "onenote:link") &&
              !prop(n, "tags")?.includes("onenote"),
          )
          .map((n) => n.id),
      (untaggedIds) => {
        for (const id of untaggedIds) {
          services.notes.update(
            id,
            (current) => ({
              ...current,
              properties: {
                ...current.properties,
                tags: [...new Set([...(prop(current, "tags") ?? []), "onenote"])],
              },
            }),
            "sync",
          );
        }
      },
    );
    ext.contribute(points.noteDeleters, askDeleteOneNote);
    ext.contribute(points.dialogs, { component: () => <OneNoteDeleteDialog services={services} /> });
    ext.contribute(points.dialogs, {
      component: () => <OneNoteExportDialog exportDrawing={actions.exportDrawing} />,
      open: oneNoteExportOpen,
    });
    ext.contribute(points.dialogs, {
      component: () => <OneNoteMappingDialog services={services} />,
      open: oneNoteMappingOpen,
    });
    ext.contribute(queryPoints.customQueries, {
      ...oneNoteQuery(services, actions),
      component: TreeQueryFolder,
    });
    ext.contribute(queryPoints.treeDecorators, oneNoteTreeDecorator(actions, services));
    ext.contribute(queryPoints.operators, {
      prefix: "in",
      description: "Notes synced with OneNote (in:onenote)",
      suggest: () => ["onenote"],
      match: (note, argument) =>
        argument.toLowerCase() === "onenote" && !!prop(note, "onenote:link"),
    });
    ext.contribute(queryPoints.operators, {
      prefix: "onenote",
      description: "OneNote sync state (onenote:linked, onenote:unsynced)",
      suggest: () => ["linked", "unsynced"],
      match: (note, argument) => {
        if (!prop(note, "onenote:link") || isKind(note, "interactive")) return false;
        const term = argument.toLowerCase();
        if (term === "linked") return true;
        if (term === "unsynced") return !isConflictCopy(note) && unsyncedChangeCount(note) > 0;
        return false;
      },
    });
    for (const property of oneNoteContributions) ext.contribute(points.properties, property);
    ext.contribute(points.exporters, {
      id: "onenote",
      label: "OneNote",
      run: () => setOneNoteExportOpen(true),
    });
  },
});
