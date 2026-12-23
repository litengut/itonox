import type { OneNoteLink } from "./link";
import type { OneNoteNotebook, SyncSectionMeta } from "./types";

export const MAX_DEEP_LINK_LENGTH = 8192;

export type OneNotePageCandidate = {
  id: string;
  title: string;
  link: OneNoteLink;
  modified?: number;
  created?: number;
};

export type ParsedOneNoteDeepLink = {
  raw: string;
  scheme: "nox" | "nox-onenote";
  url?: string;
  webUrl?: string;
  pageId?: string;
  title?: string;
  /** Distinct candidate titles in preference order (explicit `title`, then `url`/`webUrl`). */
  titles: string[];
  /** The titles found in `url`/`webUrl`: they name a page, unlike an explicit `title`, which may be a label. */
  urlTitles: string[];
  section?: string;
  siteOrigin?: string;
  sectionPath?: string;
  folderPath?: string;
  folderName?: string;
  groupPath?: string[];
};

export type ResolveOneNoteResult =
  | { status: "invalid" }
  | {
      status: "matched";
      id: string;
      match: "pageId" | "sectionPath+title" | "title" | "section" | "notebook";
      parsed: ParsedOneNoteDeepLink;
    }
  | {
      status: "ambiguous";
      parsed: ParsedOneNoteDeepLink;
      candidateIds: string[];
    }
  | {
      status: "not-found";
      parsed: ParsedOneNoteDeepLink;
    };

const HYPHENATED_GUID_RE = /[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/i;
const COMPACT_GUID_RE = /(?:^|[^a-f0-9])([a-f0-9]{32})(?=$|[^a-f0-9])/i;
const SHAREPOINT_SYSTEM_PATH_RE = /\/(?:_layouts|_api|_vti_bin|forms)\//i;
const NON_FOLDER_EXT_RE =
  /\.(?:aspx|html?|php|jsp|one|onetoc2|pdf|docx?|xlsx?|pptx?|txt|md|json|xml|js|css)$/i;
const SHAREPOINT_HOST_RE = /\.sharepoint(?:-df)?\.com$/i;
const ONENOTE_HOST_RE = /(?:^|\.)onenote\.com$/i;
const SITE_ROOT_PREFIXES = new Set(["sites", "teams", "personal"]);
const FRAGMENT_META_RE = /^(?:section-id|page-id|base-path)=|^end$/i;

const normalize = (text: string) => text.normalize("NFC").trim().toLowerCase();
const normalizePath = (p: string | undefined) =>
  p ? p.normalize("NFC").replace(/\/+$/, "").toLowerCase() : "";
const stripOneExt = (name: string) => name.replace(/\.one$/i, "");

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function extractGuid(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const hyphenated = value.match(HYPHENATED_GUID_RE)?.[0];
  if (hyphenated) return hyphenated.toLowerCase();
  const compact = value.match(COMPACT_GUID_RE)?.[1]?.toLowerCase();
  if (!compact) return undefined;
  return `${compact.slice(0, 8)}-${compact.slice(8, 12)}-${compact.slice(12, 16)}-${compact.slice(16, 20)}-${compact.slice(20)}`;
}

function originOf(siteUrl: string | undefined): string | undefined {
  if (!siteUrl) return undefined;
  const parsed = URL.parse(siteUrl);
  return parsed?.origin ? parsed.origin.toLowerCase() : undefined;
}

function decodeServerRelativePath(rawPath: string): string | undefined {
  if (!rawPath.startsWith("/") || rawPath.includes("\\")) return undefined;
  const segments = rawPath.split("/");
  const decoded: string[] = [];
  for (const segment of segments) {
    const part = safeDecode(segment);
    if (part === "." || part === ".." || part.includes("/") || part.includes("\\")) {
      return undefined;
    }
    decoded.push(part);
  }
  const joined = decoded.join("/").replace(/\/+$/, "");
  return joined || "/";
}

function parseHttpsUrl(raw: string): URL | undefined {
  if (!raw || raw.includes("\\")) return undefined;
  const parsed = URL.parse(raw);
  if (!parsed || parsed.protocol !== "https:" || parsed.username || parsed.password) {
    return undefined;
  }
  return parsed;
}

type ExtractedUrlSignals = {
  /** The site the page is on. Not set for onenote.com, which shows pages of any site. */
  origin?: string;
  sectionPath?: string;
  sectionName?: string;
  folderPath?: string;
  folderName?: string;
  groupPath?: string[];
  pageId?: string;
  title?: string;
};

function parseWdTarget(wd: string): {
  sectionName?: string;
  groupPath?: string[];
  title?: string;
  pageId?: string;
} {
  const match = wd.trim().match(/^target\(([\s\S]+)\)$/i);
  if (!match) return {};
  let inner = match[1]!.trim();
  if (!inner.includes("|") && !inner.includes("/") && inner.includes("%")) {
    inner = safeDecode(inner);
  }
  inner = inner.replace(/\/+$/, "");
  const oneMatch = inner.match(/^(.*?)\.one(?:\|([^/]*))?(?:\/([\s\S]*))?$/i);
  if (!oneMatch) return {};

  const beforeOne = oneMatch[1] ?? "";
  const rawSegments = beforeOne
    .split("/")
    .map((s) => safeDecode(s).trim())
    .filter(Boolean);
  const sectionName = rawSegments.length ? rawSegments[rawSegments.length - 1] : undefined;
  const groupPath = rawSegments.length > 1 ? rawSegments.slice(0, -1) : undefined;

  const pagePart = oneMatch[3]?.trim();
  if (!pagePart) {
    return { sectionName, groupPath };
  }

  const pipe = pagePart.lastIndexOf("|");
  if (pipe >= 0) {
    const left = safeDecode(pagePart.slice(0, pipe)).trim();
    const right = pagePart.slice(pipe + 1).trim();
    const guid = extractGuid(right);
    if (guid || !right) {
      return {
        sectionName,
        groupPath,
        title: left || undefined,
        pageId: guid,
      };
    }
  }

  const title = safeDecode(pagePart).trim() || undefined;
  return { sectionName, groupPath, title };
}

function parseOneNoteFragment(hash: string): {
  pageId?: string;
  title?: string;
  basePath?: string;
} {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!raw) return {};
  const parts = raw.split("&");
  const titleParts: string[] = [];
  let inTitle = true;
  let pageId: string | undefined;
  let basePath: string | undefined;

  for (const part of parts) {
    if (inTitle) {
      if (FRAGMENT_META_RE.test(part) || part.includes("=")) {
        inTitle = false;
      } else {
        titleParts.push(part);
        continue;
      }
    }
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim().toLowerCase();
    const val = part.slice(eq + 1);
    if (key === "page-id" && !pageId) {
      pageId = extractGuid(safeDecode(val));
    } else if (key === "base-path" && !basePath) {
      basePath = safeDecode(val).trim() || undefined;
    }
  }

  const title = titleParts.length
    ? safeDecode(titleParts.join("&")).trim() || undefined
    : undefined;
  return { pageId, title, basePath };
}

function isLikelyFolderPath(decodedPath: string): boolean {
  if (!decodedPath || decodedPath === "/") return false;
  if (decodedPath.startsWith("/:")) return false; // SharePoint sharing link e.g. /:o:/s/...
  if (SHAREPOINT_SYSTEM_PATH_RE.test(`${decodedPath}/`)) return false;
  const parts = decodedPath.split("/").filter(Boolean);
  if (parts.length < 2) return false;
  // Exclude bare site root such as /sites/Team or /personal/user.
  if (parts.length === 2 && SITE_ROOT_PREFIXES.has(parts[0]!.toLowerCase())) return false;
  const last = parts[parts.length - 1]!;
  if (NON_FOLDER_EXT_RE.test(last)) return false;
  return true;
}

function extractSignalsFromHttpsUrl(url: URL): ExtractedUrlSignals {
  const onSharePoint = SHAREPOINT_HOST_RE.test(url.hostname);
  const signals: ExtractedUrlSignals = ONENOTE_HOST_RE.test(url.hostname)
    ? {}
    : { origin: url.origin.toLowerCase() };

  // Only SharePoint paths are the server-relative paths that synced pages carry.
  const decodedPath = onSharePoint ? decodeServerRelativePath(url.pathname) : undefined;
  if (decodedPath && /\.one$/i.test(decodedPath)) {
    signals.sectionPath = decodedPath;
    const base = decodedPath.slice(decodedPath.lastIndexOf("/") + 1);
    signals.sectionName = stripOneExt(base).trim() || undefined;
  } else if (decodedPath && isLikelyFolderPath(decodedPath)) {
    signals.folderPath = decodedPath;
    signals.folderName = decodedPath.slice(decodedPath.lastIndexOf("/") + 1) || undefined;
  }

  // SharePoint library viewer links sometimes pass the server-relative path in `id=...`.
  if (onSharePoint && !signals.sectionPath) {
    const idParam = url.searchParams.get("id")?.trim();
    if (idParam?.startsWith("/")) {
      const decodedId = decodeServerRelativePath(idParam);
      if (decodedId && /\.one$/i.test(decodedId)) {
        signals.sectionPath = decodedId;
        const base = decodedId.slice(decodedId.lastIndexOf("/") + 1);
        signals.sectionName = stripOneExt(base).trim() || undefined;
      } else if (decodedId && !signals.folderPath && isLikelyFolderPath(decodedId)) {
        signals.folderPath = decodedId;
        signals.folderName = decodedId.slice(decodedId.lastIndexOf("/") + 1) || undefined;
      }
    }
  }

  const fragment = parseOneNoteFragment(url.hash);
  if (fragment.pageId) signals.pageId = fragment.pageId;
  if (fragment.title) signals.title = fragment.title;
  if (fragment.basePath && !signals.folderPath && !signals.sectionPath) {
    const baseUrl = parseHttpsUrl(fragment.basePath);
    if (baseUrl && baseUrl.origin.toLowerCase() === signals.origin) {
      const baseDecoded = decodeServerRelativePath(baseUrl.pathname);
      if (baseDecoded && isLikelyFolderPath(baseDecoded)) {
        signals.folderPath = baseDecoded;
        signals.folderName = baseDecoded.slice(baseDecoded.lastIndexOf("/") + 1) || undefined;
      }
    }
  }

  const wd = url.searchParams.get("wd");
  if (wd) {
    const target = parseWdTarget(wd);
    if (!signals.sectionName && target.sectionName) signals.sectionName = target.sectionName;
    if (!signals.groupPath && target.groupPath) signals.groupPath = target.groupPath;
    if (!signals.pageId && target.pageId) signals.pageId = target.pageId;
    if (!signals.title && target.title) signals.title = target.title;
  }

  if (!signals.sectionName) {
    const fileParam = url.searchParams.get("file")?.trim();
    if (fileParam && /\.one$/i.test(fileParam)) {
      signals.sectionName = stripOneExt(fileParam).trim() || undefined;
    }
  }

  return signals;
}

function distinctTitles(candidates: readonly (string | undefined)[]): string[] {
  const seen = new Set<string>();
  return candidates.filter((candidate): candidate is string => {
    const key = candidate ? normalize(candidate) : "";
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Validates and parses a `nox://onenote/open?...` or legacy `nox-onenote://open?...`
 * deep link, extracting matching signals from query params and embedded SharePoint URLs.
 */
export function parseOneNoteDeepLink(raw: string): ParsedOneNoteDeepLink | undefined {
  if (!raw || raw.length > MAX_DEEP_LINK_LENGTH || raw.includes("\\")) return undefined;
  const parsed = URL.parse(raw);
  if (!parsed || parsed.username || parsed.password || parsed.port) return undefined;

  let scheme: "nox" | "nox-onenote";
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol === "nox:") {
    if (host !== "onenote" || parsed.pathname !== "/open") return undefined;
    scheme = "nox";
  } else if (parsed.protocol === "nox-onenote:") {
    if (host !== "open" || (parsed.pathname && parsed.pathname !== "/")) return undefined;
    scheme = "nox-onenote";
  } else {
    return undefined;
  }

  const rawUrl = parsed.searchParams.get("url")?.trim() || undefined;
  const rawWebUrl = parsed.searchParams.get("webUrl")?.trim() || undefined;
  const rawPageId = parsed.searchParams.get("pageId")?.trim() || undefined;
  const rawTitle = parsed.searchParams.get("title")?.trim() || undefined;
  const rawSection = parsed.searchParams.get("section")?.trim() || undefined;

  if (!rawUrl && !rawWebUrl && !rawPageId && !rawTitle) return undefined;

  let primaryUrl: URL | undefined;
  if (rawUrl) {
    primaryUrl = parseHttpsUrl(rawUrl);
    if (!primaryUrl) return undefined;
  }
  let secondaryUrl: URL | undefined;
  if (rawWebUrl) {
    secondaryUrl = parseHttpsUrl(rawWebUrl);
    if (!secondaryUrl) return undefined;
  }

  const urlSignals = primaryUrl ? extractSignalsFromHttpsUrl(primaryUrl) : undefined;
  const webSignals = secondaryUrl ? extractSignalsFromHttpsUrl(secondaryUrl) : undefined;

  const explicitPageId = extractGuid(rawPageId);
  const pageId = explicitPageId ?? urlSignals?.pageId ?? webSignals?.pageId;
  const siteOrigin = urlSignals?.origin ?? webSignals?.origin;
  const sectionPath = urlSignals?.sectionPath ?? webSignals?.sectionPath;
  const folderPath = sectionPath ? undefined : (urlSignals?.folderPath ?? webSignals?.folderPath);
  const folderName = sectionPath ? undefined : (urlSignals?.folderName ?? webSignals?.folderName);
  const section = rawSection
    ? stripOneExt(rawSection).trim() || undefined
    : (urlSignals?.sectionName ?? webSignals?.sectionName);
  const groupPath = urlSignals?.groupPath ?? webSignals?.groupPath;
  const urlTitles = distinctTitles([urlSignals?.title, webSignals?.title]);
  const titles = distinctTitles([rawTitle, ...urlTitles]);
  const title = titles[0];

  return {
    raw,
    scheme,
    url: rawUrl,
    webUrl: rawWebUrl,
    pageId,
    title,
    titles,
    urlTitles,
    section,
    siteOrigin,
    sectionPath,
    folderPath,
    folderName,
    groupPath,
  };
}

/** Whether `raw` is a valid OneNote deep link accepted by Nox. */
export function isOneNoteDeepLink(raw: string): boolean {
  return parseOneNoteDeepLink(raw) !== undefined;
}

/**
 * Whether the link says which page, section or notebook it means. A bare sharing
 * link (`/:o:/s/Team/Eabc`) does not: only SharePoint can resolve it.
 */
export function identifiesPage(parsed: ParsedOneNoteDeepLink): boolean {
  return !!(
    parsed.pageId ||
    parsed.title ||
    parsed.section ||
    parsed.sectionPath ||
    parsed.folderPath
  );
}

/** The https address that shows the link's page in a browser, if it carries one. */
export function browserUrl(parsed: ParsedOneNoteDeepLink): string | undefined {
  if (parsed.webUrl) return parsed.webUrl;
  if (!parsed.url) return undefined;
  const url = parseHttpsUrl(parsed.url);
  if (!url) return undefined;
  // Without `web=1`, SharePoint downloads a `.one` file instead of showing it.
  if (
    SHAREPOINT_HOST_RE.test(url.hostname) &&
    /\.one$/i.test(url.pathname) &&
    !url.searchParams.has("web")
  ) {
    url.searchParams.set("web", "1");
  }
  return url.href;
}

/** Finds the first valid OneNote deep link argument in an argv array (skipping argv[0]). */
export function findOneNoteDeepLink(argv: readonly string[]): string | undefined {
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (arg && isOneNoteDeepLink(arg)) return arg;
  }
  return undefined;
}

function matchesOrigin(siteUrl: string | undefined, expectedOrigin: string | undefined): boolean {
  if (!expectedOrigin) return true;
  const actual = originOf(siteUrl);
  return actual !== undefined && actual === expectedOrigin;
}

function matchesSectionPath(
  candidate: OneNotePageCandidate,
  parsed: ParsedOneNoteDeepLink,
): boolean {
  if (!parsed.sectionPath || !candidate.link.sectionPath) return false;
  if (normalizePath(candidate.link.sectionPath) !== normalizePath(parsed.sectionPath)) return false;
  return matchesOrigin(candidate.link.siteUrl, parsed.siteOrigin);
}

function matchesFolderPath(
  candidate: OneNotePageCandidate,
  parsed: ParsedOneNoteDeepLink,
): boolean {
  if (!parsed.folderPath) return false;
  if (!matchesOrigin(candidate.link.siteUrl, parsed.siteOrigin)) return false;
  const target = normalizePath(parsed.folderPath);
  const nb = normalizePath(candidate.link.notebookId);
  const sp = normalizePath(candidate.link.sectionPath);
  return (!!nb && nb === target) || (!!sp && sp.startsWith(`${target}/`));
}

/** Whether the link names a folder that `candidate` is known to be outside of. */
function outsideFolder(
  candidate: OneNotePageCandidate,
  parsed: ParsedOneNoteDeepLink,
): boolean {
  return (
    !!parsed.folderPath &&
    !!(candidate.link.notebookId || candidate.link.sectionPath) &&
    !matchesFolderPath(candidate, parsed)
  );
}

function matchesSectionName(
  candidate: OneNotePageCandidate,
  parsed: ParsedOneNoteDeepLink,
): boolean {
  if (!parsed.section || !candidate.link.sectionName) return false;
  return normalize(candidate.link.sectionName) === normalize(parsed.section);
}

function matchesGroupPath(
  candidate: OneNotePageCandidate,
  groupPath: readonly string[] | undefined,
): boolean {
  if (!groupPath?.length) return true;
  const candidateGroups = candidate.link.groupPath ?? [];
  if (candidateGroups.length < groupPath.length) return false;
  const offset = candidateGroups.length - groupPath.length;
  return groupPath.every(
    (part, i) => normalize(candidateGroups[offset + i]!) === normalize(part),
  );
}

function titleMatchesContainerName(
  title: string | undefined,
  containerName: string | undefined,
): boolean {
  if (!title) return true;
  if (!containerName) return false;
  const normTitle = normalize(title);
  const normContainer = normalize(containerName);
  return (
    normTitle === normContainer ||
    normalize(stripOneExt(title)) === normalize(stripOneExt(containerName))
  );
}

function titlesMatchContainerName(
  titles: readonly string[],
  containerName: string | undefined,
): boolean {
  if (!titles.length) return true;
  if (!containerName) return false;
  return titles.every((t) => titleMatchesContainerName(t, containerName));
}

function pickPreferredSectionPage(candidates: readonly OneNotePageCandidate[]): OneNotePageCandidate {
  let best = candidates[0]!;
  for (let i = 1; i < candidates.length; i++) {
    const curr = candidates[i]!;
    const bestMod = best.modified ?? -1;
    const currMod = curr.modified ?? -1;
    if (currMod > bestMod) {
      best = curr;
    } else if (currMod === bestMod && best.created !== undefined && curr.created !== undefined) {
      if (curr.created < best.created) best = curr;
    }
  }
  return best;
}

function narrowBy<T>(items: readonly T[], predicate: (item: T) => boolean): readonly T[] {
  const filtered = items.filter(predicate);
  return filtered.length ? filtered : items;
}

/**
 * Resolves a `nox://onenote/open?...` or legacy `nox-onenote://open?...` deep link
 * against synced OneNote pages using structured priority matching.
 */
export function resolveOneNoteDeepLink(
  raw: string,
  pages: readonly OneNotePageCandidate[],
): ResolveOneNoteResult {
  const parsed = parseOneNoteDeepLink(raw);
  if (!parsed) return { status: "invalid" };

  // 1. Exact pageId GUID match (preferring matching sectionPath if multiple).
  if (parsed.pageId) {
    const exact = pages.filter((p) => extractGuid(p.link.pageId) === parsed.pageId);
    if (exact.length === 1) {
      return { status: "matched", id: exact[0]!.id, match: "pageId", parsed };
    }
    if (exact.length > 1) {
      let narrowed: readonly OneNotePageCandidate[] = exact;
      if (parsed.sectionPath) narrowed = narrowBy(narrowed, (p) => matchesSectionPath(p, parsed));
      if (narrowed.length > 1 && parsed.siteOrigin && narrowed.some((p) => p.link.siteUrl)) {
        narrowed = narrowBy(narrowed, (p) => matchesOrigin(p.link.siteUrl, parsed.siteOrigin));
      }
      if (narrowed.length > 1 && parsed.section) {
        narrowed = narrowBy(narrowed, (p) => matchesSectionName(p, parsed));
      }
      if (narrowed.length > 1 && parsed.titles.length) {
        for (const candidateTitle of parsed.titles) {
          const byT = narrowBy(narrowed, (p) => normalize(p.title) === normalize(candidateTitle));
          if (byT.length < narrowed.length) {
            narrowed = byT;
            break;
          }
        }
      }
      if (narrowed.length === 1) {
        return { status: "matched", id: narrowed[0]!.id, match: "pageId", parsed };
      }
      return { status: "ambiguous", parsed, candidateIds: narrowed.map((p) => p.id) };
    }
  }

  // 2. Matching sectionPath (+ siteUrl origin) + title match.
  if (parsed.sectionPath && parsed.titles.length) {
    for (const candidateTitle of parsed.titles) {
      const normTitle = normalize(candidateTitle);
      const byPathAndTitle = pages.filter(
        (p) => matchesSectionPath(p, parsed) && normalize(p.title) === normTitle,
      );
      if (byPathAndTitle.length === 1) {
        return { status: "matched", id: byPathAndTitle[0]!.id, match: "sectionPath+title", parsed };
      }
      if (byPathAndTitle.length > 1) {
        return { status: "ambiguous", parsed, candidateIds: byPathAndTitle.map((p) => p.id) };
      }
    }
  }

  // 3. Unique title match (narrowed by sectionPath / siteOrigin / section / groupPath if ambiguous).
  for (const candidateTitle of parsed.titles) {
    const normTitle = normalize(candidateTitle);
    const byTitle = pages.filter((p) => normalize(p.title) === normTitle);
    if (byTitle.length === 1) {
      const only = byTitle[0]!;
      const originMismatch =
        parsed.siteOrigin && only.link.siteUrl && !matchesOrigin(only.link.siteUrl, parsed.siteOrigin);
      const sectionPathMismatch =
        parsed.sectionPath &&
        only.link.sectionPath &&
        normalizePath(only.link.sectionPath) !== normalizePath(parsed.sectionPath);
      const sectionNameMismatch =
        parsed.section &&
        only.link.sectionName &&
        !matchesSectionName(only, parsed);
      if (
        !originMismatch &&
        !sectionPathMismatch &&
        !sectionNameMismatch &&
        !outsideFolder(only, parsed)
      ) {
        return { status: "matched", id: only.id, match: "title", parsed };
      }
    } else if (byTitle.length > 1) {
      let narrowed: readonly OneNotePageCandidate[] = byTitle;
      if (parsed.sectionPath) {
        narrowed = narrowed.filter((p) => matchesSectionPath(p, parsed));
      } else {
        if (parsed.siteOrigin && narrowed.some((p) => p.link.siteUrl)) {
          narrowed = narrowed.filter((p) => matchesOrigin(p.link.siteUrl, parsed.siteOrigin));
        }
        if (parsed.section) {
          narrowed = narrowed.filter((p) => matchesSectionName(p, parsed));
        }
        if (narrowed.length > 1 && parsed.groupPath?.length) {
          narrowed = narrowBy(narrowed, (p) => matchesGroupPath(p, parsed.groupPath));
        }
        narrowed = narrowed.filter((p) => !outsideFolder(p, parsed));
      }
      if (narrowed.length === 1) {
        return { status: "matched", id: narrowed[0]!.id, match: "title", parsed };
      }
      if (narrowed.length > 1) {
        return { status: "ambiguous", parsed, candidateIds: narrowed.map((p) => p.id) };
      }
    }
  }

  // 4. Section or notebook target (only when no specific pageId and no distinct page title).
  if (!parsed.pageId) {
    // 4a. Direct .one sectionPath match.
    if (parsed.sectionPath && titlesMatchContainerName(parsed.titles, parsed.section)) {
      const inSection = pages.filter((p) => matchesSectionPath(p, parsed));
      if (inSection.length) {
        const picked = pickPreferredSectionPage(inSection);
        return { status: "matched", id: picked.id, match: "section", parsed };
      }
    }

    // 4b. Unique section match by section name (e.g. Doc.aspx wd=target(Section.one|secGuid/)).
    if (!parsed.sectionPath && parsed.section && titlesMatchContainerName(parsed.titles, parsed.section)) {
      let inSection = pages.filter((p) => matchesSectionName(p, parsed));
      if (parsed.siteOrigin && inSection.some((p) => p.link.siteUrl)) {
        inSection = inSection.filter((p) => matchesOrigin(p.link.siteUrl, parsed.siteOrigin));
      }
      if (parsed.groupPath?.length) {
        inSection = inSection.filter((p) => matchesGroupPath(p, parsed.groupPath));
      }
      if (inSection.length) {
        const distinctSections = new Set(
          inSection.map((p) => `${originOf(p.link.siteUrl) ?? ""}\0${normalizePath(p.link.sectionPath)}`),
        );
        if (distinctSections.size === 1) {
          const picked = pickPreferredSectionPage(inSection);
          return { status: "matched", id: picked.id, match: "section", parsed };
        }
        return { status: "ambiguous", parsed, candidateIds: inSection.map((p) => p.id) };
      }
    }

    // 4c. SharePoint notebook / section-group folder URL. The path already says which
    // notebook it is, so an explicit title that matches nothing (a Teams tab's label)
    // is ignored. A title inside the URL names a page and still has to match.
    if (parsed.folderPath) {
      const inFolder = pages.filter((p) => matchesFolderPath(p, parsed));
      if (inFolder.length) {
        const titleOk =
          titlesMatchContainerName(parsed.urlTitles, parsed.folderName) ||
          inFolder.some((p) => titlesMatchContainerName(parsed.urlTitles, p.link.notebookName));
        if (titleOk) {
          const distinctNotebooks = new Set(
            inFolder.map((p) => `${originOf(p.link.siteUrl) ?? ""}\0${normalizePath(p.link.notebookId)}`),
          );
          if (distinctNotebooks.size === 1) {
            const picked = pickPreferredSectionPage(inFolder);
            return { status: "matched", id: picked.id, match: "notebook", parsed };
          }
          return { status: "ambiguous", parsed, candidateIds: inFolder.map((p) => p.id) };
        }
      }
    }

    // 4d. Notebook web URL with only title (no sectionPath/section/folderPath) matching a unique notebookName.
    if (!parsed.sectionPath && !parsed.section && !parsed.folderPath && parsed.title) {
      const normTitle = normalize(parsed.title);
      let inNotebook = pages.filter(
        (p) => p.link.notebookName && normalize(p.link.notebookName) === normTitle,
      );
      if (parsed.siteOrigin && inNotebook.some((p) => p.link.siteUrl)) {
        inNotebook = inNotebook.filter((p) => matchesOrigin(p.link.siteUrl, parsed.siteOrigin));
      }
      if (inNotebook.length) {
        const distinctNotebooks = new Set(
          inNotebook.map((p) => `${originOf(p.link.siteUrl) ?? ""}\0${normalizePath(p.link.notebookId)}`),
        );
        if (distinctNotebooks.size === 1) {
          const picked = pickPreferredSectionPage(inNotebook);
          return { status: "matched", id: picked.id, match: "notebook", parsed };
        }
      }
    }
  }

  return { status: "not-found", parsed };
}

/**
 * Only navigate to synced notes. Graph page IDs and local OneNote IDs
 * sometimes differ, so fall back to sectionPath/title when unambiguous.
 */
export function resolvePage(
  raw: string,
  pages: readonly OneNotePageCandidate[],
): string | undefined {
  const result = resolveOneNoteDeepLink(raw, pages);
  return result.status === "matched" ? result.id : undefined;
}

/** Finds a discovered notebook whose folder contains the deep link's SharePoint path. */
export function findMatchingNotebook(
  parsed: ParsedOneNoteDeepLink,
  notebooks: readonly OneNoteNotebook[],
): OneNoteNotebook | undefined {
  const targetPath = normalizePath(parsed.sectionPath ?? parsed.folderPath);
  if (!targetPath) return undefined;
  return notebooks.find((nb) => {
    if (!matchesOrigin(nb.siteUrl, parsed.siteOrigin)) return false;
    const folder = normalizePath(nb.folder);
    return !!folder && (targetPath === folder || targetPath.startsWith(`${folder}/`));
  });
}

/**
 * Selects which synced sections to download when retrying a deep link that did not
 * match locally. Narrowing by sectionPath/folderPath/section keeps lookups fast.
 */
export function selectMatchingSections(
  parsed: ParsedOneNoteDeepLink,
  sections: readonly SyncSectionMeta[],
): { sections: SyncSectionMeta[]; targeted: boolean } {
  if (parsed.sectionPath) {
    const target = normalizePath(parsed.sectionPath);
    const matches = sections.filter(
      (s) =>
        normalizePath(s.sectionPath) === target &&
        matchesOrigin(s.siteUrl, parsed.siteOrigin),
    );
    return { sections: matches, targeted: true };
  }
  if (parsed.folderPath) {
    const target = normalizePath(parsed.folderPath);
    const matches = sections.filter(
      (s) =>
        normalizePath(s.sectionPath).startsWith(`${target}/`) &&
        matchesOrigin(s.siteUrl, parsed.siteOrigin),
    );
    return { sections: matches, targeted: true };
  }
  if (parsed.section) {
    const normSec = normalize(parsed.section);
    let matches = sections.filter(
      (s) =>
        normalize(s.sectionName) === normSec &&
        matchesOrigin(s.siteUrl, parsed.siteOrigin),
    );
    if (parsed.groupPath?.length && matches.length > 1) {
      const groupFiltered = matches.filter((s) => {
        if (s.groupPath.length < parsed.groupPath!.length) return false;
        const offset = s.groupPath.length - parsed.groupPath!.length;
        return parsed.groupPath!.every(
          (part, i) => normalize(s.groupPath[offset + i]!) === normalize(part),
        );
      });
      if (groupFiltered.length) matches = groupFiltered;
    }
    return { sections: matches, targeted: true };
  }
  return { sections: [...sections], targeted: false };
}
