// Hands the interactive runtime (app window and sandbox) the app pieces the interactive package can't import itself.
// Imports the previews slot, not the globals: the app window loads the globals (the whole UI kit) only when an interactive note first needs them.
// Import it before anything that renders interactive notes.
import { provideNotePreview } from "@nox/interactive/renderer/previews";
import { provideNoteSearch } from "@nox/interactive/renderer/sdk";
import { searchNotes } from "@nox/query/noteSearch";
import { lazyNotePreviews } from "./notePreviews";

provideNotePreview(lazyNotePreviews);
provideNoteSearch(searchNotes);
