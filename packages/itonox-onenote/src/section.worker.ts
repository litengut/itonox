import { pageFingerprint, readSection } from "./read-section";
import type { SectionContent } from "./read-section";

export type SectionResponse =
  | { content: SectionContent; fingerprints: Map<string, string> }
  | { error: string };

self.onmessage = async ({
  data,
}: MessageEvent<{
  bytes: ArrayBuffer;
  importedPageIds: string[];
  sync?: boolean;
}>) => {
  try {
    const content = readSection(data.bytes, data.importedPageIds);
    const transfers = [...content.pdfs.values()].flatMap((pdfs) => [
      ...pdfs.values(),
    ]);
    const fingerprints = new Map<string, string>();
    if (data.sync) {
      for (const page of content.pages) {
        fingerprints.set(
          page.id,
          await pageFingerprint(page, content.pdfs.get(page.id)),
        );
      }
    }
    const response: SectionResponse = { content, fingerprints };
    self.postMessage(response, { transfer: transfers });
  } catch (error) {
    const response: SectionResponse = {
      error: error instanceof Error ? error.message : String(error),
    };
    self.postMessage(response);
  }
};
