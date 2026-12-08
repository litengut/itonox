# OneNote copy writer

The writer adapts the native TypeScript codec in the Itonox OneNote Sync
workspace, `onenote-sync/packages/one-revision-writer/src` in
`excalidraw-math`. The source checkout was based on
`bf3fc5a79a53d9530302d97a71edaea35a73850f` and included local changes for
preserving the active revision when staging an upload copy. The raw stream
frame capture also comes from its sibling `one-parser`. The adaptation uses
the existing `@itonox/onenote` parser and includes its code and fixtures in
this repository, so builds and tests require no external checkout.

[OfficeIMO's OneNote current state](https://github.com/EvotecIT/OfficeIMO/blob/6f5574ed0e9b8f4ad4452ee8e97450b1f372a133/Docs/officeimo.onenote.current-state.md)
and its
[FSSHTTP package writer](https://github.com/EvotecIT/OfficeIMO/blob/6f5574ed0e9b8f4ad4452ee8e97450b1f372a133/Sources/OfficeIMO.OneNote/Internal/Writing/OneNotePackageStoreWriter.cs)
were used as references for preservation, revision roots, native object
group structure, and read-after-write verification.

Use `@itonox/onenote/writer` from the main process. `stageTextEdit` stages a
single nonempty line in a supported writable FSSHTTPB paragraph using its
native page and object IDs and exact expected source text. `stageImages`
stages images and verifies their native links, dimensions, and payloads.
A supported edit preserves the active revision and retains unrelated
records as raw bytes. The writer rejects groups shared between revisions and
updates to objects inherited from a previous revision. Both APIs stage bytes
in memory and enforce a 32 MiB section limit.

Use `publishSharePointCopy` from `@itonox/onenote/sharepoint-publisher` to
create a new file via SharePoint REST. It uses `overwrite=false`, downloads the
result, and compares every byte. If verification fails after creation was
acknowledged, `verifySharePointCopy` can retry the read without writing again.
Original replacements are disabled.
