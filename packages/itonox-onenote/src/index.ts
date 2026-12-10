import { pageToCanvas } from "./canvas";
import { pageFingerprint, readSection, type SectionContent } from "./read-section";
import type { SectionResponse } from "./section.worker";

export { fingerprint } from "./fingerprint";
export { readSection, type SectionContent } from "./read-section";
export {
  diffSceneForOneNote,
  elementSyncSignature,
  extractOneNoteBaseline,
  type NewTextBox,
  type SceneWritePlan,
} from "./sync-diff";

async function parseBytes(
  bytes: ArrayBuffer,
  importedPageIds: string[],
  sync = false,
) {
  if (bytes.byteLength > 512 * 1024 * 1024) {
    throw new Error("OneNote section exceeds the 512 MiB input limit.");
  }
  if (typeof Worker === "undefined") {
    const content = readSection(bytes, importedPageIds);
    const fingerprints = new Map<string, string>();
    if (sync) {
      for (const page of content.pages) {
        fingerprints.set(
          page.id,
          await pageFingerprint(page, content.pdfs.get(page.id)),
        );
      }
    }
    return { content, fingerprints };
  }
  const worker = new Worker(new URL("./section.worker.ts", import.meta.url), {
    type: "module",
  });
  try {
    return await new Promise<
      Extract<SectionResponse, { content: SectionContent }>
    >((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<SectionResponse>) => {
        if ("error" in data) reject(new Error(data.error));
        else resolve(data);
      };
      worker.onerror = () =>
        reject(new Error("Could not read the OneNote section."));
      worker.onmessageerror = () =>
        reject(new Error("Could not read the OneNote pages."));
      worker.postMessage({ bytes, importedPageIds, sync }, [bytes]);
    });
  } finally {
    worker.terminate();
  }
}

function convertPage(
  page: SectionContent["pages"][number],
  pdfs?: Map<string, ArrayBuffer>,
) {
  return pageToCanvas(page, pdfs, async (bytes) => {
    const { renderPdf } = await import("@itonox/pdf");
    const result = await renderPdf(bytes, async (count) => ({
      pages: Array.from({ length: count }, (_, index) => index + 1),
      columns: 1,
    }));
    return result?.pages ?? [];
  });
}

export async function importOneNote(
  file: File,
  importedPageIds: string[] = [],
) {
  if (file.size > 512 * 1024 * 1024) {
    throw new Error("OneNote section exceeds the 512 MiB input limit.");
  }
  const { content } = await parseBytes(
    await file.arrayBuffer(),
    importedPageIds,
  );
  const { pages, pdfs, positions, skipped } = content;
  if (!pages.length && !skipped) {
    throw new Error("This OneNote section contains no importable pages.");
  }
  const canvases = [];
  for (const page of pages) {
    canvases.push({
      ...(await convertPage(page, pdfs.get(page.id))),
      position: positions.get(page.id)!,
      level: page.level,
    });
    pdfs.delete(page.id);
  }
  return { canvases, skipped };
}

export async function syncOneNoteSection(
  bytes: ArrayBuffer,
  shouldConvert: (pageId: string, revision: string) => boolean,
) {
  const { content, fingerprints } = await parseBytes(bytes, [], true);
  const canvases = [];
  for (const page of content.pages) {
    const revision = fingerprints.get(page.id)!;
    if (shouldConvert(page.id, revision)) {
      canvases.push({
        ...(await convertPage(page, content.pdfs.get(page.id))),
        revision,
      });
    }
    content.pdfs.delete(page.id);
  }
  return {
    canvases,
    outline: content.pages.map(({ id, level, readOnly }, position) => ({
      readOnly: !!readOnly,
      id,
      level,
      position,
    })),
  };
}
