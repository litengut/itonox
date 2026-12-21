import type { OneNoteLink } from "./link";

type Candidate = { id: string; title: string; link: OneNoteLink };
const guid = /[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/i;
const normalize = (text: string) => text.normalize("NFC").trim().toLowerCase();

/** Only navigate to synced notes. Graph page IDs and local OneNote IDs
 * sometimes differ, so use the title only if it resolves unambiguously. */
export function resolvePage(raw: string, pages: Candidate[]): string | undefined {
  const url = URL.parse(raw);
  if (!url || url.protocol !== "nox-onenote:" || url.host !== "open" ||
      url.username || url.password || (url.pathname && url.pathname !== "/")) return;
  const id = url.searchParams.get("pageId")?.match(guid)?.[0].toLowerCase();
  const title = normalize(url.searchParams.get("title") ?? "");
  const section = normalize(url.searchParams.get("section") ?? "");
  const exact = id ? pages.filter(p => p.link.pageId.match(guid)?.[0].toLowerCase() === id) : [];
  const matches = exact.length ? exact : pages.filter(p => title && normalize(p.title) === title);
  if (matches.length === 1) return matches[0].id;
  const scoped = matches.filter(p => section && normalize(p.link.sectionName) === section);
  return scoped.length === 1 ? scoped[0].id : undefined;
}
