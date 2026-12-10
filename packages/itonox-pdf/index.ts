export * from "./export";

import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = worker;

export type PdfCrop = [number, number, number, number];

export interface PdfPage {
  page: number;
  width: number;
  height: number;
  image: string;
  text: string;
  rotation: number;
}

export function parseCrop(input: string): PdfCrop | undefined {
  if (!input.trim()) return undefined;
  const values = input
    .trim()
    .split(/[,\s]+/)
    .map(Number);
  if (
    values.length !== 4 ||
    !values.every(Number.isFinite) ||
    values[0] >= values[2] ||
    values[1] >= values[3]
  ) {
    throw new Error(
      "Enter four PDF coordinates with positive width and height.",
    );
  }
  return values as PdfCrop;
}

export interface PdfSelection {
  /** 1-based page numbers, in import order. */
  pages: number[];
  columns: number;
  crop?: PdfCrop;
}

/** Renders a small preview of one page as a data URL. */
export type PdfThumbnail = (page: number, size?: number) => Promise<string>;

// Adapted from the Obsidian Excalidraw plugin's EmbeddedFileLoader and InsertPDFModal.
export async function renderPdf(
  bytes: ArrayBuffer,
  select: (
    count: number,
    thumbnail: PdfThumbnail,
  ) => Promise<PdfSelection | null>,
) {
  const task = getDocument({
    data: bytes,
    isEvalSupported: false,
    useSystemFonts: true,
  });
  try {
    const document = await task.promise;
    const thumbnail: PdfThumbnail = async (number, size = 240) => {
      const page = await document.getPage(number);
      const natural = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: size / Math.max(natural.width, natural.height),
      });
      const canvas = window.document.createElement("canvas");
      try {
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await page.render({
          canvasContext: canvas.getContext("2d")!,
          viewport,
          background: "white",
        }).promise;
        return canvas.toDataURL("image/jpeg", 0.8);
      } finally {
        canvas.width = canvas.height = 0;
      }
    };
    const selection = await select(document.numPages, thumbnail);
    if (!selection?.pages.length) return null;
    const pages: PdfPage[] = [];
    for (const number of selection.pages) {
      const page = await document.getPage(number);
      const natural = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: Math.min(3.2, 4000 / Math.max(natural.width, natural.height)),
      });
      const rectangle =
        selection.crop && viewport.convertToViewportRectangle(selection.crop);
      // PDF.js accounts for rotation and the page origin during conversion.
      const left = rectangle
        ? Math.max(0, Math.min(rectangle[0], rectangle[2]))
        : 0;
      const top = rectangle
        ? Math.max(0, Math.min(rectangle[1], rectangle[3]))
        : 0;
      const right = rectangle
        ? Math.min(viewport.width, Math.max(rectangle[0], rectangle[2]))
        : viewport.width;
      const bottom = rectangle
        ? Math.min(viewport.height, Math.max(rectangle[1], rectangle[3]))
        : viewport.height;
      if (right <= left || bottom <= top)
        throw new Error(`The crop does not intersect PDF page ${number}.`);
      const canvas = window.document.createElement("canvas");
      try {
        canvas.width = Math.ceil(right - left);
        canvas.height = Math.ceil(bottom - top);
        await page.render({
          canvasContext: canvas.getContext("2d")!,
          viewport,
          transform: [1, 0, 0, 1, -left, -top],
          background: "white",
        }).promise;
        const content = await page.getTextContent();
        pages.push({
          page: number,
          width: (right - left) / viewport.scale,
          height: (bottom - top) / viewport.scale,
          image: canvas.toDataURL("image/png"),
          text: content.items
            .map((item) => ("str" in item ? item.str : ""))
            .join(" "),
          rotation: page.rotate,
        });
      } finally {
        canvas.width = canvas.height = 0;
        page.cleanup();
      }
    }
    return { pages, columns: selection.columns };
  } finally {
    await task.destroy();
  }
}
