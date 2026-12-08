# OneNote Writer (OfficeIMO.OneNote)

This branch replaces the custom TypeScript binary `.one` writer with
[EvotecIT/OfficeIMO](https://github.com/EvotecIT/OfficeIMO) (`OfficeIMO.OneNote`
NuGet package) for constructing uploaded OneNote sections.

## How it works

- `packages/itonox-onenote/officeimo-writer/` is a small .NET console helper
  (`ItonoxOneNoteWriter`) referencing `OfficeIMO.OneNote`.
- `packages/itonox-onenote/src/writer/officeimo.ts` invokes the compiled
  `ItonoxOneNoteWriter.dll` via `dotnet`, passing a JSON request over `stdin`
  and receiving the serialized `.one` bytes plus assigned page/object IDs over
  `stdout`.
- If `ItonoxOneNoteWriter.dll` has not been built yet (or `Program.cs` /
  `.csproj` changed), `officeimo.ts` runs `dotnet build -c Release` once
  automatically.
- Every output section is validated both by OfficeIMO (`ValidateRoundTrip = true`)
  and by Itonox's local reader (`readSectionForWriting`), while preserving
  unknown OneNote structures (`PreserveUnknownData = true`) and the source
  section's storage format (FSSHTTP for SharePoint sections, RevisionStore for
  desktop `.one` files).

## Requirements

- `.NET SDK / Runtime` (`dotnet`) installed on PATH or in a standard Homebrew /
  system location (or configured via `DOTNET_EXECUTABLE` / `DOTNET_ROOT`).

## API

Use `@itonox/onenote/writer` from the Electron main process:

- `mutatePageWithOfficeImo` applies text edits, new positioned text boxes, and
  images in a single OfficeIMO load/save pass and returns the assigned
  `mappedTextBoxes` and `mappedImages` object IDs.
- `createPageWithOfficeImo` appends a new page (with optional initial text boxes
  and images) and returns the new `pageId` and object ID maps.
- `deletePageWithOfficeImo` removes a page from a section.
- `stageTextEdit`, `stageTextBox`, `stageTextBoxes`, `stageImages`,
  `stageNewPage`, and `stageDeletePage` remain available as single-operation
  async wrappers around the OfficeIMO backend.
