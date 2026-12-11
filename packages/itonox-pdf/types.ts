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
