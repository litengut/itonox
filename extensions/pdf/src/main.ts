import { BrowserWindow, dialog, shell } from "electron";
import { defineMainExtension } from "@nox/core/mainExtensions";
import type { HostClient } from "@nox/core/hostClient";
import { randomUUID } from "node:crypto";
import { unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { PdfExportRequest, PdfExportResult } from "./types";

const PDF_DPI = 96;

/**
 * Renders a self-contained print HTML document to a vector PDF via Electron's
 * native `webContents.printToPDF`, matching the Obsidian Excalidraw plugin.
 */
export async function exportHtmlToPdf(
  parentWindow: BrowserWindow | null,
  request: PdfExportRequest,
): Promise<PdfExportResult> {
  if (
    !Number.isFinite(request.pageWidth) ||
    !Number.isFinite(request.pageHeight) ||
    request.pageWidth <= 0 ||
    request.pageHeight <= 0
  ) {
    throw new Error("Invalid PDF page dimensions.");
  }

  const defaultPath = request.filename.toLowerCase().endsWith(".pdf")
    ? request.filename
    : `${request.filename}.pdf`;

  const saveOptions: Electron.SaveDialogOptions = {
    defaultPath,
    filters: [
      { name: "PDF Files", extensions: ["pdf"] },
      { name: "All Files", extensions: ["*"] },
    ],
    properties: ["showOverwriteConfirmation"],
  };

  const save = parentWindow
    ? await dialog.showSaveDialog(parentWindow, saveOptions)
    : await dialog.showSaveDialog(saveOptions);

  if (save.canceled || !save.filePath) {
    return { canceled: true };
  }

  const tempPath = path.join(tmpdir(), `nox-pdf-${randomUUID()}.html`);
  let printWindow: BrowserWindow | undefined;

  try {
    await writeFile(tempPath, request.html, { encoding: "utf8", mode: 0o600 });

    printWindow = new BrowserWindow({
      show: false,
      width: Math.max(1, Math.ceil(request.pageWidth)),
      height: Math.max(1, Math.ceil(request.pageHeight)),
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    await printWindow.loadFile(tempPath);

    // Ensure embedded SVG fonts and layout settle before printing.
    await printWindow.webContents.executeJavaScript(
      "Promise.resolve(document.fonts && document.fonts.ready).then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))",
    );

    const pdfBytes = await printWindow.webContents.printToPDF({
      printBackground: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      pageSize: {
        width: Math.max(0.5, request.pageWidth / PDF_DPI),
        height: Math.max(0.5, request.pageHeight / PDF_DPI),
      },
      preferCSSPageSize: true,
    });

    await writeFile(save.filePath, pdfBytes);

    if (request.openAfterExport) {
      const openError = await shell.openPath(save.filePath);
      if (openError) {
        console.warn("Failed to open exported PDF:", openError);
      }
    }

    return { canceled: false, filePath: save.filePath };
  } finally {
    if (printWindow && !printWindow.isDestroyed()) {
      printWindow.destroy();
    }
    await unlink(tempPath).catch(() => {});
  }
}

/** PDF's main-process handler: `ext:pdf:export` saves a print document as a PDF. */
export const pdfMainExtension = defineMainExtension({
  id: "pdf",
  activateMain(ext) {
    ext.handle(
      "export",
      (client: HostClient, request: PdfExportRequest) =>
        exportHtmlToPdf(
          (ext.nativeWindow?.(client) as BrowserWindow | null | undefined) ?? null,
          request,
        ),
      { client: true },
    );
  },
});
