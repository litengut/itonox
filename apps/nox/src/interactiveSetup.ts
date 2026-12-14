// Hands the interactive runtime (app window and sandbox) the app pieces the interactive package can't import itself.
// Import it before anything that renders interactive notes.
import { provideNotePreview } from "@itonox/interactive/renderer/globals";
import { provideNoteSearch } from "@itonox/interactive/renderer/sdk";
import { searchNotes } from "@itonox/properties/noteSearch";
import { NotePreview, NotePreviewCard } from "@itonox/workspace/NotePreview";

provideNotePreview({ NotePreview, NotePreviewCard });
provideNoteSearch(searchNotes);
