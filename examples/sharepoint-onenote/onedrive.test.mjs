import { expect, test } from "bun:test";
import { driveEntries } from "./onedrive.mjs";

test("maps notebook packages, section files and folders from My OneDrive", () => {
  const entries = driveEntries([
    { id: "n", name: "Notes", package: { type: "oneNote" } },
    { id: "f", name: "Archive", folder: {} },
    { id: "s", name: "Ideas.one", webUrl: "https://onedrive.live.com/?id=ideas" },
    { id: "r", name: "Shared.one", remoteItem: {} },
    { id: "p", name: "Readme.pdf" },
    { id: "u", name: "Odd.one", webUrl: "javascript:alert(1)" },
  ], "/Documents", "documents-id");
  expect(entries.map(entry => entry.kind)).toEqual(["Notebook", "Folder", "Section", "Section"]);
  expect(entries[2]).toMatchObject({
    path: "/Documents/Ideas.one", itemId: "s", parentId: "documents-id",
    href: "https://onedrive.live.com/?id=ideas",
  });
  expect(entries[3].href).toBeUndefined();
});
