// Hands the interactive runtime (app window and sandbox) the app pieces the interactive package can't import itself.
// Import it before anything that renders interactive notes.
import { provideNotePreview } from "@nox/interactive/renderer/globals";
import { provideNoteSearch } from "@nox/interactive/renderer/sdk";
import { searchNotes } from "@nox/query/noteSearch";
import { NotePreview, NotePreviewCard } from "@nox/workspace/NotePreview";

provideNotePreview({ NotePreview, NotePreviewCard });
provideNoteSearch(searchNotes);
