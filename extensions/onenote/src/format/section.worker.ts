import { readSection, sectionPageFingerprints, type SectionContent } from "./read-section";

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
    const fingerprints = data.sync
      ? await sectionPageFingerprints(content)
      : new Map<string, string>();
    const response: SectionResponse = { content, fingerprints };
    self.postMessage(response, { transfer: transfers });
  } catch (error) {
    const response: SectionResponse = {
      error: error instanceof Error ? error.message : String(error),
    };
    self.postMessage(response);
  }
};
