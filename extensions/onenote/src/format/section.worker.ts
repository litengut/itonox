import { readSection, sectionPageFingerprints, type SectionContent } from "./read-section";

export type SectionResponse =
  | { content: SectionContent; fingerprints: Map<string, string> }
  | { error: string };

self.onmessage = async ({
  data,
}: MessageEvent<{ bytes: ArrayBuffer }>) => {
  try {
    const content = readSection(data.bytes);
    const transfers = [...content.pdfs.values()].flatMap((pdfs) => [
      ...pdfs.values(),
    ]);
    const fingerprints = await sectionPageFingerprints(content);
    const response: SectionResponse = { content, fingerprints };
    self.postMessage(response, { transfer: transfers });
  } catch (error) {
    const response: SectionResponse = {
      error: error instanceof Error ? error.message : String(error),
    };
    self.postMessage(response);
  }
};
