/**
 * PDF layout, tiling, and print HTML builder adapted from the Obsidian
 * Excalidraw plugin's `exportUtils.ts` and `PDFExportSettingsComponent.ts`.
 */

import { z } from "zod";

export const PDF_DPI = 96;

export type PDFPageAlignment =
  | "center"
  | "top-left"
  | "top-center"
  | "top-right"
  | "bottom-left"
  | "bottom-center"
  | "bottom-right"
  | "center-left"
  | "center-right";

export type PDFPageMarginString = "none" | "tiny" | "normal";

export type PageOrientation = "portrait" | "landscape";

export type PDFPaperColorMode = "white" | "scene" | "custom";

export interface PageDimensions {
  width: number;
  height: number;
}

export interface PDFMargin {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface PDFExportScale {
  /** 0 means use `zoom`, >= 1 means fit within at most that many pages. */
  fitToPage: number;
  zoom?: number;
}

export interface PDFExportSettings {
  pageSize: PageSize;
  pageOrientation: PageOrientation;
  fitToPage: number;
  paperColor: PDFPaperColorMode;
  customPaperColor: string;
  alignment: PDFPageAlignment;
  margin: PDFPageMarginString;
  padding: number;
  scale: number;
  transparent: boolean;
  openAfterExport: boolean;
}

/** Standard paper dimensions at 96 DPI (matching Obsidian Excalidraw). */
export const STANDARD_PAGE_SIZES = {
  A0: { width: 3179.52, height: 4494.96 }, // 33.11 × 46.81 in
  A1: { width: 2245.76, height: 3179.52 }, // 23.39 × 33.11 in
  A2: { width: 1587.76, height: 2245.76 }, // 16.54 × 23.39 in
  A3: { width: 1122.56, height: 1587.76 }, // 11.69 × 16.54 in
  A4: { width: 794.56, height: 1122.56 }, // 8.27 × 11.69 in
  A5: { width: 559.37, height: 794.56 }, // 5.83 × 8.27 in
  A6: { width: 397.28, height: 559.37 }, // 4.13 × 5.83 in
  Legal: { width: 816, height: 1344 }, // 8.5 × 14 in
  Letter: { width: 816, height: 1056 }, // 8.5 × 11 in
  Tabloid: { width: 1056, height: 1632 }, // 11 × 17 in
  Ledger: { width: 1056, height: 1632 }, // 11 × 17 in
  "HD Screen": { width: 1920, height: 1080 }, // 16:9
  "MATCH IMAGE": { width: 0, height: 0 }, // Dynamic page matching SVG size
} as const;

export type PageSize = keyof typeof STANDARD_PAGE_SIZES;

/** The saved export settings, as stored in preferences (untrusted, possibly partial). */
export const savedPdfSettingsSchema = z
  .object({
    pageSize: z.custom<PageSize>((value) => typeof value === "string" && Object.hasOwn(STANDARD_PAGE_SIZES, value)),
    pageOrientation: z.enum(["portrait", "landscape"]),
    fitToPage: z.number(),
    paperColor: z.enum(["white", "scene", "custom"]),
    customPaperColor: z.string(),
    alignment: z.enum([
      "center",
      "center-left",
      "center-right",
      "top-left",
      "top-center",
      "top-right",
      "bottom-left",
      "bottom-center",
      "bottom-right",
    ]),
    margin: z.enum(["none", "tiny", "normal"]),
    padding: z.number(),
    scale: z.number(),
    transparent: z.boolean(),
    openAfterExport: z.boolean(),
  })
  .partial();

export const PAGE_SIZE_OPTIONS = Object.keys(STANDARD_PAGE_SIZES) as PageSize[];

export const FIT_TO_PAGE_OPTIONS = [
  { value: 0, label: "Use scale setting" },
  { value: 1, label: "Fit to 1 page" },
  { value: 2, label: "Fit up to 2 pages" },
  { value: 4, label: "Fit up to 4 pages" },
  { value: 6, label: "Fit up to 6 pages" },
  { value: 8, label: "Fit up to 8 pages" },
  { value: 12, label: "Fit up to 12 pages" },
  { value: 16, label: "Fit up to 16 pages" },
] as const;

export const ALIGNMENT_OPTIONS: { value: PDFPageAlignment; label: string }[] = [
  { value: "center", label: "Center" },
  { value: "center-left", label: "Center left" },
  { value: "center-right", label: "Center right" },
  { value: "top-left", label: "Top left" },
  { value: "top-center", label: "Top center" },
  { value: "top-right", label: "Top right" },
  { value: "bottom-left", label: "Bottom left" },
  { value: "bottom-center", label: "Bottom center" },
  { value: "bottom-right", label: "Bottom right" },
];

export const DEFAULT_PDF_EXPORT_SETTINGS: PDFExportSettings = {
  pageSize: "A4",
  pageOrientation: "portrait",
  fitToPage: 1,
  paperColor: "white",
  customPaperColor: "#ffffff",
  alignment: "center",
  margin: "normal",
  padding: 10,
  scale: 1,
  transparent: false,
  openAfterExport: true,
};

export function isOrientationAndTilingVisible(pageSize: PageSize): boolean {
  return pageSize !== "HD Screen" && pageSize !== "MATCH IMAGE";
}

export function isScaleActive(pageSize: PageSize, fitToPage: number): boolean {
  return pageSize === "MATCH IMAGE" || (pageSize !== "HD Screen" && fitToPage === 0);
}

export function resolvePdfLayout(
  svgWidth: number,
  svgHeight: number,
  settings: Pick<
    PDFExportSettings,
    "pageSize" | "pageOrientation" | "fitToPage" | "margin" | "scale"
  >,
): {
  margin: PDFMargin;
  pageDimensions: PageDimensions;
  scale: PDFExportScale;
} {
  const margin = getMarginValue(settings.margin);
  const zoom =
    Number.isFinite(settings.scale) && settings.scale > 0 ? settings.scale : 1;
  const pageDimensions = getPageDimensions(
    settings.pageSize,
    settings.pageOrientation,
    {
      width: svgWidth * zoom + margin.left + margin.right,
      height: svgHeight * zoom + margin.top + margin.bottom,
    },
  );
  const fitToPage =
    settings.pageSize === "MATCH IMAGE" || settings.pageSize === "HD Screen"
      ? 1
      : settings.fitToPage;

  return {
    margin,
    pageDimensions,
    scale: { fitToPage, zoom },
  };
}

export function getMarginValue(margin: PDFPageMarginString): PDFMargin {
  switch (margin) {
    case "none":
      return { left: 0, right: 0, top: 0, bottom: 0 };
    case "tiny":
      return { left: 10, right: 10, top: 10, bottom: 10 };
    case "normal":
    default:
      return { left: 60, right: 60, top: 60, bottom: 60 };
  }
}

export function getPageDimensions(
  pageSize: PageSize,
  orientation: PageOrientation,
  dims?: PageDimensions,
): PageDimensions {
  let dimensions: PageDimensions = STANDARD_PAGE_SIZES[pageSize];

  if (dims && dimensions.width === 0 && dimensions.height === 0) {
    dimensions = { width: dims.width, height: dims.height };
  }

  return orientation === "portrait" ||
    pageSize === "MATCH IMAGE" ||
    pageSize === "HD Screen"
    ? { width: dimensions.width, height: dimensions.height }
    : { width: dimensions.height, height: dimensions.width };
}

export function resolvePaperColor(
  paperColor: PDFPaperColorMode,
  customPaperColor: string,
  theme: "light" | "dark",
  sceneBackgroundColor: string,
): string {
  switch (paperColor) {
    case "white":
      return theme === "light" ? "#ffffff" : "#000000";
    case "scene":
      return sceneBackgroundColor || "#ffffff";
    case "custom":
      return customPaperColor || "#ffffff";
    default:
      return "#ffffff";
  }
}

export interface PdfTile {
  viewBox: string;
  width: number;
  height: number;
  x: number;
  y: number;
}

export function calculatePosition(
  svgWidth: number,
  svgHeight: number,
  pageWidth: number,
  pageHeight: number,
  margin: PDFMargin,
  alignment: PDFPageAlignment,
): { x: number; y: number } {
  const availableWidth = pageWidth - margin.left - margin.right;
  const availableHeight = pageHeight - margin.top - margin.bottom;

  let x = margin.left;
  let y = margin.top;

  if (
    alignment === "center" ||
    alignment === "top-center" ||
    alignment === "bottom-center"
  ) {
    x = margin.left + (availableWidth - svgWidth) / 2;
  } else if (alignment.endsWith("right")) {
    x = margin.left + availableWidth - svgWidth;
  }

  if (
    alignment === "center" ||
    alignment === "center-left" ||
    alignment === "center-right"
  ) {
    y = margin.top + (availableHeight - svgHeight) / 2;
  } else if (alignment.startsWith("bottom")) {
    y = margin.top + availableHeight - svgHeight;
  }

  return { x, y };
}

export function calculateTiles(
  viewBoxOrigin: [number, number],
  svgWidth: number,
  svgHeight: number,
  pageDim: PageDimensions,
  margin: PDFMargin,
  scale: PDFExportScale,
  alignment: PDFPageAlignment,
): { tiles: PdfTile[]; pages: number; zoom: number } {
  if (
    !Number.isFinite(svgWidth) ||
    !Number.isFinite(svgHeight) ||
    svgWidth <= 0 ||
    svgHeight <= 0
  ) {
    return { tiles: [], pages: 0, zoom: 1 };
  }

  const [viewBoxX, viewBoxY] = viewBoxOrigin;
  const availableWidth = Math.max(1, pageDim.width - margin.left - margin.right);
  const availableHeight = Math.max(1, pageDim.height - margin.top - margin.bottom);

  let zoom =
    scale.zoom !== undefined && Number.isFinite(scale.zoom) && scale.zoom > 0
      ? scale.zoom
      : 1;

  if (scale.fitToPage > 0) {
    let low = 0;
    let high = 100;
    let bestZoom = 0;
    const tolerance = 0.000001;

    while (high - low > tolerance) {
      const mid = (low + high) / 2;
      const scaledWidth = svgWidth * mid;
      const scaledHeight = svgHeight * mid;
      const pages =
        Math.ceil(scaledWidth / availableWidth) *
        Math.ceil(scaledHeight / availableHeight);

      if (pages > scale.fitToPage) {
        high = mid;
      } else {
        bestZoom = mid;
        low = mid;
      }
    }
    zoom = Math.max(
      0.000001,
      Math.round((bestZoom || low) * 0.99999 * 1000000) / 1000000,
    );
  }

  const finalWidth = svgWidth * zoom;
  const finalHeight = svgHeight * zoom;

  if (finalWidth <= availableWidth && finalHeight <= availableHeight) {
    const position = calculatePosition(
      finalWidth,
      finalHeight,
      pageDim.width,
      pageDim.height,
      margin,
      alignment,
    );

    return {
      tiles: [
        {
          viewBox: `${viewBoxX} ${viewBoxY} ${svgWidth} ${svgHeight}`,
          width: finalWidth,
          height: finalHeight,
          x: position.x,
          y: position.y,
        },
      ],
      pages: 1,
      zoom,
    };
  }

  const cols = Math.ceil(finalWidth / availableWidth);
  const rows = Math.ceil(finalHeight / availableHeight);

  const totalAvailableWidth = cols * availableWidth;
  const totalAvailableHeight = rows * availableHeight;

  const globalPosition = calculatePosition(
    finalWidth,
    finalHeight,
    totalAvailableWidth,
    totalAvailableHeight,
    { left: 0, right: 0, top: 0, bottom: 0 },
    alignment,
  );

  const tiles: PdfTile[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const tileGlobalX = col * availableWidth;
      const tileGlobalY = row * availableHeight;

      const intersectX = Math.max(tileGlobalX, globalPosition.x);
      const intersectY = Math.max(tileGlobalY, globalPosition.y);
      const intersectRight = Math.min(
        tileGlobalX + availableWidth,
        globalPosition.x + finalWidth,
      );
      const intersectBottom = Math.min(
        tileGlobalY + availableHeight,
        globalPosition.y + finalHeight,
      );

      const scaledTileWidth = Math.max(0, intersectRight - intersectX);
      const scaledTileHeight = Math.max(0, intersectBottom - intersectY);

      if (scaledTileWidth <= 0 || scaledTileHeight <= 0) {
        continue;
      }

      const tileX = (intersectX - globalPosition.x) / zoom;
      const tileY = (intersectY - globalPosition.y) / zoom;
      const tileWidth = scaledTileWidth / zoom;
      const tileHeight = scaledTileHeight / zoom;

      const x = margin.left + (intersectX - tileGlobalX);
      const y = margin.top + (intersectY - tileGlobalY);

      tiles.push({
        viewBox: `${tileX + viewBoxX} ${tileY + viewBoxY} ${tileWidth} ${tileHeight}`,
        width: scaledTileWidth,
        height: scaledTileHeight,
        x,
        y,
      });
    }
  }

  return { tiles, pages: tiles.length, zoom };
}

function escapeCssColor(color: string): string {
  // Allow only safe CSS color characters (hex, rgb/hsl/oklch/named).
  return color.replace(/[^#a-zA-Z0-9(),.%\s/-]/g, "") || "#ffffff";
}

/**
 * Builds a self-contained HTML document ready for Electron's `printToPDF`.
 */
export function buildPdfDocumentHtml(options: {
  svg: SVGSVGElement;
  pageDimensions: PageDimensions;
  margin: PDFMargin;
  scale: PDFExportScale;
  alignment: PDFPageAlignment;
  backgroundColor: string;
}): {
  html: string;
  pageWidth: number;
  pageHeight: number;
  pages: number;
} {
  const rawViewBox = options.svg
    .getAttribute("viewBox")
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  const validViewBox =
    rawViewBox && rawViewBox.length === 4 && rawViewBox.every(Number.isFinite)
      ? rawViewBox
      : null;
  const viewBoxOrigin: [number, number] = validViewBox
    ? [validViewBox[0], validViewBox[1]]
    : [0, 0];
  const parsedWidth = parseFloat(options.svg.getAttribute("width") || "0");
  const parsedHeight = parseFloat(options.svg.getAttribute("height") || "0");
  const svgWidth = parsedWidth > 0 ? parsedWidth : (validViewBox?.[2] ?? 0);
  const svgHeight = parsedHeight > 0 ? parsedHeight : (validViewBox?.[3] ?? 0);

  const { tiles, pages } = calculateTiles(
    viewBoxOrigin,
    svgWidth,
    svgHeight,
    options.pageDimensions,
    options.margin,
    options.scale,
    options.alignment,
  );

  const pageWidth = Math.max(1, options.pageDimensions.width);
  const pageHeight = Math.max(1, options.pageDimensions.height);
  const bg = escapeCssColor(options.backgroundColor);

  // Hoist embedded @font-face rules to <head> once so multi-page exports do
  // not duplicate base64 font payloads on every tiled SVG clone.
  const baseSvg = options.svg.cloneNode(true) as SVGSVGElement;
  let hoistedFontCss = "";
  if (tiles.length > 1) {
    const fontStyles = baseSvg.querySelectorAll("style.style-fonts");
    if (fontStyles.length > 0) {
      hoistedFontCss = Array.from(fontStyles, (el) => el.textContent || "").join(
        "\n",
      );
      fontStyles.forEach((el) => el.remove());
    }
  }

  const pageDivs = tiles.map((tile) => {
    const cloned = baseSvg.cloneNode(true) as SVGSVGElement;
    cloned.setAttribute("viewBox", tile.viewBox);
    cloned.setAttribute("width", String(tile.width));
    cloned.setAttribute("height", String(tile.height));
    cloned.style.position = "absolute";
    cloned.style.left = `${tile.x}px`;
    cloned.style.top = `${tile.y}px`;
    cloned.style.width = `${tile.width}px`;
    cloned.style.height = `${tile.height}px`;
    cloned.style.maxWidth = "none";
    cloned.style.maxHeight = "none";
    cloned.style.display = "block";
    return `<div class="print-page">${cloned.outerHTML}</div>`;
  });

  const widthIn = pageWidth / PDF_DPI;
  const heightIn = pageHeight / PDF_DPI;

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>${hoistedFontCss ? `\n${hoistedFontCss}\n` : ""}
@page {
  size: ${widthIn}in ${heightIn}in;
  margin: 0;
}
html, body {
  margin: 0;
  padding: 0;
  background: ${bg};
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
.print-page {
  position: relative;
  width: ${pageWidth}px;
  height: ${pageHeight}px;
  overflow: hidden;
  background: ${bg};
  page-break-after: always;
  break-after: page;
}
.print-page:last-child {
  page-break-after: auto;
  break-after: auto;
}
</style>
</head>
<body>${pageDivs.join("")}</body>
</html>`;

  return { html, pageWidth, pageHeight, pages };
}
