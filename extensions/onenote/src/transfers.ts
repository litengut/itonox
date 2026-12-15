import { activeNoteOf } from "@itonox/core/extensions";
import { isKind, newNoteId, noteTitle, type Note } from "@itonox/core/notes";
import { prop, withProp } from "@itonox/core/properties";
import { readableError } from "@itonox/ui/errors";
import type { OneNoteServices } from "./actions";
import { oneNoteApi } from "./client";
import { uploadNoteToOneNoteSection } from "./syncActions";
import type { OneNoteSectionTarget } from "./types";
import {
  bumpOneNoteSync,
  footerBusyLabel,
  setFooterBusyLabel,
} from "./ui/OneNoteUI";

export function localCopy(note: Note, forUpload = false): Note {
  const now = Date.now();
  const copy = withProp(
    withProp(
      withProp(
        withProp({ ...note, id: newNoteId() }, "onenote:link", undefined),
        "title",
        noteTitle(note) + " (copy)",
      ),
      "created",
      now,
    ),
    "modified",
    now,
  );
  if (forUpload || !isKind(copy, "canvas")) return copy;
  const canvas = {
    ...copy,
    elements: copy.elements.map((element) => {
      if (
        !element.customData?.oneNote &&
        !element.customData?.oneNotePageHeader
      )
        return element;
      const { oneNote, oneNotePageHeader, ...customData } = element.customData;
      return { ...element, customData };
    }),
  };
  return canvas;
}

export function pageTransfers(services: OneNoteServices) {
  const { notes, ui } = services;
  const get = (id: string) => notes.latest().find((note) => note.id === id);
  function mode(id: string, section: OneNoteSectionTarget) {
    const note = get(id);
    if (!note || !(isKind(note, "canvas") || isKind(note, "markdown"))) return;
    const link = prop(note, "onenote:link");
    return link &&
      link.siteUrl === section.siteUrl &&
      link.sectionPath === section.sectionPath
      ? "copy"
      : "move";
  }

  async function transfer(
    id: string,
    section: OneNoteSectionTarget | undefined,
    copy: boolean,
  ) {
    if (
      !services.library.ready() ||
      services.library.busy() ||
      footerBusyLabel()
    ) {
      ui.message("Wait for the current operation to finish.");
      return;
    }
    const scene =
      activeNoteOf(services)?.id === id
        ? services.canvas.activeScene()
        : undefined;
    const note = get(id);
    if (!note) return;
    if (!section) {
      const clone = localCopy(note);
      notes.commit([clone, ...notes.latest()], "sync");
      services.spaces.open({ type: "note", id: clone.id }, { keep: true });
      return;
    }
    if (!mode(id, section)) return;
    const source = prop(note, "onenote:link");
    if (!copy && source && !source.revision) {
      ui.message("Sync the OneNote page before moving it.");
      return;
    }
    setFooterBusyLabel("Uploading to OneNote…");
    try {
      // Keep page header markers until the uploader has excluded them.
      const target = copy ? localCopy(note, true) : note;
      const linked = await uploadNoteToOneNoteSection(target, section, scene);
      if (source && !copy && !prop(linked, "onenote:link")?.revision) {
        ui.message("The destination could not be verified. Kept the original. Sync OneNote to check both sections.");
        return;
      }
      if (copy || get(id) !== note) {
        const created = copy ? linked : { ...linked, id: newNoteId() };
        notes.commit([created, ...notes.latest()], "sync");
        bumpOneNoteSync();
        ui.message(
          copy
            ? "Copied page to " + section.sectionName
            : "The note changed during upload. Kept the original and added a copy.",
        );
        return;
      }
      notes.update(id, () => linked, "sync");
      services.canvas.reload(id, true);
      bumpOneNoteSync();
      if (source) {
        try {
          if (!(await notes.saved())) throw new Error("Local save failed.");
          await oneNoteApi.invoke("delete-page", {
            siteUrl: source.siteUrl,
            sectionPath: source.sectionPath,
            pageId: source.pageId,
            expectedRevision: source.revision,
          });
        } catch (error) {
          ui.message(
            "Destination created. Could not confirm removal of the original. " +
              readableError(error),
          );
          return;
        }
      }
      ui.message("Moved note to " + section.sectionName);
    } catch (error) {
      ui.message(readableError(error));
    } finally {
      setFooterBusyLabel(null);
    }
  }

  function drop(id: string, section: OneNoteSectionTarget, copy = false) {
    const note = get(id);
    if (!note || !mode(id, section)) return;
    if (!copy && mode(id, section) === "copy") return;
    if (copy)
      return void transfer(id, section, true);
    const source = prop(note, "onenote:link");
    if (!source) return void transfer(id, section, false);
    ui.ask({
      title: "Move “" + noteTitle(note) + "” to " + section.sectionName + "?",
      label: "",
      value: "",
      destructive: true,
      confirmLabel: "Move page",
      detail:
        "This recreates the page from your local note, then deletes the original from " +
        source.sectionName +
        ". Drawings may become images and unsupported OneNote content may be lost.",
      confirm: () => {
        if (prop(get(id) ?? {}, "onenote:link") !== source) {
          throw new Error("The source changed. Try moving the page again.");
        }
        void transfer(id, section, false);
      },
    });
  }
  return {
    mode,
    drop,
    cloneLocal: (id: string) => void transfer(id, undefined, true),
  };
}
