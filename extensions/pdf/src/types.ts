/** The PDF import dialog's request: the file, its pages and the callbacks. */
export type PdfImportRequest = {
  name: string;
  count: number;
  /** Renders a small preview of a 1-based page as a data URL. */
  thumbnail: (page: number) => Promise<string>;
  /** Throw an Error to show its message and keep the dialog open. */
  confirm: (pages: number[], columns: number, crop: string) => void;
  cancel: () => void;
};

/** A print document for the main process to save as a PDF. */
export type PdfExportRequest = {
  html: string;
  filename: string;
  pageWidth: number;
  pageHeight: number;
  openAfterExport: boolean;
};
export type PdfExportResult =
  | { canceled: true }
  | { canceled: false; filePath: string };

/** The main-process handlers, on `ext:pdf:<method>`. */
export type PdfApi = {
  export: (request: PdfExportRequest) => Promise<PdfExportResult>;
};
