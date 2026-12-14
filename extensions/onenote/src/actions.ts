import { readTags, withTags } from "@itonox/tags/properties/model";
import { exportToBlob } from "@excalidraw/excalidraw";
import { itonox } from "@itonox/core/bridge";
import type { ExtensionApp } from "@itonox/core/extensions";
import { newNote, type Note } from "@itonox/notes";
import { readableError } from "@itonox/ui/errors";
import type { OneNoteOpenTarget } from "./links";
import { replaceOneNoteTags } from "./sync";
import { uploadNoteToOneNoteSection } from "./syncActions";
import { oneNoteTags } from "./tags";
import type { OneNoteSectionTarget } from "./types";
import { bumpOneNoteSync } from "./ui/OneNoteUI";

/** The section a synced page lives in. */
export function sectionOf(note: Note): OneNoteSectionTarget | undefined {
  const link = note.oneNote;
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
    app.showMessage(`Uploading “${target.title}” to ${section.sectionName}…`);
    try {
      const linked = await uploadNoteToOneNoteSection(target, section, scene);
      // The note may have been edited during the upload: apply only the link,
      // the OneNote tags and the stamps of elements that did not change since.
      const source = new Map((scene?.elements ?? target.elements).map((el) => [el.id, el]));
      const stamped = new Map(linked.elements.map((el) => [el.id, el]));
      app.updateNote(noteId, (item) => {
        const elements =
          item.elements === target.elements
            ? linked.elements
            : item.elements.map((el) => {
                const before = source.get(el.id);
                const after = stamped.get(el.id);
                return after &&
                  before &&
                  before.version === el.version &&
                  before.versionNonce === el.versionNonce
                  ? after
                  : el;
              });
        return {
          ...withTags(item, replaceOneNoteTags(
            readTags(item),
            oneNoteTags(section.notebookName, section.groupPath, section.sectionName),
            item.oneNote,
          )),
          elements,
          oneNote: linked.oneNote,
          updated: Date.now(),
        };
      });
      app.reloadCanvas(noteId, true);
      bumpOneNoteSync();
      app.showMessage(`Uploaded “${target.title}” to ${section.sectionName}.`);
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
        const created = newNote("canvas", value.trim() || "Untitled canvas");
        app.commitNotes([created, ...app.latestNotes()]);
        app.openNote(created.id, undefined, true);
        void upload(created.id, section);
      },
    });
  }

  /** Open a notebook, group, section or page in OneNote (the app, else the web). */
  async function open(target: OneNoteOpenTarget) {
    try {
      const where = await itonox.oneNote.open(target);
      if (where === "web") app.showMessage("Opened in OneNote on the web.");
    } catch (error) {
      app.showMessage(readableError(error));
    }
  }

  /** Publishes the open canvas as an image to a SharePoint section copy. */
  async function exportDrawing(sectionPath: string) {
    const note = app.activeNote();
    if (note?.kind !== "canvas") throw new Error("Open a canvas to export.");
    const scene = app.activeScene();
    const elements = scene.elements.filter((element) => !element.isDeleted);
    if (!elements.length) throw new Error("Add something to the canvas before exporting.");
    const png = await exportToBlob({
      elements,
      files: scene.files,
      appState: { exportBackground: true, viewBackgroundColor: scene.background },
      maxWidthOrHeight: 4096,
    });
    return itonox.publishDrawing(sectionPath, await png.arrayBuffer());
  }

  /** A note tagged with a synced section's `onenote/…` tag is uploaded to that section. */
  function onTagAdded(noteId: string, tag: string) {
    const lower = tag.toLowerCase();
    if (!lower.startsWith("onenote/")) return;
    const donor = app
      .latestNotes()
      .find(
        (item) =>
          item.oneNote && readTags(item).some((value) => value.toLowerCase() === lower),
      );
    const section = donor && sectionOf(donor);
    if (section) void upload(noteId, section);
  }

  return { upload, create, open, exportDrawing, onTagAdded };
}

export type OneNoteActions = ReturnType<typeof createOneNoteActions>;
