import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { tenantOrigin } from "./sharepoint.mjs";

const sessions = new Map();

function session(resource) {
  if (!sessions.has(resource)) sessions.set(resource, auth(resource));
  return sessions.get(resource);
}

async function auth(resource) {
  const { CLIENT_ID, TENANT_ID, ONENOTE_PARSER_DIR } = process.env;
  if (!CLIENT_ID || !TENANT_ID || !ONENOTE_PARSER_DIR) {
    throw new Error("Microsoft renewable sign-in requires CLIENT_ID, TENANT_ID, and ONENOTE_PARSER_DIR.");
  }
  const scope = resource === "graph" ? "https://graph.microsoft.com/Files.Read" :
    tenantOrigin(process.env.SHAREPOINT_ORIGIN) + "/AllSites.Write";
  const module = resolve(ONENOTE_PARSER_DIR, "../../obsidian-plugin/src/microsoft-auth.ts");
  const { MicrosoftAuth } = await import(pathToFileURL(module).href);
  const directory = join(homedir(), "Library", "Application Support", "Itonox", "OneNoteExplorer", CLIENT_ID, TENANT_ID);
  return new MicrosoftAuth(CLIENT_ID, TENANT_ID, join(directory, resource + ".json"),
    new AbortController().signal, fetch, scope);
}

export async function cloudToken(resource, legacy) {
  if (legacy.override?.trim()) return legacy.override.trim();
  if (process.env.CLIENT_ID && process.env.TENANT_ID && process.env.ONENOTE_PARSER_DIR) {
    try {
      const current = await session(resource);
      const fallback = resource === "graph" && process.env.SHAREPOINT_ORIGIN ?
        await session("sharepoint") : undefined;
      return await current.token(fallback);
    } catch (error) {
      if (error.constructor.name !== "MicrosoftSignInRequired") throw error;
      const fallback = legacy.file && await Bun.file(legacy.file).text().catch(() => "");
      if (fallback) return fallback.trim();
      throw new Error("Microsoft sign-in is required. Run the prototype’s renewable sign-in for " + resource + ".");
    }
  }
  return (legacy.file && await Bun.file(legacy.file).text().catch(() => ""))?.trim();
}

if (import.meta.main) {
  const resource = process.argv[2];
  if (!["sharepoint", "graph"].includes(resource)) throw new Error("Choose sharepoint or graph.");
  await (await auth(resource)).signIn(code => {
    console.log("Enter code " + code + " at https://login.microsoft.com/device");
  });
  console.log("Renewable Microsoft session saved.");
}
