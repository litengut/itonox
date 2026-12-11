import { fingerprint } from "./fingerprint";
import { parseSectionWithAttachments } from "./parser";
import type { PageSnapshot } from "./parser";

export type SectionContent = {
  pages: PageSnapshot[];
  pdfs: Map<PageSnapshot["id"], Map<string, ArrayBuffer>>;
  positions: Map<string, number>;
  skipped: number;
};

export async function pageFingerprint(
  page: PageSnapshot,
  pagePdfs?: Map<string, ArrayBuffer>,
) {
  const payloads = [...(pagePdfs ?? [])];
  const attachmentHashes = await Promise.all(
    payloads.map(async ([id, bytes]) => [id, await fingerprint(bytes)]),
  );
  // Title editability is derived metadata. Keep persisted revisions
  // comparable to those written before the property was introduced.
  const { titleEditable, ...revisionContent } = page;
  return fingerprint(JSON.stringify([revisionContent, attachmentHashes]));
}

export async function sectionPageFingerprints({ pages, pdfs }: SectionContent) {
  const fingerprints = new Map<string, string>();
  for (const page of pages) {
    fingerprints.set(page.id, await pageFingerprint(page, pdfs.get(page.id)));
  }
  return fingerprints;
}

export function readSection(
  bytes: ArrayBuffer,
  importedPageIds: string[],
): SectionContent {
  const { snapshot, payloads, positions, skipped } =
    parseSectionWithAttachments(
      new Uint8Array(bytes),
      new Set(importedPageIds),
    );
  const { pages } = snapshot;
  const pdfs: SectionContent["pdfs"] = new Map();
  for (const page of pages) {
    const attachments = new Map<string, ArrayBuffer>();
    for (const { id } of page.pdfAttachments) {
      const payload = payloads.get(page.id)?.get(id);
      if (
        payload &&
        payload.length <= 50 * 1024 * 1024 &&
        new TextDecoder().decode(payload.subarray(0, 1024)).includes("%PDF-")
      ) {
        attachments.set(id, Uint8Array.from(payload).buffer);
      }
    }
    if (attachments.size) pdfs.set(page.id, attachments);
  }
  return { pages, pdfs, positions, skipped };
}
