import { net, protocol } from "electron";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Host } from "@nox/host";

/** A page on the app's origin that does nothing, for moving legacy storage. */
export const legacyStoragePath = "/__storage-move";

/**
 * `nox:` serves the app and its assets. `itonox:` (the app's name before Nox)
 * stays registered for `itonox://assets/...` links already saved in notes,
 * and so the browser storage of the old `itonox://app` origin can be moved
 * over. Must run before the app is ready, and before anything else here.
 */
export function registerSchemes() {
  const schemePrivileges = {
    standard: true,
    secure: true,
    supportFetchAPI: true,
    corsEnabled: true,
  };
  protocol.registerSchemesAsPrivileged([
    { scheme: "nox", privileges: schemePrivileges },
    { scheme: "itonox", privileges: schemePrivileges },
  ]);
}

/** Serves `nox://` and `itonox://`. Call once the app is ready. */
export function handleProtocols(host: Host, dist: string) {
  const serveLocalFile = async (filePath: string) => {
    const response = await net.fetch(pathToFileURL(filePath).href);
    const headers = new Headers(response.headers);
    // Allow the opaque-origin sandboxed iframe (`Origin: null`) to load
    // `nox://app/*` ES modules/styles and `nox://node/*` assets.
    headers.set("Access-Control-Allow-Origin", "*");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };
  const handleScheme = async (request: Request) => {
    const url = new URL(request.url);
    // A blank page on the app's origin, for moveLegacyStorage.
    if (url.hostname === "app" && url.pathname === legacyStoragePath)
      return new Response("<!doctype html><title>Nox</title>", {
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
      });
    // nox://preview/<token>/: an extension's preview page (see servePreview).
    if (url.hostname === "preview") {
      const html = host.extensions.preview(url.pathname.split("/")[1] ?? "");
      if (html === undefined || !/^\/[^/]+\/$/.test(url.pathname))
        return new Response(null, { status: 404 });
      return new Response(html, {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "Content-Security-Policy":
            "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob: data:; style-src 'unsafe-inline' data:; img-src data: blob: https:; media-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'",
        },
      });
    }
    // nox://assets/<sha256>.<ext>: a shared asset in `notes/assets/`.
    if (url.hostname === "assets") {
      const [name, ...rest] = url.pathname
        .split("/")
        .filter(Boolean)
        .map(decodeURIComponent);
      if (!name || rest.length) return new Response(null, { status: 404 });
      try {
        return await serveLocalFile(host.library().sharedAssetPath(name));
      } catch {
        return new Response(null, { status: 404 });
      }
    }
    // nox://node/<note id>/assets/<name>: an interactive note's asset.
    if (url.hostname === "node") {
      const [id, folder, name, ...rest] = url.pathname
        .split("/")
        .filter(Boolean)
        .map(decodeURIComponent);
      if (!id || folder !== "assets" || !name || rest.length)
        return new Response(null, { status: 404 });
      try {
        return await serveLocalFile(host.library().assetPath(id, name));
      } catch {
        return new Response(null, { status: 404 });
      }
    }
    const file = path.resolve(dist, "." + decodeURIComponent(url.pathname));
    if (url.hostname !== "app" || !file.startsWith(dist + path.sep))
      return new Response(null, { status: 404 });
    return serveLocalFile(file);
  };
  protocol.handle("nox", handleScheme);
  // Links saved before the rename still say `itonox://assets/...`.
  protocol.handle("itonox", handleScheme);
}
