import type { ConflictAction } from "@itonox/core/extensions";
import { isConflictCopy, isKind, noteTitle, type Note } from "@itonox/core/notes";
import { prop } from "@itonox/core/properties";
import type { OneNoteServices } from "./actions";
import { appendSyncLog, applyOneNotePush, errorMessage, pushOneNoteScene } from "./syncActions";
import { bumpOneNoteSync } from "./ui/OneNoteUI";

/** OneNote's extra conflict action: upload the local version over the OneNote page. */
export function oneNoteConflictActions(
  services: OneNoteServices,
  note: Note,
  other: Note | undefined,
): ConflictAction[] {
  const local = isConflictCopy(note) ? other : note;
  const copy = isConflictCopy(note) ? note : other;
  if (!local || !prop(local, "onenote:link")) return [];
  return [
    {
      label: "Keep local & overwrite OneNote",
      primary: true,
      run: async () => {
        try {
          const scene =
            note.id === local.id
              ? services.canvas.activeScene()
              : isKind(local, "canvas")
                ? { elements: local.elements, files: local.files, background: "#ffffff" }
                : { elements: [], files: {}, background: "#ffffff" };
          const pushed = await pushOneNoteScene(local, scene);
          services.notes.commit(
            services.notes
              .latest()
              .filter((n) => n.id !== copy?.id)
              .map((n) =>
                n.id === local.id && prop(n, "onenote:link")
                  ? applyOneNotePush(n, pushed, Date.now())
                  : n,
              ),
            "sync",
          );
          services.spaces.open({ type: "note", id: local.id }, { keep: true });
          const title = noteTitle(local);
          appendSyncLog(
            "success",
            `Resolved conflict for "${title}" (kept local version & overwrote OneNote).`,
          );
          services.ui.message(`Resolved conflict: kept local "${title}" and updated OneNote.`);
          bumpOneNoteSync();
        } catch (err) {
          const msg = errorMessage(err);
          appendSyncLog("error", `Conflict resolution failed: ${msg}`);
          services.ui.message(msg);
        }
      },
    },
  ];
}
