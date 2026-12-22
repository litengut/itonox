/** @jsxImportSource @solidjs/web */
import "@nox/canvas/augment";
import { activeNoteOf, defineExtension, points } from "@nox/core/extensions";
import { isKind } from "@nox/core/notes";
import { ArrowDownToLine } from "lucide";
import { lazy } from "solid-js";
import { AfterFirstOpen } from "@nox/ui/AfterFirstOpen";
import { createPdfState } from "./state";

const PdfExportDialog = lazy(() => import("./ui/PdfExportDialog"), {
  export: "PdfExportDialog",
});
const PdfImportDialog = lazy(() => import("./ui/PdfImportDialog"), {
  export: "PdfImportDialog",
});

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
      component: () => (
        <AfterFirstOpen when={pdf.exportOpen()}>
          <PdfExportDialog services={services} state={pdf} />
        </AfterFirstOpen>
      ),
      open: () => pdf.exportOpen(),
    });
    ext.contribute(points.dialogs, {
      component: () => (
        <AfterFirstOpen when={!!pdf.importRequest()}>
          <PdfImportDialog state={pdf} />
        </AfterFirstOpen>
      ),
      open: () => !!pdf.importRequest(),
    });
  },
});
