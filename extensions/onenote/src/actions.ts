import { exportToBlob } from "@excalidraw/excalidraw";
import type { ExtensionApp } from "@itonox/core/extensions";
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

/** Uploading, creating and opening OneNote pages from the app. */
export function createOneNoteActions(app: ExtensionApp) {
  async function upload(noteId: string, section: OneNoteSectionTarget) {
    // Read the scene first: it saves pending canvas edits into the note.
    const scene = app.activeNote()?.id === noteId ? app.activeScene() : undefined;
    const target = app.latestNotes().find((item) => item.id === noteId);
    if (!target) return;
    const targetTitle = noteTitle(target);
    app.showMessage(`Uploading “${targetTitle}” to ${section.sectionName}…`);
    try {
      const linked = await uploadNoteToOneNoteSection(target, section, scene);
      // The note may have been edited during the upload: apply only the link
      // and the stamps of elements that did not change since.
      const targetElements = isKind(target, "canvas") ? target.elements : [];
      const linkedElements = isKind(linked, "canvas") ? linked.elements : [];
      const source = new Map((scene?.elements ?? targetElements).map((el) => [el.id, el]));
      const stamped = new Map(linkedElements.map((el) => [el.id, el]));
      app.updateNote(noteId, (item) => {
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
      });
      app.reloadCanvas(noteId, true);
      bumpOneNoteSync();
      app.showMessage(`Uploaded “${targetTitle}” to ${section.sectionName}.`);
    } catch (error) {
      app.showMessage(readableError(error));
    }
  }

  /** Asks for a title, then creates a canvas and uploads it to `section`. */
  function create(section: OneNoteSectionTarget) {
    if (!app.ready()) return;
    app.ask({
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
        app.commitNotes([created, ...app.latestNotes()]);
        app.openNote(created.id, undefined, true);
        void upload(created.id, section);
      },
    });
  }

  /** Open a notebook, group, section or page in OneNote (the app, else the web). */
  async function open(target: OneNoteOpenTarget) {
    try {
      const where = await oneNoteApi.invoke("open", target);
      if (where === "web") app.showMessage("Opened in OneNote on the web.");
    } catch (error) {
      app.showMessage(readableError(error));
    }
  }

  /** Publishes the open canvas as an image to a SharePoint section copy. */
  async function exportDrawing(sectionPath: string) {
    const note = app.activeNote();
    if (!note || !isKind(note, "canvas")) throw new Error("Open a canvas to export.");
    const scene = app.activeScene();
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
