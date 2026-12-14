import type { ConflictAction, ExtensionApp } from "@itonox/core/extensions";
import type { Note } from "@itonox/notes";
import { appendSyncLog, applyOneNotePush, errorMessage, pushOneNoteScene } from "./syncActions";
import { bumpOneNoteSync } from "./ui/OneNoteUI";

/** OneNote's extra conflict action: upload the local version over the OneNote page. */
export function oneNoteConflictActions(
  app: ExtensionApp,
  note: Note,
  other: Note | undefined,
): ConflictAction[] {
  const local = note.conflict ? other : note;
  const copy = note.conflict ? note : other;
  if (!local?.oneNote) return [];
  return [
    {
      label: "Keep local & overwrite OneNote",
      primary: true,
      run: async () => {
        try {
          const scene =
            note.id === local.id
              ? app.activeScene()
              : { elements: local.elements, files: local.files, background: "#ffffff" };
          const pushed = await pushOneNoteScene(local, scene);
          app.commitNotes(
            app
              .latestNotes()
              .filter((n) => n.id !== copy?.id)
              .map((n) =>
                n.id === local.id && n.oneNote ? applyOneNotePush(n, pushed, Date.now()) : n,
              ),
          );
          app.openNote(local.id, undefined, true);
          appendSyncLog(
            "success",
            `Resolved conflict for "${local.title}" (kept local version & overwrote OneNote).`,
          );
          app.showMessage(`Resolved conflict: kept local "${local.title}" and updated OneNote.`);
          bumpOneNoteSync();
        } catch (err) {
          const msg = errorMessage(err);
          appendSyncLog("error", `Conflict resolution failed: ${msg}`);
          app.showMessage(msg);
        }
      },
    },
  ];
}
