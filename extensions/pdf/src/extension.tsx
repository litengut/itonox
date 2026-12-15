/** @jsxImportSource @solidjs/web */
import "@itonox/canvas/augment";
import { activeNoteOf, defineExtension, points } from "@itonox/core/extensions";
import { isKind } from "@itonox/core/notes";
import { ArrowDownToLine } from "lucide";
import { createPdfState } from "./state";
import { PdfExportDialog } from "./ui/PdfExportDialog";
import { PdfImportDialog } from "./ui/PdfImportDialog";

/** PDF import (pages onto a canvas) and canvas export as PDF. */
export const pdfExtension = defineExtension({
  id: "pdf",
  name: "PDF",
  requires: ["canvas"],
  description: "Import PDF pages onto a canvas and export canvases as PDF.",
  activate(ext) {
    const { services } = ext;
    const pdf = createPdfState(services);
    const openExport = () => {
      const note = activeNoteOf(services);
      if (!note || !isKind(note, "canvas")) {
        services.ui.message("Open a canvas to export.");
        return;
      }
      pdf.setExportOpen(true);
    };
    ext.contribute(points.importers, {
      id: "pdf",
      extensions: [".pdf"],
      mimeTypes: ["application/pdf"],
      import: (file, at) => pdf.importPdf(file, at),
    });
    ext.contribute(points.exporters, { id: "pdf", label: "PDF", run: openExport });
    ext.contribute(points.commands, {
      id: "pdf.exportCanvas",
      category: "Canvas",
      title: "Export canvas as PDF",
      icon: ArrowDownToLine,
      run: openExport,
    });
    ext.contribute(points.dialogs, {
      component: () => <PdfExportDialog services={services} state={pdf} />,
      open: () => pdf.exportOpen(),
    });
    ext.contribute(points.dialogs, {
      component: () => <PdfImportDialog state={pdf} />,
      open: () => !!pdf.importRequest(),
    });
  },
});
