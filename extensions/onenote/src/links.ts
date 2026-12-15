import type { OneNoteLink, OneNoteSectionTarget } from "./types";

/** Something to open in OneNote: a notebook, section group, section or page. */
export type OneNoteOpenTarget = {
  siteUrl: string;
  /** Server-relative path of the notebook folder, group folder or `.one` file. */
  path: string;
  /** A page's id as synced (`{{guid},n}`), to jump to that page. */
  pageId?: string;
  pageTitle?: string;
};

/** The page itself. */
export function pageTarget(link: OneNoteLink, title: string): OneNoteOpenTarget {
  return {
    siteUrl: link.siteUrl,
    path: link.sectionPath,
    pageId: link.pageId,
    pageTitle: title,
  };
}

/** Keep the ordered display names separate from the server-relative file paths. */
export function oneNotePath(link: OneNoteSectionTarget) {
  return [link.notebookName, ...(link.groupPath ?? []), link.sectionName];
}

export function levelTarget(link: OneNoteSectionTarget, depth: number): OneNoteOpenTarget {
  const groups = link.groupPath ?? [];
  const path = depth === groups.length + 1
    ? link.sectionPath
    : [link.notebookId, ...groups.slice(0, depth)].join("/");
  return { siteUrl: link.siteUrl, path };
}

/**
 * URLs that open a target: `app` for the OneNote app (`onenote:` scheme) and
 * `web` for OneNote on the web. Throws unless the site is https and the path
 * lies on it, so only SharePoint content can be opened.
 */
export function oneNoteOpenUrls(target: OneNoteOpenTarget) {
  const site = new URL(target.siteUrl);
  if (site.protocol !== "https:") throw new Error("OneNote site must use https.");
  const sitePath = decodeURIComponent(site.pathname).replace(/\/$/, "");
  const path = target.path;
  if (!path.startsWith("/") || (sitePath && !path.startsWith(`${sitePath}/`)))
    throw new Error("This OneNote item is not on its site.");
  if (path.split("/").some((part) => part === ".." || part === "."))
    throw new Error("This OneNote item has an invalid path.");
  const url = site.origin + path.split("/").map(encodeURIComponent).join("/");
  const isFile = /\.one$/i.test(path);
  const guid = target.pageId?.match(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/i)?.[0];
  const page =
    isFile && guid
      ? `#${encodeURIComponent(target.pageTitle ?? "")}&page-id={${guid}}&end`
      : "";
  return {
    app: `onenote:${url}${page}`,
    web: isFile ? `${url}?web=1` : url,
  };
}
