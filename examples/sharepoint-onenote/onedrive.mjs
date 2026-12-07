import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { cloudToken } from "./microsoft-session.mjs";
import { maxSectionBytes } from "./analyze.mjs";

export async function oneDriveToken() {
  const token = await cloudToken("graph", {
    override: process.env.ONEDRIVE_GRAPH_TOKEN, file: process.env.ONEDRIVE_GRAPH_TOKEN_FILE,
  });
  if (!token) throw new Error("Configure ONEDRIVE_GRAPH_TOKEN_FILE with a delegated Microsoft Graph token for this OneDrive account.");
  return token;
}

export async function oneDrive() {
  const token = await oneDriveToken();
  const source = process.env.ONENOTE_GRAPH_FILES ||
    (process.env.ONENOTE_PARSER_DIR && resolve(process.env.ONENOTE_PARSER_DIR, "../../graph-files/src/graph-files.ts"));
  if (!source) throw new Error("Configure ONENOTE_PARSER_DIR or ONENOTE_GRAPH_FILES to use the OneNote Sync drive reader.");
  const { GraphFiles } = await import(pathToFileURL(resolve(source)).href);
  const client = new GraphFiles({ getToken: async () => token, fetch, maxDownloadBytes: maxSectionBytes });
  const driveId = await client.getDefaultDriveId();
  return { client, driveId };
}

function httpsLink(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch {
    // OneDrive may omit the browser URL for a notebook child.
  }
}

export function driveEntries(items, parent, parentId) {
  return items.flatMap(item => {
    if (item.remoteItem || !item.name || /[/\\]/.test(item.name)) return [];
    const kind = item.package?.type?.toLowerCase() === "onenote" ? "Notebook" :
      item.folder ? "Folder" : !item.package && /\.one$/i.test(item.name) ? "Section" : undefined;
    if (!kind) return [];
    return [{
      kind, path: `${parent}/${item.name}`, name: item.name, itemId: item.id,
      parentId, href: httpsLink(item.webUrl),
    }];
  });
}
