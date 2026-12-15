import { exportToBlob } from "@excalidraw/excalidraw";
import type { CanvasService } from "@itonox/canvas/augment";
import { activeNoteOf, type CoreServices } from "@itonox/core/extensions";
import {
  assembleNote,
  isKind,
  newNoteId,
  noteTitle,
  type Note,
} from "@itonox/core/notes";
import { prop, withProp } from "@itonox/core/properties";
import { readableError } from "@itonox/ui/errors";
import type { OneNoteOpenTarget } from "./links";
import { uploadNoteToOneNoteSection } from "./syncActions";
import type { OneNoteSectionTarget } from "./types";
import { bumpOneNoteSync } from "./ui/OneNoteUI";
import { oneNoteApi } from "./client";

/** The section a synced page lives in. */
export function sectionOf(note: Note): OneNoteSectionTarget | undefined {
  const link = prop(note, "onenote:link");
  return link
    ? {
        siteUrl: link.siteUrl,
        notebookId: link.notebookId,
        notebookName: link.notebookName,
        sectionPath: link.sectionPath,
        sectionName: link.sectionName,
        groupPath: link.groupPath,
      }
    : undefined;
}

export type OneNoteServices = CoreServices & { canvas: CanvasService };

/** Uploading, creating and opening OneNote pages from the app. */
export function createOneNoteActions(services: OneNoteServices) {
  async function upload(noteId: string, section: OneNoteSectionTarget) {
    // Read the scene first: it saves pending canvas edits into the note.
    const scene = activeNoteOf(services)?.id === noteId ? services.canvas.activeScene() : undefined;
    const target = services.notes.latest().find((item) => item.id === noteId);
    if (!target) return;
    const targetTitle = noteTitle(target);
    services.ui.message(`Uploading “${targetTitle}” to ${section.sectionName}…`);
    try {
      const linked = await uploadNoteToOneNoteSection(target, section, scene);
      // The note may have been edited during the upload: apply only the link
      // and the stamps of elements that did not change since.
      const targetElements = isKind(target, "canvas") ? target.elements : [];
      const linkedElements = isKind(linked, "canvas") ? linked.elements : [];
      const source = new Map((scene?.elements ?? targetElements).map((el) => [el.id, el]));
      const stamped = new Map(linkedElements.map((el) => [el.id, el]));
      services.notes.update(
        noteId,
        (item) => {
          const updated = withProp(
            withProp(item, "onenote:link", prop(linked, "onenote:link")),
            "modified",
            Date.now(),
          );
          if (!isKind(updated, "canvas")) return updated;
          const elements =
            updated.elements === targetElements
              ? linkedElements
              : updated.elements.map((el) => {
                  const before = source.get(el.id);
                  const after = stamped.get(el.id);
                  return after &&
                    before &&
                    before.version === el.version &&
                    before.versionNonce === el.versionNonce
                    ? after
                    : el;
                });
          return { ...updated, elements };
        },
        "sync",
      );
      services.canvas.reload(noteId, true);
      bumpOneNoteSync();
      services.ui.message(`Uploaded “${targetTitle}” to ${section.sectionName}.`);
    } catch (error) {
      services.ui.message(readableError(error));
    }
  }

  /** Asks for a title, then creates a canvas and uploads it to `section`. */
  function create(section: OneNoteSectionTarget) {
    if (!services.library.ready()) return;
    services.ui.ask({
      title: `New note in ${section.sectionName}`,
      label: "Note title",
      value: "Untitled canvas",
      confirm: (value) => {
        const now = Date.now();
        const created = assembleNote(
          newNoteId(),
          {
            kind: "canvas",
            title: value.trim() || "Untitled canvas",
            created: now,
            modified: now,
          },
          { elements: [], files: {} },
        );
        services.notes.commit([created, ...services.notes.latest()], "sync");
        services.spaces.open({ type: "note", id: created.id }, { keep: true });
        void upload(created.id, section);
      },
    });
  }

  /** Open a notebook, group, section or page in OneNote (the app, else the web). */
  async function open(target: OneNoteOpenTarget) {
    try {
      const where = await oneNoteApi.invoke("open", target);
      if (where === "web") services.ui.message("Opened in OneNote on the web.");
    } catch (error) {
      services.ui.message(readableError(error));
    }
  }

  /** Publishes the open canvas as an image to a SharePoint section copy. */
  async function exportDrawing(sectionPath: string) {
    const note = activeNoteOf(services);
    if (!note || !isKind(note, "canvas")) throw new Error("Open a canvas to export.");
    const scene = services.canvas.activeScene();
    const elements = scene.elements.filter((element) => !element.isDeleted);
    if (!elements.length) throw new Error("Add something to the canvas before exporting.");
    const png = await exportToBlob({
      elements,
      files: scene.files,
      appState: { exportBackground: true, viewBackgroundColor: scene.background },
      maxWidthOrHeight: 4096,
    });
    return oneNoteApi.invoke("publish", sectionPath, await png.arrayBuffer());
  }

  return { upload, create, open, exportDrawing };
}

export type OneNoteActions = ReturnType<typeof createOneNoteActions>;
