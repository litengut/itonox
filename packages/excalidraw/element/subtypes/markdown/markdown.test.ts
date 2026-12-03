import {
  getSubtypeMethods,
  isValidSubtype,
  newTextElement,
} from "@excalidraw/element";
import { applyDarkModeFilter, SVG_NS } from "@excalidraw/common";
import { exportToSvg } from "@excalidraw/utils/export";

import { Scene } from "@excalidraw/element/Scene";

import { getDefaultAppState } from "../../../appState";
import type { AppState } from "../../../types";

import { actionToggleMarkdown } from "./index";

describe("Markdown text subtype", () => {
  it("uses the preview theme for Markdown text in SVG exports", async () => {
    const source = "**Preview**";
    const text = newTextElement({
      x: 0,
      y: 0,
      text: source,
      rawText: source,
      strokeColor: "#1e1e1e",
    });
    const markdown = { ...text, subtype: "markdown" };

    for (const dark of [true, false]) {
      const svg = await exportToSvg({
        elements: [markdown],
        appState: { exportBackground: false, exportWithDarkMode: dark },
        skipInliningFonts: true,
      });
      const group = svg.querySelector('text[font-weight="bold"]')?.parentElement;
      expect(group?.getAttribute("fill")).toBe(
        dark ? applyDarkModeFilter(text.strokeColor) : text.strokeColor,
      );
    }
  });

  it("uses the same Markdown source for wrapping, measurement, and SVG export", () => {
    const source = "# Heading\n\n- **Bold** and *italic*";
    const element = newTextElement({
      x: 0,
      y: 0,
      text: source,
      rawText: source,
    });
    const markdown = { ...element, subtype: "markdown", originalText: source };
    expect(isValidSubtype(markdown.subtype, "text")).toBe(true);
    const methods = getSubtypeMethods(markdown.subtype)!;
    expect(methods.wrapText!(markdown, 100)).toBe(source);
    expect(
      methods.measureText!(markdown, { maxWidth: 40 }).height,
    ).toBeGreaterThan(methods.measureText!(markdown).height);
    const svg = document.createElementNS(SVG_NS, "svg");
    methods.renderSvg!(
      svg,
      (node) => svg.appendChild(node),
      markdown,
      new Map(),
    );
    expect(svg.querySelector('text[font-weight="bold"]')?.textContent).toBe(
      "Heading",
    );
    expect(svg.querySelector('text[font-style="italic"]')?.textContent).toBe(
      "italic",
    );
    expect(svg.textContent).toContain("• Bold");
    expect(svg.textContent).not.toContain("**");
  });
  it("renders a single source newline as one line break", () => {
    const source = "First\nSecond";
    const text = newTextElement({ x: 0, y: 0, text: source, rawText: source });
    const markdown = {
      ...text,
      subtype: "markdown",
      customData: { oneNote: {} },
    };
    const methods = getSubtypeMethods(markdown.subtype)!;
    expect(methods.measureText!(markdown).height).toBe(
      2 * text.fontSize * text.lineHeight,
    );
    const svg = document.createElementNS(SVG_NS, "svg");
    methods.renderSvg!(
      svg,
      (node) => svg.appendChild(node),
      markdown,
      new Map(),
    );
    const lines = [...svg.querySelectorAll("text")];
    expect(lines.map((line) => line.textContent)).toEqual(["First", "Second"]);
    expect(lines[0]!.getAttribute("y")).not.toBe(lines[1]!.getAttribute("y"));
  });

  it.each(["First", "## First", "- First"])(
    "preserves blank lines after %s",
    (first) => {
      const source = first + "\nSecond";
      const text = newTextElement({
        x: 0,
        y: 0,
        text: source,
        rawText: source,
      });
      const markdown = {
        ...text,
        subtype: "markdown",
        customData: { oneNote: {} },
      };
      const measure = getSubtypeMethods(markdown.subtype)!.measureText!;
      expect(
        measure({ ...markdown, text: first + "\n\n\nSecond" }).height -
          measure(markdown).height,
      ).toBeCloseTo(2 * text.fontSize * text.lineHeight);
    },
  );

  it("toggles a selected native text element without changing its source", async () => {
    const source = "## hi";
    const text = newTextElement({
      x: 30,
      y: 40,
      text: source,
      rawText: source,
    });
    const scene = new Scene([text], { skipValidation: true });
    const state = {
      ...getDefaultAppState(),
      selectedElementIds: { [text.id]: true },
    } as AppState;
    const app = { scene } as Parameters<typeof actionToggleMarkdown.perform>[3];
    const enabled = await actionToggleMarkdown.perform(
      scene.getElementsIncludingDeleted(),
      state,
      undefined,
      app,
    );
    if (!enabled || !enabled.elements)
      throw new Error("Missing converted elements");
    expect(enabled.elements[0]).toMatchObject({
      subtype: "markdown",
      text: source,
      rawText: source,
      x: 30,
      y: 40,
    });
    scene.replaceAllElements(enabled.elements);
    const disabled = await actionToggleMarkdown.perform(
      scene.getElementsIncludingDeleted(),
      state,
      undefined,
      app,
    );
    if (!disabled || !disabled.elements)
      throw new Error("Missing reverted elements");
    expect(disabled.elements[0]!.subtype).toBeUndefined();
    expect(disabled.elements[0]).toMatchObject({
      text: source,
      rawText: source,
    });
  });
});
