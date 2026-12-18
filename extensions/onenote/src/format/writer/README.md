# OneNote Writer (OfficeIMO.OneNote)

This branch replaces the custom TypeScript binary `.one` writer with
[EvotecIT/OfficeIMO](https://github.com/EvotecIT/OfficeIMO) (`OfficeIMO.OneNote`
NuGet package) for constructing uploaded OneNote sections.

## How it works

- `extensions/onenote/officeimo-writer/` is a small .NET console helper
  (`ItonoxOneNoteWriter`) referencing `OfficeIMO.OneNote` (exact-pinned to
  `[3.6.2]`, since it uses internal reflection hooks for `IsOutlineElementWrapper`
  and image payload identity reset).
- `extensions/onenote/src/format/writer/officeimo.ts` invokes the compiled
  `ItonoxOneNoteWriter.dll` via `dotnet`, passing a JSON request over `stdin`
  and receiving the serialized `.one` bytes plus assigned page/object IDs over
  `stdout`.
- Run `bun run --cwd extensions/onenote build:writer` (also run
  automatically by `apps/nox`'s `build` script) to prebuild
  `ItonoxOneNoteWriter.dll`. In development, if the DLL is missing or stale,
  `officeimo.ts` runs `dotnet build -c Release` once automatically.
- Every output section is emitted in canonical desktop `RevisionStore` `.one`
  format (`PreserveUnknownData = false`, `ValidateRoundTrip = true`) so
  SharePoint / OneNote Online ingests and converts uploaded sections cleanly,
  and is also validated by Nox's local reader (`readSectionForWriting`).
  **Note:** because `PreserveUnknownData = false` is required for SharePoint
  compatibility, unknown OneNote structures (such as native ink strokes,
  embedded attachments, or custom tags) are not preserved when rewriting a
  section.
- Test fixtures in `extensions/onenote/tests/fixtures/` (`fsshttpb.one`
  and `revision-store.one`, ~6.2 KiB each) are minimal synthetic sections
  ("Synthetic section") containing no private or tenant data.

## Requirements

- Building Nox requires the .NET 11 SDK. Desktop packaging publishes the
  writer and its dependencies to `officeimo-writer` in Electron's resources
  directory, outside `app.asar`.
- Running the packaged writer requires the .NET 11 runtime. Nox looks for
  `dotnet` on PATH and in standard Homebrew and system locations. You can
  also configure `DOTNET_EXECUTABLE` or `DOTNET_ROOT`.

## API

Use `@itonox/ext-onenote/format/writer` from the Electron main process:

- `mutatePageWithOfficeImo` applies text edits, new positioned text boxes, and
  images in a single OfficeIMO load/save pass and returns the assigned
  `mappedTextBoxes` and `mappedImages` object IDs.
- `createPageWithOfficeImo` appends a new page (with optional initial text boxes
  and images) and returns the new `pageId` and object ID maps.
- `deletePageWithOfficeImo` removes a page from a section.
- `stageTextEdit`, `stageTextBox`, `stageTextBoxes`, `stageImages`,
  `stageNewPage`, and `stageDeletePage` remain available as single-operation
  async wrappers around the OfficeIMO backend.
