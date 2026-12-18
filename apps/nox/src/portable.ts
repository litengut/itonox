import "./styles/tailwind.css";
import "@itonox/ui/theme.css";
import { points } from "@itonox/core/extensions";
import { interactiveDataKind } from "@itonox/interactive/dataKind";
import { markdownDataKind } from "@itonox/workspace/dataKind";
import { provideNoteSearch } from "@itonox/interactive/renderer/sdk";
import { searchNotes } from "@itonox/query/noteSearch";
import "@itonox/interactive/renderer/sandbox";
provideNoteSearch(searchNotes);
for (const kind of [interactiveDataKind, markdownDataKind])
  points.noteKinds.register({ ...kind, view: () => null });

import { provideNotePreview } from "@itonox/interactive/renderer/globals";
import { usePreviewApp } from "@itonox/core/context";
import { noteTitle } from "@itonox/core/notes";
provideNotePreview({
  NotePreview: (props) => props.children,
  NotePreviewCard: (props) => {
    const app = usePreviewApp();
    const note = app.notesById().get(props.noteId);
    return note ? noteTitle(note) : "Note not included";
  },
});
