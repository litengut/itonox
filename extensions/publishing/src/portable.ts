import "@/styles/tailwind.css";
import "@nox/ui/theme.css";
import { points } from "@nox/core/extensions";
import { interactiveDataKind } from "@nox/interactive/dataKind";
import { markdownDataKind } from "@nox/workspace/dataKind";
import { provideNoteSearch } from "@nox/interactive/renderer/sdk";
import { searchNotes } from "@nox/query/noteSearch";
import "@nox/interactive/renderer/sandbox";
provideNoteSearch(searchNotes);
for (const kind of [interactiveDataKind, markdownDataKind])
  points.noteKinds.register({ ...kind, view: () => null });

import { provideNotePreview } from "@nox/interactive/renderer/globals";
import { usePreviewApp } from "@nox/core/context";
import { noteTitle } from "@nox/core/notes";
provideNotePreview({
  NotePreview: (props) => props.children,
  NotePreviewCard: (props) => {
    const app = usePreviewApp();
    const note = app.notesById().get(props.noteId);
    return note ? noteTitle(note) : "Note not included";
  },
});
