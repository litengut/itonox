import { describe, expect, it } from "vitest";
import {
  buildPdfDocumentHtml,
  calculatePosition,
  calculateTiles,
  getMarginValue,
  getPageDimensions,
  isOrientationAndTilingVisible,
  isScaleActive,
  resolvePaperColor,
  resolvePdfLayout,
  STANDARD_PAGE_SIZES,
} from "../src/export";

describe("PDF export layout engine", () => {
  it("resolves margins matching Obsidian Excalidraw", () => {
    expect(getMarginValue("none")).toEqual({ left: 0, right: 0, top: 0, bottom: 0 });
    expect(getMarginValue("tiny")).toEqual({ left: 10, right: 10, top: 10, bottom: 10 });
    expect(getMarginValue("normal")).toEqual({ left: 60, right: 60, top: 60, bottom: 60 });
  });

  it("computes page dimensions for portrait, landscape, HD Screen, and MATCH IMAGE", () => {
    expect(getPageDimensions("A4", "portrait")).toEqual(STANDARD_PAGE_SIZES.A4);
    expect(getPageDimensions("A4", "landscape")).toEqual({
      width: STANDARD_PAGE_SIZES.A4.height,
      height: STANDARD_PAGE_SIZES.A4.width,
    });
    // HD Screen ignores orientation
    expect(getPageDimensions("HD Screen", "landscape")).toEqual({
      width: 1920,
      height: 1080,
    });
    // MATCH IMAGE uses dynamic dims and ignores orientation
    expect(
      getPageDimensions("MATCH IMAGE", "landscape", { width: 640, height: 480 }),
    ).toEqual({ width: 640, height: 480 });
  });

  it("hides orientation and tiling for HD Screen and MATCH IMAGE", () => {
    expect(isOrientationAndTilingVisible("A4")).toBe(true);
    expect(isOrientationAndTilingVisible("Letter")).toBe(true);
    expect(isOrientationAndTilingVisible("HD Screen")).toBe(false);
    expect(isOrientationAndTilingVisible("MATCH IMAGE")).toBe(false);
  });

  it("resolves paper color for light/dark themes, scene, and custom", () => {
    expect(resolvePaperColor("white", "#ff0000", "light", "#f5f5f5")).toBe("#ffffff");
    expect(resolvePaperColor("white", "#ff0000", "dark", "#121212")).toBe("#000000");
    expect(resolvePaperColor("scene", "#ff0000", "light", "#f5f5f5")).toBe("#f5f5f5");
    expect(resolvePaperColor("custom", "#ff0000", "dark", "#121212")).toBe("#ff0000");
  });

  it("aligns single-page content across all 9 alignment positions", () => {
    const margin = { left: 50, right: 50, top: 50, bottom: 50 };
    // Page 500x400 -> available 400x300, content 200x100
    expect(calculatePosition(200, 100, 500, 400, margin, "top-left")).toEqual({
      x: 50,
      y: 50,
    });
    expect(calculatePosition(200, 100, 500, 400, margin, "center")).toEqual({
      x: 150,
      y: 150,
    });
    expect(calculatePosition(200, 100, 500, 400, margin, "bottom-right")).toEqual({
      x: 250,
      y: 250,
    });
    expect(calculatePosition(200, 100, 500, 400, margin, "top-center")).toEqual({
      x: 150,
      y: 50,
    });
    expect(calculatePosition(200, 100, 500, 400, margin, "center-right")).toEqual({
      x: 250,
      y: 150,
    });
  });

  it("fits large SVG onto 1 page when fitToPage is 1", () => {
    const pageDim = getPageDimensions("A4", "portrait");
    const margin = getMarginValue("normal");
    const { tiles, pages } = calculateTiles(
      [0, 0],
      2400,
      1600,
      pageDim,
      margin,
      { fitToPage: 1, zoom: 1 },
      "center",
    );
    expect(pages).toBe(1);
    expect(tiles).toHaveLength(1);
    expect(tiles[0].width).toBeLessThanOrEqual(pageDim.width - margin.left - margin.right + 0.01);
    expect(tiles[0].height).toBeLessThanOrEqual(pageDim.height - margin.top - margin.bottom + 0.01);
  });

  it("tiles content across multiple pages when fitToPage is 0 and scale exceeds page", () => {
    const pageDim = { width: 500, height: 500 };
    const margin = { left: 0, right: 0, top: 0, bottom: 0 };
    const { tiles, pages } = calculateTiles(
      [10, 20],
      1000,
      500,
      pageDim,
      margin,
      { fitToPage: 0, zoom: 1 },
      "top-left",
    );
    expect(pages).toBe(2);
    expect(tiles[0].viewBox).toBe("10 20 500 500");
    expect(tiles[1].viewBox).toBe("510 20 500 500");
  });

  it("fits wide drawing within at most N pages when fitToPage > 1", () => {
    const pageDim = getPageDimensions("A4", "landscape");
    const margin = getMarginValue("tiny");
    const { pages } = calculateTiles(
      [0, 0],
      4000,
      1000,
      pageDim,
      margin,
      { fitToPage: 4, zoom: 1 },
      "center",
    );
    expect(pages).toBeGreaterThanOrEqual(1);
    expect(pages).toBeLessThanOrEqual(4);
  });

  it("builds print-ready HTML with @page dimensions and one .print-page per tile", () => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "1000");
    svg.setAttribute("height", "500");
    svg.setAttribute("viewBox", "0 0 1000 500");

    const { html, pageWidth, pageHeight, pages } = buildPdfDocumentHtml({
      svg,
      pageDimensions: { width: 500, height: 500 },
      margin: { left: 0, right: 0, top: 0, bottom: 0 },
      scale: { fitToPage: 0, zoom: 1 },
      alignment: "top-left",
      backgroundColor: "#ffffff",
    });

    expect(pages).toBe(2);
    expect(pageWidth).toBe(500);
    expect(pageHeight).toBe(500);
    expect(html).toContain("@page");
    expect(html.match(/class="print-page"/g)).toHaveLength(2);
  });

  it("centers single-column multi-row and single-row multi-column tiles accurately", () => {
    const pageDim = { width: 500, height: 500 };
    const margin = { left: 0, right: 0, top: 0, bottom: 0 };

    // 1 column x 2 rows: 200x800 centered on 500x500 pages -> x = 150
    const vertical = calculateTiles(
      [0, 0],
      200,
      800,
      pageDim,
      margin,
      { fitToPage: 0, zoom: 1 },
      "center",
    );
    expect(vertical.pages).toBe(2);
    expect(vertical.tiles[0].x).toBe(150);
    expect(vertical.tiles[1].x).toBe(150);
    expect(vertical.tiles[0].y).toBe(100);
    expect(vertical.tiles[1].y).toBe(0);

    // 2 columns x 1 row: 800x200 centered on 500x500 pages -> y = 150
    const horizontal = calculateTiles(
      [0, 0],
      800,
      200,
      pageDim,
      margin,
      { fitToPage: 0, zoom: 1 },
      "center",
    );
    expect(horizontal.pages).toBe(2);
    expect(horizontal.tiles[0].y).toBe(150);
    expect(horizontal.tiles[1].y).toBe(150);
    expect(horizontal.tiles[0].x).toBe(100);
    expect(horizontal.tiles[1].x).toBe(0);
  });

  it("handles zero/invalid dimensions safely", () => {
    const result = calculateTiles(
      [0, 0],
      0,
      100,
      { width: 500, height: 500 },
      { left: 0, right: 0, top: 0, bottom: 0 },
      { fitToPage: 1, zoom: 1 },
      "center",
    );
    expect(result).toEqual({ tiles: [], pages: 0, zoom: 1 });
  });

  it("resolves layout with MATCH IMAGE scaling and active scale state", () => {
    expect(isScaleActive("A4", 0)).toBe(true);
    expect(isScaleActive("A4", 1)).toBe(false);
    expect(isScaleActive("HD Screen", 0)).toBe(false);
    expect(isScaleActive("MATCH IMAGE", 1)).toBe(true);

    const layout = resolvePdfLayout(400, 200, {
      pageSize: "MATCH IMAGE",
      pageOrientation: "portrait",
      fitToPage: 1,
      margin: "tiny",
      scale: 2,
    });
    expect(layout.pageDimensions).toEqual({ width: 820, height: 420 });
    expect(layout.scale).toEqual({ fitToPage: 1, zoom: 2 });
  });

  it("hoists embedded font styles once into <head> on multi-page exports", () => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "1000");
    svg.setAttribute("height", "500");
    svg.setAttribute("viewBox", "0 0 1000 500");
    const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
    const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
    style.setAttribute("class", "style-fonts");
    style.textContent = "@font-face { font-family: 'TestFont'; }";
    defs.appendChild(style);
    svg.appendChild(defs);

    const { html, pages } = buildPdfDocumentHtml({
      svg,
      pageDimensions: { width: 500, height: 500 },
      margin: { left: 0, right: 0, top: 0, bottom: 0 },
      scale: { fitToPage: 0, zoom: 1 },
      alignment: "top-left",
      backgroundColor: "#ffffff",
    });

    expect(pages).toBe(2);
    expect(html.match(/@font-face/g)).toHaveLength(1);
    expect(html).not.toContain('class="style-fonts"');
  });
});
