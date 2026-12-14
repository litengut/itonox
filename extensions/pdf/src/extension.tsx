/** @jsxImportSource @solidjs/web */
import { defineExtension } from "@itonox/core/extensions";
import { ArrowDownToLine } from "lucide";
import { createPdfState } from "./state";
import { PdfExportDialog } from "./ui/PdfExportDialog";
import { PdfImportDialog } from "./ui/PdfImportDialog";

/** PDF import (pages onto a canvas) and canvas export as PDF. */
export const pdfExtension = defineExtension({
  id: "pdf",
  name: "PDF",
  description: "Import PDF pages onto a canvas and export canvases as PDF.",
  activate(ext, app) {
    const pdf = createPdfState(app);
    const openExport = () => {
      if (app.activeNote()?.kind !== "canvas") {
        app.showMessage("Open a canvas to export.");
        return;
      }
      pdf.setExportOpen(true);
    };
    ext.registerFileImporter({
      id: "pdf",
      extensions: [".pdf"],
      mimeTypes: ["application/pdf"],
      import: (file, at) => pdf.importPdf(file, at),
    });
    ext.registerExportTarget({ id: "pdf", label: "PDF", run: openExport });
    ext.registerCommands(() => [
      {
        group: "Canvas" as const,
        label: "Export canvas as PDF",
        icon: ArrowDownToLine,
        run: openExport,
      },
    ]);
    ext.registerDialog({
      component: () => <PdfExportDialog app={app} state={pdf} />,
      open: () => pdf.exportOpen(),
    });
    ext.registerDialog({
      component: () => <PdfImportDialog state={pdf} />,
      open: () => !!pdf.importRequest(),
    });
  },
});
