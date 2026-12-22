import type { FileId } from "@excalidraw/element/types";
import type { BinaryFiles, DataURL } from "@excalidraw/excalidraw/types";
import type { CanvasElementSkeletons, CanvasService } from "@nox/canvas/augment";
import {
  activeNoteOf,
  extensionBridge,
  type CoreServices,
} from "@nox/core/extensions";
import { isKind, noteTitle } from "@nox/core/notes";
import { createSignal } from "solid-js";
import type { PDFExportSettings } from "./export";
import type { PdfApi, PdfImportRequest } from "./types";

const pdfApi = extensionBridge<PdfApi>("pdf");

export type PdfExportOptions = PDFExportSettings & {
  theme: "light" | "dark";
  selectedOnly: boolean;
};

export type PdfServices = CoreServices & { canvas: CanvasService };

/** The PDF extension's state: the export dialog, the import page picker, and the work behind them. */
export function createPdfState(services: PdfServices) {
  const [exportOpen, setExportOpen] = createSignal(false);
  const [importRequest, setImportRequest] = createSignal<PdfImportRequest | null>(null);

  /** The open canvas's elements to export: all of them, or only the selected ones. */
  function exportElements(selectedOnly: boolean) {
    const scene = services.canvas.activeScene();
    const elements = scene.elements.filter((element) => !element.isDeleted);
    if (!selectedOnly) return { scene, elements };
    const { selectedIds } = services.canvas.view();
    return { scene, elements: elements.filter((element) => selectedIds[element.id]) };
  }

  async function exportCanvas(options: PdfExportOptions) {
    const note = activeNoteOf(services);
    if (!note || !isKind(note, "canvas")) throw new Error("Open a canvas to export.");
    const { scene, elements } = exportElements(options.selectedOnly);
    if (!elements.length)
      throw new Error(
        options.selectedOnly
          ? "Select at least one element to export."
          : "Add something to the canvas before exporting.",
      );

    const [{ exportToSvg }, { applyDarkModeFilter }, layoutTools] = await Promise.all([
      import("@excalidraw/excalidraw"),
      import("@excalidraw/common"),
      import("./export"),
    ]);
    const { buildPdfDocumentHtml, resolvePaperColor, resolvePdfLayout } = layoutTools;
    const svg = await exportToSvg({
      elements,
      files: scene.files,
      exportPadding: options.padding,
      appState: {
        exportBackground: !options.transparent,
        exportWithDarkMode: options.theme === "dark",
        viewBackgroundColor: scene.background,
      },
    });

    const svgWidth = parseFloat(svg.getAttribute("width") || "0");
    const svgHeight = parseFloat(svg.getAttribute("height") || "0");
    const layout = resolvePdfLayout(svgWidth, svgHeight, options);
    const effectiveSceneBackground =
      options.theme === "dark" ? applyDarkModeFilter(scene.background) : scene.background;
    const backgroundColor = resolvePaperColor(
      options.paperColor,
      options.customPaperColor,
      options.theme,
      effectiveSceneBackground,
    );

    const { html, pageWidth, pageHeight } = buildPdfDocumentHtml({
      svg,
      pageDimensions: layout.pageDimensions,
      margin: layout.margin,
      scale: layout.scale,
      alignment: options.alignment,
      backgroundColor,
    });

    const filename = `${noteTitle(note).replace(/[\\/:*?"<>|]/g, "-") || "canvas"}.pdf`;
    return pdfApi.invoke("export", {
      html,
      filename,
      pageWidth,
      pageHeight,
      openAfterExport: options.openAfterExport,
    });
  }

  /** Asks which pages to import, then places them on the open canvas (or a new one). */
  async function importPdf(file: File, at?: { x: number; y: number }) {
    const [{ parseCrop, renderPdf }, bytes] = await Promise.all([
      import("./render"),
      file.arrayBuffer(),
    ]);
    const rendered = await renderPdf(
      bytes,
      (count, thumbnail) =>
        new Promise((resolve) =>
          setImportRequest({
            name: file.name,
            count,
            thumbnail: (page) => thumbnail(page),
            confirm: (pages, columns, crop) => {
              if (!pages.length) throw new Error("Choose at least one page.");
              if (!Number.isInteger(columns) || columns < 1)
                throw new Error("Columns must be a whole number from 1.");
              resolve({ pages, columns, crop: parseCrop(crop) });
            },
            cancel: () => resolve(null),
          }),
        ),
    );
    if (!rendered) return;
    const files: BinaryFiles = {};
    const gap = 32;
    // Pages are placed at twice their PDF point size so text is readable at
    // 100% zoom.
    const size = 2;
    const width = Math.max(...rendered.pages.map((page) => page.width)) * size + gap;
    const height = Math.max(...rendered.pages.map((page) => page.height)) * size + gap;
    const elements: CanvasElementSkeletons = rendered.pages.map((page, index) => {
      const id = crypto.randomUUID() as FileId;
      files[id] = {
        id,
        dataURL: page.image as DataURL,
        mimeType: "image/png",
        created: Date.now(),
      };
      return {
        type: "image",
        fileId: id,
        width: page.width * size,
        height: page.height * size,
        x: (index % rendered.columns) * width,
        y: Math.floor(index / rendered.columns) * height,
        status: "saved",
        locked: true,
        customData: {
          pdfName: file.name,
          pdfPage: page.page,
          pdfText: page.text,
          pdfRotation: page.rotation,
          // Invert the page bitmap in dark mode, like the canvas itself.
          invertBitmapInDarkmode: true,
        },
      };
    });
    // A dropped PDF starts where it was dropped.
    const count = await services.canvas.insertElements({
      title: file.name.replace(/\.[^.]+$/, ""),
      elements,
      files,
      at,
    });
    services.ui.message(`Imported ${count} PDF ${count === 1 ? "page" : "pages"}.`);
  }

  return {
    exportOpen,
    setExportOpen,
    importRequest,
    closeImport: () => setImportRequest(null),
    exportElements,
    exportCanvas,
    importPdf,
  };
}

export type PdfState = ReturnType<typeof createPdfState>;
