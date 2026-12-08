import { applyDarkModeFilter } from "@excalidraw/common";
import { newTextElement } from "@excalidraw/element";
import { exportToSvg } from "@excalidraw/utils/export";

describe("exportToSvg subtype rendering", () => {
  it("prepares and renders markdown elements automatically", async () => {
    const source = "# Title\n\n**Bold** and *italic*";
    const text = newTextElement({
      x: 0,
      y: 0,
      text: source,
      rawText: source,
      strokeColor: "#1e1e1e",
    });
    const markdown = { ...text, subtype: "markdown" };

    for (const dark of [false, true]) {
      const svg = await exportToSvg({
        elements: [markdown],
        appState: { exportBackground: false, exportWithDarkMode: dark },
        skipInliningFonts: true,
      });

      const boldTexts = [...svg.querySelectorAll('text[font-weight="bold"]')];
      expect(boldTexts.map((node) => node.textContent)).toEqual([
        "Title",
        "Bold",
      ]);
      expect(
        svg.querySelector('text[font-style="italic"]')?.textContent,
      ).toBe("italic");
      expect(svg.textContent).not.toContain("**");
      expect(svg.textContent).not.toContain("# ");

      const group = boldTexts[0]?.parentElement;
      expect(group?.getAttribute("fill")).toBe(
        dark ? applyDarkModeFilter(text.strokeColor) : text.strokeColor,
      );
    }
  });

  it("prepares, loads, and renders math elements automatically", async () => {
    const source = "Area: $x^2 + y^2$";
    const text = newTextElement({
      x: 0,
      y: 0,
      text: source,
      rawText: source,
      strokeColor: "#1e1e1e",
    });
    const math = {
      ...text,
      subtype: "math",
      customData: {
        math: {
          useTex: true,
          mathMode: "mixed",
        },
      },
    };

    for (const dark of [false, true]) {
      const svg = await exportToSvg({
        elements: [math],
        appState: { exportBackground: false, exportWithDarkMode: dark },
        skipInliningFonts: true,
      });

      // MathJax renders formulas as nested <svg> with glyph <path> definitions
      const mathSvg = svg.querySelector("svg");
      expect(mathSvg).not.toBeNull();
      expect(svg.querySelectorAll("path").length).toBeGreaterThan(0);
      expect(svg.textContent).toContain("Area:");
      expect(svg.textContent).not.toContain("$x^2 + y^2$");

      const mathGroup = svg.querySelector("g[color]");
      expect(mathGroup?.getAttribute("color")).toBe(
        dark ? applyDarkModeFilter(text.strokeColor) : text.strokeColor,
      );
    }
  });
});
