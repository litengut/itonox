import { marked } from "marked";

import {
  applyDarkModeFilter,
  getFontFamilyString,
  SVG_NS,
  THEME,
} from "@excalidraw/common";
import {
  CaptureUpdateAction,
  getContainerElement,
  getElementAbsoluteCoords,
  getLineWidth,
  isTextElement,
  newElementWith,
  refreshTextDimensions,
} from "@excalidraw/element";
import type { SubtypeMethods } from "@excalidraw/element";
import type { ExcalidrawElement, FontString } from "@excalidraw/element/types";

import { makeCustomActionName } from "../../../actions/types";

import type { Action } from "../../../actions/types";

import { prepareSubtype } from "..";

import type { Token, Tokens } from "marked";

type Run = {
  text: string;
  size: number;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  underline?: boolean;
  strike?: boolean;
};
type Line = { runs: (Run & { x: number })[]; width: number; height: number };

function font(run: Run, family: string) {
  return `${run.italic ? "italic " : ""}${run.bold ? "bold " : ""}${
    run.size
  }px ${run.code ? "monospace" : family}`;
}

function inline(tokens: Token[], style: Omit<Run, "text">): Run[] {
  return tokens.flatMap((token) => {
    switch (token.type) {
      case "strong":
      case "em":
      case "del":
      case "link": {
        const { tokens } = token as Tokens.Strong;
        return inline(tokens, {
          ...style,
          bold: style.bold || token.type === "strong",
          italic: style.italic || token.type === "em",
          strike: style.strike || token.type === "del",
          underline: style.underline || token.type === "link",
        });
      }
      case "br":
        return [{ ...style, text: "\n" }];
      case "codespan":
        return [{ ...style, text: token.text, code: true }];
      case "text":
      case "escape":
      case "image":
        return [{ ...style, text: token.text }];
      default:
        return [{ ...style, text: token.raw }];
    }
  });
}

function blankRows(count: number): Run[][] {
  return Array.from({ length: Math.max(0, count) }, () => []);
}

function blocks(tokens: Token[], size: number): Run[][] {
  let breaks = 0;
  let hasContent = false;
  const rows = tokens.flatMap((token) => {
    // Marked can leave a separator in a space token or consume it into a block.
    const trailingBreaks =
      token.raw.match(/(?:\n[^\S\n]*)+$/)?.[0].match(/\n/g)?.length ?? 0;
    if (token.type === "space") {
      breaks += trailingBreaks;
      return [];
    }
    const gap = blankRows(breaks - (hasContent ? 1 : 0));
    breaks = trailingBreaks;
    hasContent = true;
    return gap.concat(blockRows(token, size));
  });
  return rows.concat(blankRows(breaks));
}

function blockRows(token: Token, size: number): Run[][] {
  switch (token.type) {
    case "heading":
      return [
        inline(token.tokens ?? [], {
          size: size * (1.55 - (token.depth - 1) * 0.1),
          bold: true,
        }),
      ];
    case "paragraph":
    case "text":
      return [
        token.tokens
          ? inline(token.tokens, { size })
          : [{ text: token.text, size }],
      ];
    case "list":
      return (token as Tokens.List).items.flatMap((item, index) => {
        const list = token as Tokens.List;
        const marker = item.task
          ? item.checked
            ? "☑ "
            : "☐ "
          : list.ordered
          ? Number(list.start) + index + ". "
          : "• ";
        const rows = blocks(item.tokens, size);
        return rows.map((row, i) =>
          i && !row.length
            ? row
            : [{ text: i ? "    " : marker, size }, ...row],
        );
      });
    case "blockquote":
      return blocks(token.tokens ?? [], size).map((row) =>
        row.length ? [{ text: "│ ", size }, ...row] : row,
      );
    case "code":
      return (token as Tokens.Code).text
        .split("\n")
        .map((text) => [{ text, size, code: true }]);
    default:
      return [[{ text: token.raw.trimEnd(), size }]];
  }
}

function layout(
  source: string,
  size: number,
  family: string,
  lineHeight: number,
  limit = Infinity,
) {
  const lines: Line[] = [];
  const widthOf = (text: string, run: Run) =>
    typeof document === "undefined"
      ? Array.from(text).length * run.size * 0.58
      : getLineWidth(text, font(run, family) as FontString, true);
  for (const block of blocks(
    marked.lexer(source, { gfm: true, breaks: true }),
    size,
  )) {
    let line: Line = { runs: [], width: 0, height: size * lineHeight };
    const nextLine = () => {
      lines.push(line);
      line = { runs: [], width: 0, height: size * lineHeight };
    };
    const append = (text: string, run: Run, width: number) => {
      line.runs.push({ ...run, text, x: line.width });
      line.width += width;
      line.height = Math.max(line.height, run.size * lineHeight);
    };
    for (const run of block) {
      const content = run.text.replace(/\r\n?/g, "\n");
      for (const text of content.match(/\n|[^\S\n]+|\S+/gu) ?? []) {
        if (text === "\n") {
          nextLine();
          continue;
        }
        const width = widthOf(text, run);
        if (line.width && line.width + width > limit) {
          nextLine();
          if (!run.code && !text.trim()) continue;
        }
        if (width <= limit) {
          append(text, run, width);
        } else {
          for (const character of text) {
            const advance = widthOf(character, run);
            if (line.width && line.width + advance > limit) nextLine();
            append(character, run, advance);
          }
        }
      }
    }
    nextLine();
  }
  return {
    lines,
    width: Math.max(
      1,
      lines.reduce((max, line) => Math.max(max, line.width), 0),
    ),
    height:
      lines.reduce((total, line) => total + line.height, 0) ||
      size * lineHeight,
  };
}

const methods: Partial<SubtypeMethods> = {
  wrapText: (element, _width, next) => next?.text ?? element.originalText,
  measureText: (element, next) =>
    layout(
      next?.text ?? element.text,
      next?.fontSize ?? element.fontSize,
      getFontFamilyString(element),
      element.lineHeight,
      next?.maxWidth ??
        (element.autoResize === false ? element.width : undefined),
    ),
  render(element, _elements, context, theme) {
    if (!isTextElement(element)) return;
    const family = getFontFamilyString(element);
    const { lines } = layout(
      element.text,
      element.fontSize,
      family,
      element.lineHeight,
      element.autoResize ? undefined : element.width,
    );
    context.save();
    context.globalAlpha = element.opacity / 100;
    context.fillStyle =
      theme === THEME.DARK
        ? applyDarkModeFilter(element.strokeColor)
        : element.strokeColor;
    context.textBaseline = "alphabetic";
    context.textAlign = "left";
    let y = 0;
    for (const line of lines) {
      const offset = alignment(element.textAlign, element.width - line.width);
      for (const run of line.runs) {
        const baseline = y + line.height * 0.8;
        context.font = font(run, family);
        context.fillText(run.text, offset + run.x, baseline);
        if (run.underline || run.strike)
          context.fillRect(
            offset + run.x,
            baseline + run.size * (run.underline ? 0.09 : -0.29),
            context.measureText(run.text).width,
            Math.max(1, run.size / 16),
          );
      }
      y += line.height;
    }
    context.restore();
  },
  renderSvg(root, addToRoot, element, elements, options) {
    if (!isTextElement(element)) return;
    const family = getFontFamilyString(element);
    const { lines } = layout(
      element.text,
      element.fontSize,
      family,
      element.lineHeight,
      element.autoResize ? undefined : element.width,
    );
    const [x1, y1, x2, y2] = getElementAbsoluteCoords(element, elements);
    const node = root.ownerDocument.createElementNS(SVG_NS, "g");
    node.setAttribute(
      "transform",
      `translate(${options?.offsetX ?? 0} ${options?.offsetY ?? 0}) rotate(${
        (element.angle * 180) / Math.PI
      } ${(x1 + x2) / 2 - element.x} ${(y1 + y2) / 2 - element.y})`,
    );
    node.setAttribute(
      "fill",
      options?.theme === THEME.DARK
        ? applyDarkModeFilter(element.strokeColor)
        : element.strokeColor,
    );
    node.setAttribute("opacity", String(element.opacity / 100));
    let y = 0;
    for (const line of lines) {
      const lineOffset = alignment(
        element.textAlign,
        element.width - line.width,
      );
      for (const run of line.runs) {
        const text = root.ownerDocument.createElementNS(SVG_NS, "text");
        text.setAttribute("xml:space", "preserve");
        text.setAttribute("x", String(lineOffset + run.x));
        text.setAttribute("y", String(y + line.height * 0.8));
        text.setAttribute("font-size", String(run.size));
        text.setAttribute("font-family", run.code ? "monospace" : family);
        if (run.bold) text.setAttribute("font-weight", "bold");
        if (run.italic) text.setAttribute("font-style", "italic");
        if (run.underline || run.strike)
          text.setAttribute(
            "text-decoration",
            run.underline ? "underline" : "line-through",
          );
        text.textContent = run.text;
        node.appendChild(text);
      }
      y += line.height;
    }
    addToRoot(node, element);
  },
};

function alignment(align: string, extraWidth: number) {
  return align === "right"
    ? extraWidth
    : align === "center"
    ? extraWidth / 2
    : 0;
}

const MARKDOWN_SUBTYPE = "markdown";

function eligibleText(element: ExcalidrawElement) {
  return (
    isTextElement(element) &&
    !element.isDeleted &&
    !element.locked &&
    (!element.subtype || element.subtype === MARKDOWN_SUBTYPE)
  );
}

export const actionToggleMarkdown: Action = {
  name: makeCustomActionName("toggleMarkdown"),
  label: (elements, state) =>
    elements.some(
      (element) =>
        state.selectedElementIds[element.id] &&
        eligibleText(element) &&
        element.subtype !== MARKDOWN_SUBTYPE,
    )
      ? "labels.renderAsMarkdown"
      : "labels.renderAsPlainText",
  predicate: (elements, state) =>
    !state.viewModeEnabled &&
    elements.some(
      (element) =>
        state.selectedElementIds[element.id] && eligibleText(element),
    ),
  trackEvent: false,
  perform: (elements, state, _value, app) => {
    const enable = elements.some(
      (element) =>
        state.selectedElementIds[element.id] &&
        eligibleText(element) &&
        element.subtype !== MARKDOWN_SUBTYPE,
    );
    const elementsMap = app.scene.getNonDeletedElementsMap();
    return {
      elements: elements.map((element) => {
        if (
          !eligibleText(element) ||
          !isTextElement(element) ||
          !state.selectedElementIds[element.id]
        )
          return element;
        const subtype = enable ? MARKDOWN_SUBTYPE : undefined;
        if (element.subtype === subtype) return element;
        const source = element.rawText || element.originalText;
        const changed = {
          ...element,
          subtype,
          originalText: source,
          rawText: source,
        };
        const dimensions = refreshTextDimensions(
          changed,
          getContainerElement(changed, elementsMap),
          elementsMap,
          source,
        );
        return newElementWith(
          element,
          { ...dimensions, subtype, originalText: source, rawText: source },
          true,
        );
      }),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
};

prepareSubtype(
  {
    subtype: MARKDOWN_SUBTYPE,
    parents: ["text"],
    actionNames: ["toggleMarkdown"],
    alwaysEnabledNames: ["toggleMarkdown"],
  },
  (addAction) => {
    addAction(actionToggleMarkdown);
    return { actions: [actionToggleMarkdown], methods };
  },
);
