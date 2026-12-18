// Some imports
import fallbackMathJaxLangData from "./locales/en.json";
import {
  FONT_FAMILY,
  SVG_NS,
  THEME,
  KEYS,
  getFontString,
  getFontFamilyString,
  isRTL,
  getLineHeight,
  applyDarkModeFilter,
} from "@excalidraw/common";
import {
  getBoundTextElement,
  getBoundTextMaxWidth,
  getContainerElement,
  getLineHeightInPx,
  measureText,
  wrapText,
  hasBoundTextElement,
  isTextElement,
  newElementWith,
  getElementAbsoluteCoords,
  getNonDeletedElements,
  getSelectedElements,
  redrawTextBoundingBox,
  ShapeCache,
  CaptureUpdateAction,
  hasColorCodes,
  stripColorCodes,
} from "@excalidraw/element";
import type {
  ElementsMap,
  ExcalidrawElement,
  ExcalidrawTextElement,
  NonDeleted,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

// Imports for actions
import type { LangLdr } from "../../../i18n";
import { registerCustomLangData, t } from "../../../i18n";
import type { Action } from "../../../actions/types";
import { makeCustomActionName } from "../../../actions/types";
import type { AppClassProperties, AppState } from "../../../types";
import {
  changeProperty,
  getFormValue,
} from "../../../actions/actionProperties";
import { RadioSelection } from "../../../components/RadioSelection";
import {
  layoutWithLines,
  measureNaturalWidth,
  prepareWithSegments,
} from "@chenglou/pretext";

// Subtype imports
import type { SubtypeLoadedCb, SubtypePrepFn } from "../";
import type { SubtypeMethods } from "@excalidraw/element";
import {
  mathSubtypeIcon,
  MathModeTextIcon,
  MathModeMathIcon,
  MathModeMixedIcon,
} from "./icon";
import { getMathSubtypeRecord } from "./types";

const mathSubtype = getMathSubtypeRecord().subtype;

// Use Excalifont (hand-drawn font, ID 5) for text parts in mixed mode
const FONT_FAMILY_MATH = FONT_FAMILY.Excalifont;

// Math mode: "text" = text only, "math" = math only, "mixed" = mixed text+math
type MathMode = "text" | "math" | "mixed";
type MathProps = Record<"useTex", boolean> & {
  mathMode: MathMode;
  respectElements: boolean;
};

const getNextMathMode = (mathMode: MathMode): MathMode => {
  if (mathMode === "mixed") {
    return "math";
  }
  if (mathMode === "math") {
    return "text";
  }
  return "mixed";
};

type ExcalidrawMathElement = ExcalidrawTextElement &
  Readonly<{
    subtype: typeof mathSubtype;
  }>;

const isMathElement = (
  element: ExcalidrawElement | null,
): element is ExcalidrawMathElement => {
  return (
    isTextElement(element) &&
    "subtype" in element &&
    element.subtype === mathSubtype
  );
};

class GetMathProps {
  // Default to AsciiMath (useTex: false)
  private useTex: boolean = false;
  private mathMode: MathMode = "mixed";
  private respectElements: boolean = false;
  getUseTex = (appState?: AppState): boolean => {
    const mathProps =
      appState?.customData && appState.customData[`${mathSubtype}`];
    if (mathProps !== undefined) {
      this.useTex = mathProps.useTex !== undefined ? mathProps.useTex : false;
    }
    return this.useTex;
  };

  getMathMode = (appState?: AppState): MathMode => {
    const mathProps =
      appState?.customData && appState.customData[`${mathSubtype}`];
    if (mathProps !== undefined) {
      // Support legacy mathOnly boolean for backwards compat
      if (mathProps.mathMode !== undefined) {
        this.mathMode = mathProps.mathMode;
      } else if (mathProps.mathOnly !== undefined) {
        this.mathMode = mathProps.mathOnly ? "math" : "mixed";
      }
    }
    return this.mathMode;
  };

  getRespectElements = (appState?: AppState): boolean => {
    const mathProps =
      appState?.customData && appState.customData[`${mathSubtype}`];
    if (mathProps !== undefined && mathProps.respectElements !== undefined) {
      this.respectElements = !!mathProps.respectElements;
    }
    return this.respectElements;
  };

  ensureMathProps = (props: ExcalidrawElement["customData"]): MathProps => {
    let useTex = this.useTex;
    let mathMode = this.mathMode;
    let respectElements = this.respectElements;
    if (props !== undefined) {
      if (props.useTex !== undefined) {
        useTex = props.useTex;
      }
      if (props.mathMode !== undefined) {
        mathMode = props.mathMode;
      } else if (props.mathOnly !== undefined) {
        // Legacy compat
        mathMode = props.mathOnly ? "math" : "mixed";
      }
      if (props.respectElements !== undefined) {
        respectElements = !!props.respectElements;
      }
    }
    return { useTex, mathMode, respectElements };
  };
}
const getMathProps = new GetMathProps();

const deEscapeTex = (text: string, mathProps: MathProps): string => {
  return mathProps.useTex ? text.replaceAll("\\$", "$") : text;
};

const layoutPlainText = (
  text: string,
  font: ReturnType<typeof getFontString>,
  fontSize: number,
  lineHeight: ExcalidrawTextElement["lineHeight"],
  maxWidth: number,
) => {
  try {
    const prepared = prepareWithSegments(text, font, {
      whiteSpace: "pre-wrap",
    });
    return layoutWithLines(
      prepared,
      maxWidth,
      getLineHeightInPx(fontSize, lineHeight),
    )
      .lines.map((line) => line.text)
      .join("\n");
  } catch {
    return wrapText(text, font, maxWidth);
  }
};

const measurePlainText = (
  text: string,
  font: ReturnType<typeof getFontString>,
  fontSize: number,
  lineHeight: ExcalidrawTextElement["lineHeight"],
  maxWidth?: number | null,
) => {
  try {
    const prepared = prepareWithSegments(text, font, {
      whiteSpace: "pre-wrap",
    });
    if (maxWidth) {
      const layout = layoutWithLines(
        prepared,
        maxWidth,
        getLineHeightInPx(fontSize, lineHeight),
      );
      return {
        width: layout.lines.reduce(
          (maxWidth, line) => Math.max(maxWidth, line.width),
          0,
        ),
        height: layout.height,
      };
    }
    return {
      width: measureNaturalWidth(prepared),
      height: getLineHeightInPx(fontSize, lineHeight),
    };
  } catch {
    const laidOutText = maxWidth ? wrapText(text, font, maxWidth) : text;
    return measureText(laidOutText, font, lineHeight);
  }
};

const getPlainTextWidth = (
  text: string,
  font: ReturnType<typeof getFontString>,
  fontSize: number,
  lineHeight: ExcalidrawTextElement["lineHeight"],
) => measurePlainText(text, font, fontSize, lineHeight).width;

const getObstacleAwareWidth = (
  element: ExcalidrawTextElement,
  maxWidth: number,
) => {
  if (!_sceneRef || maxWidth <= 0 || !Number.isFinite(maxWidth)) {
    return maxWidth;
  }

  const elements = _sceneRef.getNonDeletedElements();
  const elementsMap = _sceneRef.getNonDeletedElementsMap() as ElementsMap;
  const left = element.x;
  const right = element.x + maxWidth;
  const top = element.y;
  const bottom =
    element.y +
    Math.max(
      element.height,
      getLineHeightInPx(element.fontSize, element.lineHeight),
    );

  let blockedWidth = 0;

  for (const other of elements) {
    if (other.id === element.id || other.id === element.containerId) {
      continue;
    }
    const [x1, y1, x2, y2] = getElementAbsoluteCoords(other, elementsMap);
    const overlapY = Math.min(bottom, y2) - Math.max(top, y1);
    if (overlapY <= 0) {
      continue;
    }
    const overlapX = Math.min(right, x2) - Math.max(left, x1);
    if (overlapX <= 0) {
      continue;
    }
    blockedWidth = Math.max(blockedWidth, overlapX);
  }

  if (blockedWidth <= 0) {
    return maxWidth;
  }

  return Math.max(48, maxWidth - blockedWidth - 8);
};

const getStartDelimiter = (useTex: boolean, desktop = false): string => {
  return useTex ? (desktop ? "\\(" : "$") : "`";
};

const getEndDelimiter = (useTex: boolean, desktop = false): string => {
  return useTex ? (desktop ? "\\)" : "$") : "`";
};

const mathJax = {} as {
  adaptor: any;
  amHtml: any;
  texHtml: any;
  visitor: any;
  mmlSvg: any;
  mmlSre: any;
  amFixes: any;
};

let mathJaxLoaded = false;
let mathJaxLoadPromise: Promise<void> | null = null;
let mathJaxLoadedCallback: SubtypeLoadedCb | undefined;

// Scene reference for async image-load callbacks.
// After text editing ends, `replaceAllElements` creates a new element object.
// The async `img.onload` closure captures the old element reference, so
// `ShapeCache.delete(oldElement)` is a no-op on the WeakMap (keyed by object
// identity). We store the scene so we can look up the *current* element by ID
// and invalidate the correct cache entry + trigger a re-render.
let _sceneRef: {
  getElement: (id: string) => ExcalidrawElement | null;
  getNonDeletedElements: () => readonly NonDeletedExcalidrawElement[];
  getNonDeletedElementsMap: () => unknown;
  triggerUpdate: () => void;
} | null = null;

/** Called from App.tsx addSubtype to give us a live scene reference. */
export const setMathSceneRef = (scene: {
  getElement: (id: string) => ExcalidrawElement | null;
  getNonDeletedElements: () => readonly NonDeletedExcalidrawElement[];
  getNonDeletedElementsMap: () => unknown;
  triggerUpdate: () => void;
}) => {
  _sceneRef = scene;
};

// Configure use or non-use of speech-rule-engine
const useSRE = false;

let errorSvg: string;
let errorAria: string;

const loadMathJax = (): Promise<void> => {
  if (mathJaxLoaded) {
    return Promise.resolve();
  }
  if (mathJaxLoadPromise) {
    return mathJaxLoadPromise;
  }

  mathJaxLoadPromise = (async () => {
    // MathJax components we use
    const AsciiMath = (await import("mathjax-full/js/input/asciimath"))
      .AsciiMath;
    const TeX = (await import("mathjax-full/js/input/tex")).TeX;
    const SVG = (await import("mathjax-full/js/output/svg")).SVG;
    const liteAdaptor = (await import("mathjax-full/js/adaptors/liteAdaptor"))
      .liteAdaptor;
    const RegisterHTMLHandler = (await import("mathjax-full/js/handlers/html"))
      .RegisterHTMLHandler;

    // Components for MathJax accessibility
    const MathML = (await import("mathjax-full/js/input/mathml")).MathML;
    const SerializedMmlVisitor = (
      await import("mathjax-full/js/core/MmlTree/SerializedMmlVisitor")
    ).SerializedMmlVisitor;
    const Sre = useSRE
      ? (await import("mathjax-full/js/a11y/sre")).Sre
      : undefined;

    // Import some TeX packages
    await import("mathjax-full/js/input/tex/ams/AmsConfiguration");
    await import(
      "mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration"
    );
    // Color package: enables \color{...}{...} and \textcolor inside TeX math
    await import("mathjax-full/js/input/tex/color/ColorConfiguration");

    // Set the following to "true" to import the "mhchem" and "physics" packages.
    const includeMhchemPhysics = false;
    if (includeMhchemPhysics) {
      await import("mathjax-full/js/input/tex/mhchem/MhchemConfiguration");
      await import("mathjax-full/js/input/tex/physics/PhysicsConfiguration");
    }
    const texPackages = includeMhchemPhysics
      ? ["base", "ams", "boldsymbol", "color", "mhchem", "physics"]
      : ["base", "ams", "boldsymbol", "color"];

    // Types needed to lazy-load MathJax
    const LiteElement = (await import("mathjax-full/js/adaptors/lite/Element"))
      .LiteElement;
    const LiteText = (await import("mathjax-full/js/adaptors/lite/Text"))
      .LiteText;
    const LiteDocument = (
      await import("mathjax-full/js/adaptors/lite/Document")
    ).LiteDocument;

    // Configure AsciiMath to use the "display" option.  See
    // https://github.com/mathjax/MathJax/issues/2520#issuecomment-1128831182.
    const legacyMathJax = (
      await import(
        // @ts-ignore — no type declarations for mathjax-full legacy AsciiMath module
        "mathjax-full/js/input/asciimath/mathjax2/legacy/MathJax"
      )
    ).MathJax;
    // The patched AsciiMath loader populates InputJax.AsciiMath.AM via an
    // async IIFE, so wait briefly for it to finish before reading Augment.
    const getAmAugment = () =>
      legacyMathJax?.InputJax?.AsciiMath?.AM?.Augment ??
      (globalThis as any).MathJax?.InputJax?.AsciiMath?.AM?.Augment;
    let amAugment = getAmAugment();
    if (!amAugment) {
      const deadline = Date.now() + 5000;
      while (!amAugment && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 10));
        amAugment = getAmAugment();
      }
    }
    mathJax.amFixes = amAugment;

    // Load the document creator last
    const mathjax = (await import("mathjax-full/js/mathjax")).mathjax;

    type E = typeof LiteElement;
    type T = typeof LiteText;
    type D = typeof LiteDocument;

    // Set up shared components
    mathJax.adaptor = liteAdaptor();
    mathJax.visitor = new SerializedMmlVisitor();
    RegisterHTMLHandler(mathJax.adaptor);

    // Set up input components
    const asciimath = new AsciiMath<E | T, T, D>({});
    const tex = new TeX<E | T, T, D>({ packages: texPackages });

    // Set up output components
    const mml = new MathML<E | T, T, D>();
    const svg = new SVG<E | T, T, D>({ fontCache: "local" });

    // AsciiMath input
    mathJax.amHtml = mathjax.document("", { InputJax: asciimath });

    // LaTeX input
    mathJax.texHtml = mathjax.document("", { InputJax: tex });

    // Capture the MathML for accessibility purposes
    mathJax.mmlSvg = mathjax.document("", {
      InputJax: mml,
      OutputJax: svg,
    });

    const mathJaxReady = function () {
      mathJax.mmlSre = Sre;

      // Error indicator
      const errorMML = mathJax.visitor.visitTree(
        mathJax.texHtml.convert("ERR", { display: false }),
      );
      errorSvg = mathJax.adaptor.outerHTML(mathJax.mmlSvg.convert(errorMML));
      errorAria = useSRE ? mathJax.mmlSre.toSpeech(errorMML) : "ERR";

      // Clear any caches from before loading MathJax
      clearCaches();

      // Finalize loading MathJax
      mathJaxLoaded = true;

      if (mathJaxLoadedCallback !== undefined) {
        mathJaxLoadedCallback(isMathElement);
      }
    };

    if (useSRE) {
      // Set up a custom loader to use our local mathmaps
      const custom = (locale: string) => {
        return new Promise<string>((resolve, reject) => {
          try {
            const mathmap = JSON.stringify(
              import(
                /* @vite-ignore */ `mathjax-full/es5/sre/mathmaps/${locale}.json`
              ),
            );
            resolve(mathmap);
          } catch (e) {
            reject("");
          }
        });
      };
      global.SREfeature = { custom };

      // Configure MathJax for accessibility
      await Sre?.setupEngine({ speech: "shallow", custom: true });
      mathJaxReady();
    } else {
      mathJaxReady();
    }
  })().catch((error) => {
    mathJaxLoadPromise = null;
    throw error;
  });

  return mathJaxLoadPromise;
};

// Round `x` to `n` decimal places
const roundDec = (x: number, n: number) => {
  const powOfTen = Math.pow(10, n);
  return Math.round(x * powOfTen) / powOfTen;
};

/**
 * splitMath: Parse text into alternating [text, math, text, math, ...] segments.
 *
 * In AsciiMath mode (useTex === false), BOTH backtick (`) AND dollar ($)
 * are treated as AsciiMath delimiters simultaneously. This allows users
 * to use whichever delimiter feels natural.
 *
 * In TeX mode, $ is the web delimiter and \( \) is the desktop delimiter.
 */
const splitMath = (text: string, mathProps: MathProps) => {
  if (!mathProps.useTex) {
    // AsciiMath mode: accept both ` and $ as delimiters
    return splitMathAscii(text);
  }

  // TeX mode: original delimiter logic
  const desktopStartDelimiter = getStartDelimiter(true, true);
  const desktopEndDelimiter = getEndDelimiter(true, true);
  const webStartDelimiter = getStartDelimiter(true);
  const webEndDelimiter = getEndDelimiter(true);

  const desktopStyle = text.indexOf(desktopStartDelimiter) >= 0;
  const startDelimiter = desktopStyle
    ? desktopStartDelimiter
    : webStartDelimiter;
  const endDelimiter = desktopStyle ? desktopEndDelimiter : webEndDelimiter;

  let curIndex = 0;
  let oldIndex = 0;
  const array = [];

  const mathFirst = text.indexOf(startDelimiter, 0) === 0;
  let inText = !mathFirst;
  if (!inText) {
    array.push("");
  }
  while (oldIndex >= 0 && curIndex >= 0) {
    oldIndex =
      curIndex +
      (inText
        ? curIndex > 0
          ? endDelimiter.length
          : 0
        : startDelimiter.length);
    const delim = inText ? startDelimiter : endDelimiter;
    curIndex = text.indexOf(delim, oldIndex);
    // Avoid splitting at escaped "$" characters
    if (!desktopStyle) {
      while (curIndex > 0 && text.charAt(curIndex - 1) === "\\") {
        curIndex = text.indexOf(delim, curIndex + 1);
      }
    }
    if (curIndex >= oldIndex || (curIndex < 0 && oldIndex > 0)) {
      inText = !inText;
      array.push(
        text.substring(oldIndex, curIndex >= 0 ? curIndex : text.length),
      );
    }
  }
  if (array.length === 0 && !mathFirst) {
    array[0] = text;
  }

  return array;
};

/**
 * AsciiMath splitting: treats both ` and $ as equivalent math delimiters.
 * Returns alternating [text, math, text, math, ...] array.
 *
 * The first unescaped ` or $ found opens a math region; the same character
 * closes it. This means you can mix: "hello `x^2` and $y^2$" works.
 */
const splitMathAscii = (text: string) => {
  const array: string[] = [];
  let pos = 0;
  let inMath = false;
  let mathDelim = "";
  let segStart = 0;

  // Check if text starts with a delimiter
  if (text.length > 0 && (text[0] === "`" || text[0] === "$")) {
    array.push(""); // empty text segment before math
    inMath = true;
    mathDelim = text[0];
    segStart = 1;
    pos = 1;
  }

  while (pos < text.length) {
    const ch = text[pos];
    if (!inMath) {
      // Looking for opening delimiter (` or $)
      if ((ch === "`" || ch === "$") && (pos === 0 || text[pos - 1] !== "\\")) {
        // Push text segment
        array.push(text.substring(segStart, pos));
        inMath = true;
        mathDelim = ch;
        segStart = pos + 1;
      }
    } else {
      // Looking for closing delimiter (same as opening)
      if (ch === mathDelim && text[pos - 1] !== "\\") {
        // Push math segment
        array.push(text.substring(segStart, pos));
        inMath = false;
        mathDelim = "";
        segStart = pos + 1;
      }
    }
    pos++;
  }

  // Push remaining text
  if (segStart <= text.length) {
    const remaining = text.substring(segStart);
    if (remaining !== "" || array.length > 0) {
      array.push(remaining);
    }
  }

  if (array.length === 0) {
    array.push(text);
  }

  return array;
};

const joinMath = (
  text: string[],
  mathProps: MathProps,
  isMathJaxLoaded: boolean,
) => {
  const startDelimiter = getStartDelimiter(mathProps.useTex, true);
  const endDelimiter = getEndDelimiter(mathProps.useTex, true);
  let inText = true;
  let joined = "";
  for (let index = 0; index < text.length; index++) {
    const space = index > 0 ? " " : "";
    joined +=
      mathProps.mathMode === "math" && isMathJaxLoaded
        ? `${space}${text[index]}`
        : inText
        ? text[index]
        : startDelimiter + text[index] + endDelimiter;
    inText = !inText;
  }
  return joined;
};

const getMathNewline = (mathProps: MathProps) => {
  return mathProps.useTex && mathProps.mathMode === "math" ? "\\newline" : "\n";
};

// This lets math input run across multiple newlines.
// Basically, replace with a space each newline between the delimiters.
// Do so unless it's AsciiMath in math-only mode.
const consumeMathNewlines = (
  text: string,
  mathProps: MathProps,
  isMathJaxLoaded: boolean,
) => {
  if (!isMathJaxLoaded) {
    return text;
  }
  const tempText = splitMath(text.replace(/\r\n?/g, "\n"), mathProps);
  if (mathProps.useTex || mathProps.mathMode !== "math") {
    for (let i = 0; i < tempText.length; i++) {
      if (i % 2 === 1 || mathProps.mathMode === "math") {
        tempText[i] = tempText[i].replace(/\n/g, " ");
      }
    }
  }
  return joinMath(tempText, mathProps, isMathJaxLoaded);
};

// Cache the SVGs from MathJax
const mathJaxSvgCacheAM = {} as {
  [key: string]: { svg: string; aria: string };
};
const mathJaxSvgCacheTex = {} as {
  [key: string]: { svg: string; aria: string };
};
// Cache the results of getMetrics()
const metricsCache = {} as {
  [key: string]: {
    markupMetrics: Array<{
      x: number;
      y: number;
      width: number;
      height: number;
    }>[];
    lineMetrics: Array<{ width: number; height: number; baseline: number }>;
    imageMetrics: { width: number; height: number };
  };
};
// Cache the SVGs for renderSvgMathElement()
const svgCache = {} as { [key: string]: string };
// Cache the rendered MathJax images for renderMathElement()
const imageCache = {} as { [key: string]: HTMLImageElement };
// Cache the MathJax-wrapped text strings for wrapMathElement()
const wrappedMathCache: { [key: string]: string } = {};

const clearCaches = () => {
  for (const key in mathJaxSvgCacheAM) {
    delete mathJaxSvgCacheAM[key];
  }
  for (const key in mathJaxSvgCacheTex) {
    delete mathJaxSvgCacheTex[key];
  }
  for (const key in metricsCache) {
    delete metricsCache[key];
  }
  for (const key in svgCache) {
    delete svgCache[key];
  }
  for (const key in imageCache) {
    delete imageCache[key];
  }
  for (const key in wrappedMathCache) {
    delete wrappedMathCache[key];
  }
};

const textAsMjxContainer = (
  text: string,
  isMathJaxLoaded: boolean,
): Element | null => {
  // Put the content in a div to check whether it is SVG or Text
  const container = document.createElement("div");
  container.innerHTML = text;
  // The mjx-container has child nodes, while Text nodes do not.
  // Check for the "viewBox" attribute to determine if it's SVG.
  const childIsSvg =
    isMathJaxLoaded &&
    container.childNodes &&
    container.childNodes.length > 0 &&
    container.childNodes[0].hasChildNodes() &&
    container.childNodes[0].childNodes[0].nodeName === "svg";
  // Conditionally return the mjx-container
  return childIsSvg ? (container.children[0] as Element) : null;
};

const math2Svg = (
  text: string,
  mathProps: MathProps,
  isMathJaxLoaded: boolean,
): { svg: string; aria: string } => {
  const useTex = mathProps.useTex;
  const useDisplayStyle = mathProps.mathMode !== "text";
  const key = `${mathProps.mathMode}${useDisplayStyle}${text}`;
  if (
    isMathJaxLoaded &&
    (useTex ? mathJaxSvgCacheTex[key] : mathJaxSvgCacheAM[key])
  ) {
    return useTex ? mathJaxSvgCacheTex[key] : mathJaxSvgCacheAM[key];
  }
  loadMathJax();
  try {
    const userOptions = { display: mathProps.mathMode === "math" };
    // For some reason this needs to be set before each call to the AsciiMath
    // input jax to render display/inline correctly.
    if (isMathJaxLoaded && !useTex) {
      mathJax.amFixes?.({ displaystyle: useDisplayStyle });
    }
    const mathText =
      useTex && useDisplayStyle && mathProps.mathMode !== "math"
        ? `\\displaystyle ${text}`
        : text;
    // Intermediate MathML
    const mmlString = isMathJaxLoaded
      ? mathJax.visitor.visitTree(
          useTex
            ? mathJax.texHtml.convert(mathText, userOptions)
            : mathJax.amHtml.convert(mathText, userOptions),
        )
      : text;
    let mmlError = false;
    if (isMathJaxLoaded) {
      const errDiv = document.createElement("div");
      errDiv.innerHTML = mmlString;
      mmlError =
        errDiv.children[0].children.length > 0 &&
        errDiv.children[0].children[0].nodeName === "merror";
    }
    // For rendering
    const htmlString = isMathJaxLoaded
      ? mmlError
        ? errorSvg
        : mathJax.adaptor.outerHTML(mathJax.mmlSvg.convert(mmlString))
      : text;
    // For accessibility
    const ariaString = isMathJaxLoaded
      ? mmlError
        ? errorAria
        : useSRE
        ? mathJax.mmlSre.toSpeech(mmlString)
        : text
      : mmlString;
    if (isMathJaxLoaded) {
      if (useTex) {
        mathJaxSvgCacheTex[key] = { svg: htmlString, aria: ariaString };
      } else {
        mathJaxSvgCacheAM[key] = { svg: htmlString, aria: ariaString };
      }
    }
    return { svg: htmlString, aria: ariaString };
  } catch {
    if (isMathJaxLoaded) {
      return { svg: errorSvg, aria: errorAria };
    }
    return { svg: text, aria: text };
  }
};

// Color code map (duplicated from colorCodes.ts to avoid cross-package issues)
const MATH_COLOR_MAP: Record<string, string> = {
  r: "#e03131",
  b: "#1971c2",
  g: "#2f9e44",
  y: "#f08c00",
  o: "#e8590c",
  p: "#9c36b5",
  v: "#6741d9",
  i: "#c2255c",
  c: "#0c8599",
  t: "#099268",
  w: "#ffffff",
  k: "#1e1e1e",
  a: "#343a40",
};

/**
 * Convert §-color codes inside a math expression to MathJax color commands.
 *
 * For TeX:      §r → {\color{#e03131}  …  }  (brace-group, closed at next § or end)
 * For AsciiMath: §r → color(#e03131)(  …  )  (binary op, closed at next § or end)
 * §§ resets (closes any open color group, no new one opened).
 *
 * `enteringColor` is the color active from BEFORE the math delimiter — if
 * non-null the entire expression is pre-wrapped in that color (so the outer
 * SVG already gets the right tint via the per-segment mechanism).  Color codes
 * inside the expression override it for subsequent content.
 *
 * Returns the transformed math string and the color state at the END of the
 * expression (which becomes the entering color for the next text/math segment).
 */
const convertColorCodesToMathColor = (
  rawMath: string,
  useTex: boolean,
  enteringColor: string | null,
): { mathExpr: string; exitColor: string | null } => {
  // Quick-out: no § codes at all
  if (rawMath.indexOf("§") < 0) {
    return { mathExpr: rawMath, exitColor: enteringColor };
  }

  // Parse the raw math string, collecting pieces of plain math content
  // and the color transitions.
  const pieces: { text: string; color: string | null }[] = [];
  let currentColor: string | null = enteringColor;
  let pos = 0;
  let buf = "";

  while (pos < rawMath.length) {
    if (rawMath[pos] === "§" && pos + 1 < rawMath.length) {
      const code = rawMath[pos + 1];
      if (code === "§") {
        // Reset: flush current buffer, switch to null
        if (buf) {
          pieces.push({ text: buf, color: currentColor });
          buf = "";
        }
        currentColor = null;
        pos += 2;
        // skip one optional trailing space
        if (pos < rawMath.length && rawMath[pos] === " ") {
          pos++;
        }
        continue;
      } else if ("rbgyopvictawk".includes(code)) {
        // Color change: flush buffer, switch color
        if (buf) {
          pieces.push({ text: buf, color: currentColor });
          buf = "";
        }
        currentColor = MATH_COLOR_MAP[code] ?? null;
        pos += 2;
        // skip one optional trailing space
        if (pos < rawMath.length && rawMath[pos] === " ") {
          pos++;
        }
        continue;
      }
    }
    buf += rawMath[pos];
    pos++;
  }
  if (buf) {
    pieces.push({ text: buf, color: currentColor });
  }
  const exitColor = currentColor;

  // If no color changes happened (only one piece with same color), return stripped text
  if (pieces.length === 0) {
    return { mathExpr: "", exitColor };
  }
  if (pieces.length === 1 && pieces[0].color === enteringColor) {
    // No internal color changes — just return the code-stripped text
    return { mathExpr: pieces[0].text, exitColor };
  }

  // Build the math expression with embedded color commands
  let result = "";
  if (useTex) {
    // TeX mode: use {\color{hex} content} groups
    for (const piece of pieces) {
      if (piece.text === "") {
        continue;
      }
      if (piece.color !== null) {
        result += `{\\color{${piece.color}} ${piece.text}}`;
      } else {
        // null = default color: just emit the text without color wrapping.
        // MathJax will use the inherited color (element strokeColor).
        result += piece.text;
      }
    }
  } else {
    // AsciiMath mode: use color(hex)(content) syntax
    for (const piece of pieces) {
      if (piece.text === "") {
        continue;
      }
      if (piece.color !== null) {
        result += `color(${piece.color})(${piece.text})`;
      } else {
        result += piece.text;
      }
    }
  }

  return { mathExpr: result, exitColor };
};

/**
 * Walk a raw line tracking §-color codes and return the color state after it.
 * Does NOT strip codes — only tracks state transitions.
 */
const trackColorState = (
  rawText: string,
  initialColor: string | null,
): string | null => {
  let color = initialColor;
  let pos = 0;
  while (pos < rawText.length) {
    if (rawText[pos] === "§" && pos + 1 < rawText.length) {
      const code = rawText[pos + 1];
      if (code === "§") {
        color = null;
        pos += 2;
        if (pos < rawText.length && rawText[pos] === " ") {
          pos++;
        }
        continue;
      } else if ("rbgyopvictawk".includes(code)) {
        color = MATH_COLOR_MAP[code] ?? null;
        pos += 2;
        if (pos < rawText.length && rawText[pos] === " ") {
          pos++;
        }
        continue;
      }
    }
    pos++;
  }
  return color;
};

const markupText = (
  text: string,
  mathProps: MathProps,
  isMathJaxLoaded: boolean,
) => {
  const isMathOnly = mathProps.mathMode === "math";
  const lines = consumeMathNewlines(text, mathProps, isMathJaxLoaded).split(
    isMathJaxLoaded ? getMathNewline(mathProps) : "\n",
  );
  const markup = [] as Array<string>[];
  const aria = [] as Array<string>[];
  // Per-segment color: null means "use element's default strokeColor"
  const colors = [] as Array<string | null>[];
  // Color state carries across lines
  let colorState: string | null = null;
  for (let index = 0; index < lines.length; index++) {
    markup.push([]);
    aria.push([]);
    colors.push([]);
    if (!isMathJaxLoaded) {
      // Run lines[index] through math2Svg so loadMathJax() gets called
      const strippedLine = stripColorCodes(lines[index]);
      const math = math2Svg(strippedLine, mathProps, isMathJaxLoaded);
      markup[index].push(math.svg);
      aria[index].push(math.aria);
      // Track color across the whole line (codes stripped but state updated)
      if (hasColorCodes(lines[index])) {
        colorState = trackColorState(lines[index], colorState);
      }
      colors[index].push(colorState);
      continue;
    }

    // NEW APPROACH: split the RAW line (with § codes) by math delimiters.
    // § is not a delimiter, so splitMath handles it fine.
    // Then handle color codes differently for text vs math segments.
    const rawLine = lines[index];

    // Split the raw line. For math-only mode, treat the whole line as math.
    const rawLineArray =
      isMathOnly || !isMathJaxLoaded
        ? [rawLine]
        : splitMath(rawLine, mathProps);

    for (let i = 0; i < rawLineArray.length; i++) {
      const rawSeg = rawLineArray[i];
      const isMathSeg = i % 2 === 1 || isMathOnly;

      if (isMathSeg) {
        // MATH SEGMENT: convert § codes to MathJax color commands
        const { mathExpr, exitColor } = convertColorCodesToMathColor(
          rawSeg,
          mathProps.useTex,
          colorState,
        );
        const math = math2Svg(mathExpr, mathProps, isMathJaxLoaded);
        markup[index].push(math.svg);
        aria[index].push(math.aria);
        // Per-segment color = the color active at the START of this math segment.
        // This colors the entire SVG; internal color changes are handled by
        // MathJax's own \color / color() commands inside the expression.
        colors[index].push(colorState);
        colorState = exitColor;
      } else {
        // TEXT SEGMENT: strip § codes, track color state
        const strippedText = stripColorCodes(rawSeg);
        const text = deEscapeTex(strippedText, mathProps);
        markup[index].push(text);
        aria[index].push(text);
        // Color for this text segment = color at the START of the segment
        colors[index].push(colorState);
        // Update colorState by walking through the raw segment's codes
        colorState = trackColorState(rawSeg, colorState);
      }
    }
    if (rawLineArray.length === 0) {
      markup[index].push("");
      aria[index].push("");
      colors[index].push(colorState);
    }
  }
  return { markup, aria, colors };
};

const getCacheKey = (
  text: string,
  fontSize: number,
  strokeColor: String,
  textAlign: string,
  opacity: Number,
  mathProps: MathProps,
) => {
  const key = `${text}, ${fontSize}, ${strokeColor}, ${textAlign}, ${opacity}, ${mathProps.useTex}, ${mathProps.mathMode}`;
  return key;
};

const measureMarkup = (
  markup: Array<string | Element>,
  fontSize: number,
  lineHeight: ExcalidrawTextElement["lineHeight"],
  mathProps: MathProps,
  isMathJaxLoaded: boolean,
  maxWidth?: number | null,
) => {
  const font = getFontString({ fontSize, fontFamily: FONT_FAMILY_MATH });
  const container = document.createElement("div");
  container.style.position = "absolute";
  container.style.whiteSpace = "pre";
  container.style.font = font;
  container.style.minHeight = "1em";

  if (maxWidth) {
    container.style.maxWidth = `${String(maxWidth)}px`;
    container.style.overflow = "hidden";
    container.style.wordBreak = "break-word";
    container.style.lineHeight = `${String(lineHeight)}`;
    container.style.whiteSpace = "pre-wrap";
  }
  document.body.appendChild(container);

  const isMathOnly = mathProps.mathMode === "math";

  // Sanitize possible HTML entered
  for (let i = 0; i < markup.length; i++) {
    // This should be an mjx-container
    if ((markup[i] as Element).hasChildNodes) {
      // Append as HTML
      container.appendChild(markup[i] as Element);
    } else {
      // Append as text
      container.append(deEscapeTex(markup[i] as string, mathProps));
    }
  }

  // Now creating 1px sized item that will be aligned to baseline
  // to calculate baseline shift
  const span = document.createElement("span");
  span.style.display = "inline-block";
  span.style.overflow = "hidden";
  span.style.width = "1px";
  span.style.height = "1px";
  container.appendChild(span);
  // Baseline is important for positioning text on canvas
  const baseline = span.offsetTop + span.offsetHeight;

  const containerRect = container.getBoundingClientRect();
  // Compute for each SVG or Text child node of line (the last
  // child is the span element for the baseline).
  const childMetrics = [];
  let nextX = 0;
  for (let i = 0; i < container.childNodes.length - 1; i++) {
    // The mjx-container has child nodes, while Text nodes do not
    const childIsSvg =
      isMathJaxLoaded &&
      ((container.childNodes[i].hasChildNodes() &&
        container.childNodes[i].childNodes[0].nodeName === "svg") ||
        isMathOnly);
    // The mjx-container element or the Text node
    const child = container.childNodes[i] as HTMLElement | Text;
    if (isMathJaxLoaded && (isMathOnly || childIsSvg)) {
      // The svg element
      const grandchild = (child as HTMLElement).firstChild as HTMLElement;
      const grandchildRect = grandchild.getBoundingClientRect();
      childMetrics.push({
        x: grandchildRect.x - containerRect.x,
        y: grandchildRect.y - containerRect.y,
        width: grandchildRect.width,
        height: grandchildRect.height,
      });
      // Set the x value for the next Text node
      nextX = grandchildRect.x + grandchildRect.width - containerRect.x;
    } else {
      // The Text node
      const grandchild = child as Text;
      const text = grandchild.textContent ?? "";
      if (text !== "") {
        const textMetrics = measurePlainText(
          text,
          font,
          fontSize,
          lineHeight,
          maxWidth,
        );
        childMetrics.push({
          x: nextX,
          y: baseline,
          width: textMetrics.width,
          height: textMetrics.height,
        });
      }
    }
  }
  if (childMetrics.length === 0) {
    // Avoid crashes in getMetrics()
    childMetrics.push({ x: 0, y: 0, width: 0, height: 0 });
  }
  document.body.removeChild(container);
  let width = 0;
  let height = measureText(" ", font, lineHeight).height;
  childMetrics.forEach((metrics) => (width += metrics.width));
  childMetrics.forEach(
    (metrics) => (height = Math.max(height, metrics.height)),
  );
  return { width, height, baseline, childMetrics };
};

const getMetrics = (
  markup: string[][],
  fontSize: number,
  lineHeight: ExcalidrawTextElement["lineHeight"],
  mathProps: MathProps,
  isMathJaxLoaded: boolean,
  maxWidth?: number | null,
) => {
  let key = `${fontSize} ${mathProps.useTex} ${mathProps.mathMode} ${isMathJaxLoaded} ${maxWidth}`;
  for (let index = 0; index < markup.length; index++) {
    for (let i = 0; i < markup[index].length; i++) {
      key += markup[index][i];
    }
    if (index < markup.length - 1) {
      key += "\n";
    }
  }
  const cKey = key;
  if (isMathJaxLoaded && metricsCache[cKey]) {
    return metricsCache[cKey];
  }
  const markupMetrics = [] as Array<{
    x: number;
    y: number;
    width: number;
    height: number;
  }>[];
  const lineMetrics = [] as Array<{
    width: number;
    height: number;
    baseline: number;
  }>;
  let imageWidth = 0;
  let imageHeight = 0;
  for (let index = 0; index < markup.length; index++) {
    // We pass an array of mjx-containers and strings
    const lineMarkup = [] as Array<string | Element>;
    for (let i = 0; i < markup[index].length; i++) {
      const mjx = textAsMjxContainer(markup[index][i], isMathJaxLoaded);
      lineMarkup.push(mjx !== null ? mjx : markup[index][i]);
    }

    // Use the browser's measurements by temporarily attaching
    // the rendered line to the document.body.
    const { width, height, baseline, childMetrics } = measureMarkup(
      lineMarkup,
      fontSize,
      lineHeight,
      mathProps,
      isMathJaxLoaded,
      maxWidth,
    );

    markupMetrics.push(childMetrics);
    lineMetrics.push({ width, height, baseline });
    imageWidth = Math.max(imageWidth, width);
    imageHeight += height;
  }
  const imageMetrics = {
    width: imageWidth,
    height: imageHeight,
  };
  const metrics = { markupMetrics, lineMetrics, imageMetrics };
  if (isMathJaxLoaded) {
    metricsCache[cKey] = metrics;
  }
  return metrics;
};

const renderMath = (
  text: string,
  fontSize: number,
  lineHeight: ExcalidrawTextElement["lineHeight"],
  textAlign: string,
  mathProps: MathProps,
  isMathJaxLoaded: boolean,
  doSetupChild: (
    childIsSvg: boolean,
    svg: SVGSVGElement | null,
    text: string,
    rtl: boolean,
    childRtl: boolean,
    lineHeight: number,
    segmentColor: string | null,
  ) => void,
  doRenderChild: (x: number, y: number, width: number, height: number) => void,
  parentWidth?: number,
): string => {
  const isMathOnly = mathProps.mathMode === "math";
  const mathLines = consumeMathNewlines(text, mathProps, isMathJaxLoaded).split(
    isMathJaxLoaded ? getMathNewline(mathProps) : "\n",
  );
  const { markup, aria, colors } = markupText(text, mathProps, isMathJaxLoaded);
  const metrics = getMetrics(
    markup,
    fontSize,
    lineHeight,
    mathProps,
    isMathJaxLoaded,
    parentWidth,
  );
  const width = parentWidth ?? metrics.imageMetrics.width;

  let y = -1;
  for (let index = 0; index < markup.length; index++) {
    const lineMetrics = metrics.lineMetrics[index];
    const lineMarkupMetrics = metrics.markupMetrics[index];
    const rtl = isRTL(mathLines[index]);
    const x =
      textAlign === "right"
        ? width - lineMetrics.width + 1
        : textAlign === "left"
        ? 0
        : (width - lineMetrics.width + 1) / 2;
    // Drop any empty strings from this line to match childMetrics
    const content = markup[index].filter((value) => value !== "");
    // Build parallel filtered color array matching content
    const contentColors: (string | null)[] = [];
    for (let ci = 0; ci < markup[index].length; ci++) {
      if (markup[index][ci] !== "") {
        contentColors.push(colors[index]?.[ci] ?? null);
      }
    }
    for (let i = 0; i < content.length; i += 1) {
      const mjx = textAsMjxContainer(
        content[isMathOnly ? 0 : i],
        isMathJaxLoaded,
      );
      // If we got an mjx-container, then assume it contains an SVG child
      const childIsSvg = mjx !== null;
      const svg = childIsSvg ? (mjx.children[0] as SVGSVGElement) : null;
      const childRtl = childIsSvg ? false : isRTL(content[isMathOnly ? 0 : i]);
      // Set up the child for rendering
      const height = lineMetrics.height;
      const segColor = contentColors[i] ?? null;
      doSetupChild(
        childIsSvg,
        svg,
        content[i],
        rtl,
        childRtl,
        height,
        segColor,
      );
      // Don't offset when we have an empty string.
      const nullContent = content.length > 0 && content[i] === "";
      const childX = nullContent ? 0 : lineMarkupMetrics[i].x;
      const childY = nullContent ? 0 : lineMarkupMetrics[i].y;
      const childWidth = nullContent ? 0 : lineMarkupMetrics[i].width;
      const childHeight = nullContent ? 0 : lineMarkupMetrics[i].height;
      // Now render the child
      doRenderChild(x + childX, y + childY, childWidth, childHeight);
    }
    y += lineMetrics.height;
  }
  let ariaText = "";
  for (let i = 0; i < aria.length; i++) {
    if (i > 0) {
      ariaText = `${ariaText} `;
    }
    for (let j = 0; j < aria[i].length; j++) {
      ariaText = `${ariaText}${aria[i][j]}`;
    }
  }
  return ariaText;
};

const getImageMetrics = (
  text: string,
  fontSize: number,
  lineHeight: ExcalidrawTextElement["lineHeight"],
  mathProps: MathProps,
  isMathJaxLoaded: boolean,
  maxWidth?: number | null,
) => {
  const markup = markupText(text, mathProps, isMathJaxLoaded).markup;
  return getMetrics(
    markup,
    fontSize,
    lineHeight,
    mathProps,
    isMathJaxLoaded,
    maxWidth,
  ).imageMetrics;
};

const getSelectedMathElements = (
  elements: readonly ExcalidrawElement[],
  appState: Readonly<AppState>,
  app: AppClassProperties,
): NonDeleted<ExcalidrawMathElement>[] => {
  const selectedElements = getSelectedElements(
    getNonDeletedElements(elements),
    appState,
  );
  if (appState.editingTextElement) {
    selectedElements.push(appState.editingTextElement);
  }
  const eligibleElements = selectedElements.filter(
    (element, _index, _eligibleElements) =>
      isMathElement(element) ||
      (hasBoundTextElement(element) &&
        isMathElement(
          getBoundTextElement(
            element,
            app.scene.getElementsMapIncludingDeleted(),
          ),
        )),
  ) as NonDeleted<ExcalidrawMathElement>[];
  return eligibleElements;
};

// Be sure customData is defined with proper values for ExcalidrawMathElements
const ensureMathElement = (element: Partial<ExcalidrawElement>) => {
  if (!isMathElement(element as Required<ExcalidrawElement>)) {
    return;
  }
  const mathProps = getMathProps.ensureMathProps(element.customData);
  (element as any).customData = {
    ...element.customData,
    useTex: mathProps.useTex,
    mathMode: mathProps.mathMode,
    respectElements: mathProps.respectElements,
  } as ExcalidrawElement["customData"];
};

const cleanMathElementUpdate = function (updates) {
  // If the update is removing the math subtype (reverting to plain text),
  // skip all math-specific cleaning — don't force fontFamily/lineHeight
  // and don't re-inject customData math props.
  if ("subtype" in updates && (updates as any).subtype === undefined) {
    const oldUpdates: Record<string, any> = {};
    for (const key in updates) {
      if (key !== "fontFamily" && key !== "lineHeight") {
        oldUpdates[key] = (updates as any)[key];
      }
    }
    return oldUpdates;
  }

  const oldUpdates = {};
  for (const key in updates) {
    if (key !== "fontFamily" && key !== "lineHeight") {
      (oldUpdates as any)[key] = (updates as any)[key];
    }
    if (key === "customData") {
      const mathProps = getMathProps.ensureMathProps((updates as any)[key]);
      (updates as any)[key] = {
        ...(updates as any)[key],
        useTex: mathProps.useTex,
        mathMode: mathProps.mathMode,
        respectElements: mathProps.respectElements,
      };
    } else {
      (updates as any)[key] = (updates as any)[key];
    }
  }
  (updates as any).fontFamily = FONT_FAMILY_MATH;
  (updates as any).lineHeight = getLineHeight(FONT_FAMILY_MATH);
  return oldUpdates;
} as SubtypeMethods["clean"];

const getMathEditorStyle = function (element) {
  if (isMathElement(element)) {
    return { background: undefined };
  }
  return {};
} as SubtypeMethods["getEditorStyle"];

const measureMathElement = function (element, next) {
  ensureMathElement(element);
  const isMathJaxLoaded = mathJaxLoaded;
  if (!isMathJaxLoaded && isMathElement(element as ExcalidrawElement)) {
    const { width, height } = element as ExcalidrawMathElement;
    return { width, height };
  }
  const fontSize = next?.fontSize ?? element.fontSize;
  const lineHeight = element.lineHeight;
  const text = next?.text ?? element.text;
  const customData = next?.customData ?? element.customData;
  const mathProps = getMathProps.ensureMathProps(customData);
  const textElement = element as ExcalidrawTextElement;
  const maxWidth = mathProps.respectElements
    ? getObstacleAwareWidth(textElement, textElement.width)
    : undefined;
  const metrics = getImageMetrics(
    text,
    fontSize,
    lineHeight,
    mathProps,
    isMathJaxLoaded,
    maxWidth,
  );
  return metrics;
} as SubtypeMethods["measureText"];

const renderMathElement = function (element, elementsMap, context, theme) {
  ensureMathElement(element);
  const isMathJaxLoaded = mathJaxLoaded;
  const _element = element as NonDeleted<ExcalidrawMathElement>;
  const text = _element.text;
  const fontSize = _element.fontSize;
  const lineHeight = _element.lineHeight;
  const strokeColor = _element.strokeColor;
  // Apply dark mode filter at render time, matching standard Excalidraw behavior.
  // The stored strokeColor is always the "light mode" color (e.g. #1e1e1e);
  // applyDarkModeFilter inverts it for visibility on dark backgrounds.
  const effectiveColor =
    theme === THEME.DARK ? applyDarkModeFilter(strokeColor) : strokeColor;
  const textAlign = _element.textAlign;
  const opacity = _element.opacity / 100;
  const mathProps = getMathProps.ensureMathProps(_element.customData);
  const isDark = theme === THEME.DARK;

  // Show a loading placeholder while MathJax is still loading.
  // This avoids rendering raw math source text (e.g. "$x^2$") which
  // looks broken to the user.
  if (!isMathJaxLoaded) {
    context.save();
    context.globalAlpha = opacity * 0.45;
    context.font = `italic ${Math.max(12, fontSize * 0.7)}px sans-serif`;
    context.fillStyle = effectiveColor;
    context.textAlign = (textAlign as CanvasTextAlign) || "left";
    const label = "Loading math\u2026";
    const xOff =
      textAlign === "center"
        ? _element.width / 2
        : textAlign === "right"
        ? _element.width
        : 0;
    context.fillText(label, xOff, fontSize * 0.8);
    context.restore();
    return;
  }

  let _childIsSvg: boolean;
  let _text: string;
  let _svg: SVGSVGElement;
  // Per-segment color for the current child being rendered
  let _segColor: string;

  const doSetupChild: (
    childIsSvg: boolean,
    svg: SVGSVGElement | null,
    text: string,
    rtl: boolean,
    childRtl: boolean,
    lineHeight: number,
    segmentColor: string | null,
  ) => void = function (
    childIsSvg,
    svg,
    text,
    rtl,
    childRtl,
    _lh,
    segmentColor,
  ) {
    _childIsSvg = childIsSvg;
    _text = text;
    // Resolve segment color: apply dark mode filter to the §-code color,
    // or fall back to the element's effectiveColor
    _segColor =
      segmentColor !== null
        ? isDark
          ? applyDarkModeFilter(segmentColor)
          : segmentColor
        : effectiveColor;

    if (_childIsSvg) {
      _svg = svg!;
    } else {
      context.save();
      context.canvas.setAttribute("dir", childRtl ? "rtl" : "ltr");
      context.font = getFontString({ fontSize, fontFamily: FONT_FAMILY_MATH });
      context.fillStyle = _segColor;
      context.textAlign = _element.textAlign as CanvasTextAlign;
    }
  };

  const doRenderChild: (
    x: number,
    y: number,
    width: number,
    height: number,
  ) => void = function (x, y, width, height) {
    if (_childIsSvg) {
      const key = getCacheKey(_text, fontSize, _segColor, "left", 1, mathProps);

      const _x = Math.round(x);
      const _y = Math.round(y);
      const imgKey = `${key}, ${width}, ${height}`;
      if (
        isMathJaxLoaded &&
        imageCache[imgKey] &&
        imageCache[imgKey] !== undefined
      ) {
        const img = imageCache[imgKey];
        const [width, height] = [img.naturalWidth, img.naturalHeight];
        context.drawImage(img, _x, _y, width, height);
      } else {
        const img = new Image();
        _svg.setAttribute("width", `${width}`);
        _svg.setAttribute("height", `${height}`);
        // When SVG is loaded as an Image via Blob URL, CSS currentColor
        // inheritance does not work. We must inline the default color on the
        // root <svg> element.  MathJax fontCache:"local" generates <defs>/<use>
        // with no explicit fill, relying on SVG attribute inheritance.
        //
        // MathJax's \color{} / AsciiMath color()() sets explicit fill/stroke
        // on <g data-mml-node="mstyle"> wrappers.  We must NOT override those.
        //
        // Strategy:
        //   1. Set fill/color on the root <svg> as the default color
        //   2. For descendants WITHOUT an explicit fill already set by MathJax,
        //      ensure they inherit the default (they do, via SVG inheritance)
        //   3. For descendants WITH an explicit fill (from \color{}), leave them
        //   4. Replace `currentColor` with _segColor in serialized output
        //   5. Inject a <style> that sets the default but does NOT use !important

        // 1. Set default color on the root <svg>
        _svg.setAttribute("color", _segColor);
        _svg.setAttribute("fill", _segColor);
        _svg.style.color = _segColor;
        _svg.style.fill = _segColor;

        // 2. Check if MathJax set any explicit fills (internal \color{} usage).
        //    MathJax's handleColor() sets fill/stroke on <g data-mml-node="mstyle">
        //    wrappers. The root structural <g fill="currentColor"> does NOT have
        //    data-mml-node, so we use g[data-mml-node][fill] to avoid false positives.
        const hasMathJaxColors =
          _svg.querySelector("g[data-mml-node][fill]") !== null;

        // Helper: check if element is inside a <defs> block.
        // MathJax fontCache:"local" stores glyph paths in <defs>.
        // These definitions must NOT get explicit fills because that
        // would override the inherited fill at <use> reference sites
        // (e.g. inside a colored <g data-mml-node="mstyle" fill="red">).
        const defsEl = _svg.querySelector("defs");
        const isInsideDefs = (el: Element): boolean => {
          return defsEl !== null && defsEl.contains(el);
        };

        if (!hasMathJaxColors) {
          // No internal MathJax colors — safe to force everything to _segColor
          // (same as the old behavior, handles fontCache <use> elements).
          // Skip elements inside <defs> so glyph definitions stay neutral.
          const allDescendants = _svg.querySelectorAll(
            "path, rect, use, g, line, circle, polygon, polyline, ellipse",
          );
          for (let di = 0; di < allDescendants.length; di++) {
            if (!isInsideDefs(allDescendants[di])) {
              allDescendants[di].setAttribute("fill", _segColor);
            }
          }
        } else {
          // Has internal MathJax colors — preserve them.
          // MathJax's handleColor() sets fill/stroke on <g> wrappers.
          // Descendants of colored <g> elements inherit that fill and
          // must NOT be overwritten with _segColor.  Only elements
          // outside any colored <g> scope need the default _segColor.
          const coloredGroups = _svg.querySelectorAll("g[data-mml-node][fill]");

          // Build a helper to check ancestry
          const isInsideColoredGroup = (el: Element): boolean => {
            for (let cg = 0; cg < coloredGroups.length; cg++) {
              if (coloredGroups[cg].contains(el) && coloredGroups[cg] !== el) {
                return true;
              }
            }
            return false;
          };

          const allDescendants = _svg.querySelectorAll(
            "path, rect, use, g, line, circle, polygon, polyline, ellipse",
          );
          for (let di = 0; di < allDescendants.length; di++) {
            const el = allDescendants[di];

            // Never modify glyph definitions inside <defs>: they must
            // remain fill-less so <use> elements inherit the correct
            // color from their parent context (e.g. a colored <g>).
            if (isInsideDefs(el)) {
              continue;
            }

            const existingFill = el.getAttribute("fill");
            const insideColored = isInsideColoredGroup(el);

            if (existingFill === "currentColor") {
              // `currentColor` is the SVG default-inheritance token, NOT a
              // MathJax-set color.  In Blob-URL images CSS currentColor
              // doesn't resolve, so we must replace it:
              //  • inside a colored group → remove the attribute so the
              //    element inherits the explicit fill from the colored <g>
              //  • outside → set to _segColor (the element's default)
              if (insideColored) {
                el.removeAttribute("fill");
              } else {
                el.setAttribute("fill", _segColor);
              }
              // Same treatment for stroke
              if (el.getAttribute("stroke") === "currentColor") {
                if (insideColored) {
                  el.removeAttribute("stroke");
                } else {
                  el.setAttribute("stroke", _segColor);
                }
              }
            } else if (existingFill !== null) {
              // Element has an explicit fill from MathJax's handleColor —
              // apply dark-mode filter if needed.
              if (isDark) {
                el.setAttribute("fill", applyDarkModeFilter(existingFill));
                if (el.hasAttribute("stroke")) {
                  el.setAttribute(
                    "stroke",
                    applyDarkModeFilter(el.getAttribute("stroke")!),
                  );
                }
              }
            } else if (!insideColored) {
              // No explicit fill AND not inside a colored group —
              // set the default segment color so it doesn't rely on
              // CSS currentColor (which doesn't work in Blob-URL images).
              el.setAttribute("fill", _segColor);
            }
            // Elements without fill that ARE inside a colored group
            // are left alone — they inherit from the colored <g>.
          }
        }

        // 3. Replace all currentColor refs in the serialized SVG string
        let svgString = _svg.outerHTML.replace(/currentColor/g, _segColor);

        // 4. Inject a <style> block — use !important only if no internal colors
        if (!hasMathJaxColors) {
          svgString = svgString.replace(
            /(<svg[^>]*>)/,
            `$1<style>*{fill:${_segColor}!important;color:${_segColor}!important}</style>`,
          );
        } else {
          // Set default fill/color without !important so MathJax's explicit
          // inline attributes (which have higher specificity) still win.
          svgString = svgString.replace(
            /(<svg[^>]*>)/,
            `$1<style>svg{fill:${_segColor};color:${_segColor}}</style>`,
          );
        }
        const svg = new Blob([svgString], {
          type: "image/svg+xml;charset=utf-8",
        });
        const transformMatrix = context.getTransform();
        const reader = new FileReader();
        reader.addEventListener(
          "load",
          () => {
            img.onload = function () {
              const [width, height] = [img.naturalWidth, img.naturalHeight];
              context.save();
              context.setTransform(transformMatrix);
              context.globalAlpha = opacity;
              context.drawImage(img, _x, _y, width, height);
              context.restore();
              if (isMathJaxLoaded) {
                imageCache[imgKey] = img;
              }
              // Invalidate caches and trigger re-render.
              // After text editing ends, `replaceAllElements` creates a new
              // element object. The `element` in this closure is the OLD
              // reference — ShapeCache (a WeakMap) would no-op on it.
              // Use the scene ref to look up the current element by ID.
              if (_sceneRef) {
                const liveEl = _sceneRef.getElement(element.id);
                if (liveEl) {
                  ShapeCache.delete(liveEl);
                }
                _sceneRef.triggerUpdate();
              } else {
                // Fallback: try with the closure reference (works when
                // the element object hasn't been replaced).
                ShapeCache.delete(element);
              }
            };
            img.src = reader.result as string;
          },
          false,
        );
        reader.readAsDataURL(svg);
      }
    } else {
      const childOffset =
        textAlign === "center"
          ? (width - 1) / 2
          : textAlign === "right"
          ? width - 1
          : 0;
      context.fillText(_text, x + childOffset, y);
      context.restore();
    }
  };
  const container = getContainerElement(_element, elementsMap);
  const parentWidth = container
    ? getBoundTextMaxWidth(container, _element)
    : undefined;
  const effectiveParentWidth =
    mathProps.respectElements && !container
      ? getObstacleAwareWidth(_element, _element.width)
      : parentWidth;

  const offsetX =
    (_element.width - (container ? parentWidth! : _element.width)) *
    (textAlign === "right" ? 1 : textAlign === "center" ? 1 / 2 : 0);

  context.save();
  context.translate(offsetX, 0);
  element.customData!.ariaLabel = renderMath(
    text,
    fontSize,
    lineHeight,
    textAlign,
    mathProps,
    isMathJaxLoaded,
    doSetupChild,
    doRenderChild,
    effectiveParentWidth,
  );
  context.restore();
} as SubtypeMethods["render"];

const renderSvgMathElement = function (
  svgRoot,
  addToRoot,
  element,
  elementsMap,
  opt,
) {
  ensureMathElement(element);
  const isMathJaxLoaded = mathJaxLoaded;

  const _element = element as NonDeleted<ExcalidrawMathElement>;
  const mathProps = getMathProps.ensureMathProps(_element.customData);
  const text = _element.text;
  const fontSize = _element.fontSize;
  const lineHeight = _element.lineHeight;
  const strokeColor = _element.strokeColor;
  const isDark = opt?.theme === THEME.DARK;
  const themedColor = isDark ? applyDarkModeFilter : (color: string) => color;
  const textAlign = _element.textAlign;
  const opacity = _element.opacity / 100;
  const [x1, y1, x2, y2] = getElementAbsoluteCoords(element, elementsMap);
  const cx = (x2 - x1) / 2 - (element.x - x1);
  const cy = (y2 - y1) / 2 - (element.y - y1);
  const degree = (180 * element.angle) / Math.PI;

  const node = svgRoot.ownerDocument!.createElementNS(SVG_NS, "g");
  node.setAttribute(
    "transform",
    `translate(${opt?.offsetX || 0} ${
      opt?.offsetY || 0
    }) rotate(${degree} ${cx} ${cy})`,
  );

  const container = getContainerElement(_element, elementsMap);
  const parentWidth = container
    ? getBoundTextMaxWidth(container, _element)
    : undefined;
  const effectiveParentWidth =
    mathProps.respectElements && !container
      ? getObstacleAwareWidth(_element, _element.width)
      : parentWidth;
  const key = `${getCacheKey(
    text,
    fontSize,
    strokeColor,
    textAlign,
    opacity,
    mathProps,
  )} ${effectiveParentWidth ?? ""} ${isDark}`;

  if (isMathJaxLoaded && svgCache[key]) {
    const cachedDiv = svgRoot.ownerDocument!.createElement("div");
    cachedDiv.innerHTML = svgCache[key];
    node.appendChild(cachedDiv.firstElementChild!);
    addToRoot(node, element);
    return;
  }

  const tempSvg = svgRoot.ownerDocument!.createElementNS(SVG_NS, "svg");
  const groupNode = tempSvg.ownerDocument.createElementNS(SVG_NS, "g");

  const font = getFontFamilyString({ fontFamily: FONT_FAMILY_MATH });
  groupNode.setAttribute("font-family", `${font}`);
  groupNode.setAttribute("font-size", `${fontSize}px`);
  groupNode.setAttribute("color", themedColor(strokeColor));
  if (opacity !== 1) {
    groupNode.setAttribute("stroke-opacity", `${opacity}`);
    groupNode.setAttribute("fill-opacity", `${opacity}`);
  }
  tempSvg.appendChild(groupNode);

  const offsetX =
    (_element.width - (container ? parentWidth! : _element.width)) *
    (textAlign === "right" ? 1 : textAlign === "center" ? 1 / 2 : 0);

  const { width, height } = getImageMetrics(
    text,
    fontSize,
    lineHeight,
    mathProps,
    isMathJaxLoaded,
    effectiveParentWidth,
  );

  let childNode = {} as SVGSVGElement | SVGTextElement;
  // Per-segment color resolved for the current child
  let _segFill: string;
  const doSetupChild: (
    childIsSvg: boolean,
    svg: SVGSVGElement | null,
    text: string,
    rtl: boolean,
    childRtl: boolean,
    lineHeight: number,
    segmentColor: string | null,
  ) => void = function (
    childIsSvg,
    svg,
    text,
    rtl,
    childRtl,
    lineHeight,
    segmentColor,
  ) {
    _segFill = themedColor(segmentColor ?? strokeColor);

    if (childIsSvg && text !== "") {
      childNode = svg!;

      // Scale the viewBox to have a centered height of 1.2 * lineHeight
      const viewBoxParts = (childNode.getAttribute("viewBox") || "")
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      const rect = childNode.viewBox?.baseVal ?? {
        x: viewBoxParts[0] || 0,
        y: viewBoxParts[1] || 0,
        width: viewBoxParts[2] || 0,
        height: viewBoxParts[3] || 1,
      };
      const scale = (1.2 * lineHeight) / rect.height;
      const goffset = roundDec(0.12 * lineHeight, 3);
      const gx = roundDec(rect.x * scale, 3) + goffset;
      const gy = roundDec(rect.y * scale, 3) + goffset;
      const gwidth = roundDec(rect.width * scale, 3);
      const gheight = roundDec(rect.height * scale, 3);
      childNode.setAttribute(
        "viewBox",
        `${-goffset} ${-goffset} ${gwidth} ${gheight}`,
      );

      // Inline the segment color into the MathJax SVG so it renders
      // correctly when embedded (CSS currentColor doesn't work in SVG-as-image).
      // Preserve MathJax's explicit fills from \color{} / color()() commands.
      childNode.setAttribute("color", _segFill);
      childNode.setAttribute("fill", _segFill);
      const hasMathJaxColors =
        childNode.querySelector("g[data-mml-node][fill]") !== null;

      // Helper: check if element is inside a <defs> block.
      // MathJax fontCache:"local" stores glyph paths in <defs>.
      // These definitions must NOT get explicit fills because that
      // would override the inherited fill at <use> reference sites.
      const defsEl = childNode.querySelector("defs");
      const isInsideDefs = (el: Element): boolean => {
        return defsEl !== null && defsEl.contains(el);
      };

      if (!hasMathJaxColors) {
        // No internal MathJax colors — safe to force everything to _segFill.
        // Skip elements inside <defs> so glyph definitions stay neutral.
        const allDescendants = childNode.querySelectorAll(
          "path, rect, use, g, line, circle, polygon, polyline, ellipse",
        );
        for (let di = 0; di < allDescendants.length; di++) {
          if (!isInsideDefs(allDescendants[di])) {
            allDescendants[di].setAttribute("fill", _segFill);
          }
        }
      } else {
        // Has internal MathJax colors — preserve them.
        // MathJax's handleColor() sets fill/stroke on <g> wrappers.
        // Descendants of colored <g> elements inherit that fill and
        // must NOT be overwritten with _segFill.  Only elements
        // outside any colored <g> scope need the default _segFill.
        const coloredGroups = childNode.querySelectorAll(
          "g[data-mml-node][fill]",
        );

        const isInsideColoredGroup = (el: Element): boolean => {
          for (let cg = 0; cg < coloredGroups.length; cg++) {
            if (coloredGroups[cg].contains(el) && coloredGroups[cg] !== el) {
              return true;
            }
          }
          return false;
        };

        const allDescendants = childNode.querySelectorAll(
          "path, rect, use, g, line, circle, polygon, polyline, ellipse",
        );
        for (let di = 0; di < allDescendants.length; di++) {
          const el = allDescendants[di];

          // Never modify glyph definitions inside <defs>.
          if (isInsideDefs(el)) {
            continue;
          }

          const existingFill = el.getAttribute("fill");
          const insideColored = isInsideColoredGroup(el);

          if (existingFill === "currentColor") {
            // `currentColor` is the SVG default-inheritance token, NOT a
            // MathJax-set color.  Remove it for elements inside a colored
            // group so they inherit from the colored <g> parent; replace
            // with _segFill for elements outside colored groups.
            if (insideColored) {
              el.removeAttribute("fill");
            } else {
              el.setAttribute("fill", _segFill);
            }
            if (el.getAttribute("stroke") === "currentColor") {
              if (insideColored) {
                el.removeAttribute("stroke");
              } else {
                el.setAttribute("stroke", _segFill);
              }
            }
          } else if (existingFill !== null) {
            if (isDark && existingFill !== "none") {
              el.setAttribute("fill", themedColor(existingFill));
              const stroke = el.getAttribute("stroke");
              if (stroke && stroke !== "none" && stroke !== "currentColor") {
                el.setAttribute("stroke", themedColor(stroke));
              }
            }
          } else if (!insideColored) {
            // No explicit fill AND not inside a colored group —
            // set the default segment color
            el.setAttribute("fill", _segFill);
          }
          // Elements without fill that ARE inside a colored group
          // are left alone — they inherit from the colored <g>.
        }
      }

      // Set the transform on the svg's group node(s)
      for (let i = 0; i < childNode.childNodes.length; i++) {
        if (childNode.childNodes[i].nodeName === "g") {
          const group = childNode.childNodes[i] as SVGGElement;
          const transform = group.getAttribute("transform");
          group.setAttribute(
            "transform",
            `translate(${-gx} ${-gy}) scale(${scale}) ${transform}`,
          );
        }
      }
    } else {
      const textNode = tempSvg.ownerDocument.createElementNS(
        "http://www.w3.org/2000/svg",
        "text",
      );
      textNode.setAttribute("style", "white-space: pre;");
      textNode.setAttribute("fill", `${_segFill}`);
      textNode.setAttribute("direction", `${childRtl ? "rtl" : "ltr"}`);
      textNode.setAttribute("text-anchor", `${childRtl ? "end" : "start"}`);
      textNode.textContent = text;
      childNode = textNode;
    }
  };
  const doRenderChild: (x: number, y: number) => void = function (x, y) {
    childNode.setAttribute("x", `${x + offsetX}`);
    childNode.setAttribute("y", `${y}`);
    groupNode.appendChild(childNode);
  };
  element.customData!.ariaLabel = renderMath(
    text,
    fontSize,
    lineHeight,
    textAlign,
    mathProps,
    isMathJaxLoaded,
    doSetupChild,
    doRenderChild,
    effectiveParentWidth,
  );

  tempSvg.setAttribute("version", "1.1");
  tempSvg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  tempSvg.setAttribute("width", `${width}`);
  tempSvg.setAttribute("height", `${height}`);
  if (isMathJaxLoaded) {
    svgCache[key] = tempSvg.outerHTML;
  }
  node.appendChild(tempSvg);
  addToRoot(node, element);
} as SubtypeMethods["renderSvg"];

const wrapMathElement = function (element, containerWidth, next) {
  ensureMathElement(element);
  const isMathJaxLoaded = mathJaxLoaded;
  const fontSize =
    next?.fontSize !== undefined ? next.fontSize : element.fontSize;
  const lineHeight = element.lineHeight;
  const text = next?.text !== undefined ? next.text : element.originalText;
  const customData = next?.customData ?? element.customData;
  const mathProps = getMathProps.ensureMathProps(customData);
  const isMathOnly = mathProps.mathMode === "math";
  const workingText = text;
  const effectiveWidth = mathProps.respectElements
    ? getObstacleAwareWidth(element as ExcalidrawTextElement, containerWidth)
    : containerWidth;

  const font = getFontString({ fontSize, fontFamily: FONT_FAMILY_MATH });

  // Use regular text-wrapping for math-only mode
  if (isMathOnly) {
    return layoutPlainText(
      workingText,
      font,
      fontSize,
      lineHeight,
      effectiveWidth,
    );
  }

  const maxWidth = effectiveWidth;

  const markup = markupText(workingText, mathProps, isMathJaxLoaded).markup;
  const metrics = getMetrics(
    markup,
    fontSize,
    lineHeight,
    mathProps,
    isMathJaxLoaded,
  );

  const lines = consumeMathNewlines(
    workingText,
    mathProps,
    isMathJaxLoaded,
  ).split(
    isMathJaxLoaded ? getMathNewline(mathProps) : "\n",
  );
  const wrappedLines: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    const mathLineKey = `${effectiveWidth} ${fontSize} ${mathProps.useTex} ${mathProps.mathMode} ${mathProps.respectElements} ${lines[index]}`;
    if (isMathJaxLoaded && wrappedMathCache[mathLineKey] !== undefined) {
      wrappedLines.push(...wrappedMathCache[mathLineKey].split("\n"));
      continue;
    }
    const currLineNum = wrappedLines.length;
    const lineArray = splitMath(lines[index], mathProps).filter(
      (value) => value !== "",
    );
    const markupArray = markup[index].filter((value) => value !== "");
    let curWidth = 0;
    wrappedLines.push("");
    // The following two boolean variables are to handle edge cases
    let nlByText = false;
    let nlByMath = false;
    for (let i = 0; i < lineArray.length; i++) {
      const isSvg =
        textAsMjxContainer(markupArray[i], isMathJaxLoaded) !== null;
      if (isSvg) {
        const lineItem =
          getStartDelimiter(mathProps.useTex) +
          lineArray[i] +
          getEndDelimiter(mathProps.useTex);
        const itemWidth = metrics.markupMetrics[index][i].width;
        if (itemWidth > maxWidth) {
          // If the math svg is greater than maxWidth, make its source
          // text be a new line and start on the next line.  Don't try
          // to split the math rendering into multiple lines.
          if (nlByText) {
            wrappedLines.pop();
            nlByText = false;
          }
          wrappedLines.push(lineItem);
          wrappedLines.push("");
          curWidth = 0;
          nlByMath = true;
        } else if (curWidth <= maxWidth && curWidth + itemWidth > maxWidth) {
          // If the math svg would push us past maxWidth, start a
          // new line and continue on that new line.  Store the math
          // svg's width in curWidth.
          wrappedLines.push(lineItem);
          curWidth = itemWidth;
          nlByMath = false;
        } else {
          // If the math svg would not push us past maxWidth, then
          // just append its source text to the current line.  Add
          // the math svg's width to curWidth.
          wrappedLines[wrappedLines.length - 1] += lineItem;
          curWidth += itemWidth;
          nlByMath = false;
        }
      } else {
        // Don't have spaces at the start of a wrapped line.  But
        // allow them at the start of new lines from the originalText.
        const lineItem =
          curWidth > 0 || i === 0 ? lineArray[i] : lineArray[i].trimStart();
        if (lineItem !== "") {
          const remainingWidth = Math.max(1, maxWidth - curWidth);
          const firstPassLines = layoutPlainText(
            lineItem,
            font,
            fontSize,
            lineHeight,
            curWidth > 0 ? remainingWidth : effectiveWidth,
          ).split("\n");
          const firstLine = firstPassLines[0] ?? "";

          if (nlByMath && firstLine === "") {
            wrappedLines.pop();
            nlByMath = false;
          }

          if (firstLine !== "") {
            wrappedLines[wrappedLines.length - 1] += firstLine;
            curWidth += getPlainTextWidth(
              firstLine,
              font,
              fontSize,
              lineHeight,
            );
          }

          const remainingText = lineItem.slice(firstLine.length).trimStart();
          if (remainingText !== "") {
            const remainingLines = layoutPlainText(
              remainingText,
              font,
              fontSize,
              lineHeight,
              effectiveWidth,
            ).split("\n");
            wrappedLines.push(...remainingLines);
            curWidth = getPlainTextWidth(
              wrappedLines[wrappedLines.length - 1],
              font,
              fontSize,
              lineHeight,
            );
          }

          nlByText = curWidth === 0;
        }
      }
    }
    if (isMathJaxLoaded) {
      wrappedMathCache[mathLineKey] = wrappedLines
        .slice(currLineNum)
        .join("\n");
    }
  }

  if (wrappedLines[0] === "") {
    wrappedLines.splice(0, 1);
  }
  return wrappedLines.join("\n");
} as SubtypeMethods["wrapText"];

const ensureMathJaxLoaded = async function (callback) {
  await loadMathJax();
  if (callback) {
    callback();
  }
} as SubtypeMethods["ensureLoaded"];

const enableActionChangeMathProps = (
  elements: readonly ExcalidrawElement[],
  appState: AppState,
  app: AppClassProperties,
) => {
  // Enable if any selected element is a text element (math or not)
  const selectedElements = getSelectedElements(
    getNonDeletedElements(elements),
    appState,
  );
  if (appState.editingTextElement) {
    selectedElements.push(appState.editingTextElement);
  }
  const hasTextElement = selectedElements.some(
    (element) =>
      isTextElement(element) ||
      (hasBoundTextElement(element) &&
        isTextElement(
          getBoundTextElement(
            element,
            app.scene.getElementsMapIncludingDeleted(),
          ),
        )),
  );
  if (hasTextElement) {
    return true;
  }

  if (
    appState.activeTool.type === "text" &&
    appState.activeSubtypes &&
    appState.activeSubtypes.includes(mathSubtype)
  ) {
    return true;
  }
  return false;
};

const createMathActions = () => {
  const mathActions: Action[] = [];
  const actionUseTexTrue: Action = {
    name: makeCustomActionName("useTexTrue"),
    perform: (elements, appState) => {
      const mathMode = getMathProps.getMathMode(appState);
      const respectElements = getMathProps.getRespectElements(appState);
      const customData = { ...(appState.customData ?? {}) };
      customData[`${mathSubtype}`] = { useTex: true, mathMode, respectElements };
      return {
        elements,
        appState: { ...appState, customData },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      };
    },
    label: (elements, appState) =>
      getMathProps.getUseTex(appState)
        ? "labels.useTexTrueActive"
        : "labels.useTexTrueInactive",
    predicate: (_elements, appState) =>
      !!(
        appState.activeSubtypes && appState.activeSubtypes.includes(mathSubtype)
      ),
    trackEvent: false,
  };
  const actionUseTexFalse: Action = {
    name: makeCustomActionName("useTexFalse"),
    perform: (elements, appState) => {
      const mathMode = getMathProps.getMathMode(appState);
      const respectElements = getMathProps.getRespectElements(appState);
      const customData = { ...(appState.customData ?? {}) };
      customData[`${mathSubtype}`] = {
        useTex: false,
        mathMode,
        respectElements,
      };
      return {
        elements,
        appState: { ...appState, customData },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      };
    },
    label: (elements, appState) =>
      !getMathProps.getUseTex(appState)
        ? "labels.useTexFalseActive"
        : "labels.useTexFalseInactive",
    predicate: (_elements, appState) =>
      !!(
        appState.activeSubtypes && appState.activeSubtypes.includes(mathSubtype)
      ),
    trackEvent: false,
  };
  const actionResetUseTex: Action = {
    name: makeCustomActionName("resetUseTex"),
    perform: (elements, appState, _, app) => {
      const useTex = getMathProps.getUseTex(appState);
      const modElements = changeProperty(
        elements,
        appState,
        (oldElement) => {
          if (
            isMathElement(oldElement) &&
            (oldElement.customData === undefined ||
              oldElement.customData.useTex !== useTex)
          ) {
            const newElement: ExcalidrawTextElement = newElementWith(
              oldElement,
              {
                customData: getMathProps.ensureMathProps({
                  useTex: useTex as boolean,
                  mathMode: oldElement.customData?.mathMode,
                  respectElements: oldElement.customData?.respectElements,
                }),
              },
            );
            // zsviczian: redrawTextBoundingBox takes (el, container, scene)
            redrawTextBoundingBox(
              newElement,
              getContainerElement(
                oldElement,
                app.scene.getElementsMapIncludingDeleted(),
              ),
              app.scene,
            );
            return newElement;
          }

          return oldElement;
        },
        true,
      );

      return {
        elements: modElements,
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      };
    },
    keyTest: (event) => event.shiftKey && event.code === "KeyR",
    label: "labels.resetUseTex",
    predicate: (elements, appState, _, app) => {
      const useTex = getMathProps.getUseTex(appState);
      const mathElements = getSelectedMathElements(elements, appState, app);
      return mathElements.some((el) => {
        const e = isMathElement(el)
          ? el
          : getBoundTextElement(
              el,
              app.scene.getElementsMapIncludingDeleted(),
            )!;
        return e.customData === undefined || e.customData.useTex !== useTex;
      });
    },
    trackEvent: false,
  };

  // 3-way toggle: "text" | "math" | "mixed" using RadioSelection
  const actionChangeMathMode: Action = {
    name: makeCustomActionName("changeMathMode"),
    label: t("labels.changeMathMode" as any),
    perform: (elements, appState, formData, app) => {
      let mathMode: MathMode | null =
        (formData as MathMode | null | undefined) ?? null;
      if (mathMode === null) {
        const currentMode = getFormValue(
          elements,
          app,
          (element) => {
            const el = hasBoundTextElement(element)
              ? getBoundTextElement(
                  element,
                  app.scene.getElementsMapIncludingDeleted(),
                )
              : element;
            if (isTextElement(el)) {
              return isMathElement(el)
                ? getMathProps.ensureMathProps(el.customData).mathMode
                : ("text" as MathMode);
            }
            return null;
          },
          true,
          null as MathMode | null,
        );
        mathMode = getNextMathMode(
          currentMode ?? getMathProps.getMathMode(appState),
        );
      }
      const modElements = changeProperty(
        elements,
        appState,
        (oldElement) => {
          if (!isTextElement(oldElement)) {
            return oldElement;
          }

          if (mathMode === "text") {
            // Remove math subtype — revert to plain text
            if (isMathElement(oldElement)) {
              // Must pass force=true because newElementWith skips
              // undefined values in its change-detection loop, and
              // we need subtype/customData to become undefined.
              const newElement: ExcalidrawTextElement = newElementWith(
                oldElement,
                { subtype: undefined, customData: undefined },
                true,
              );
              redrawTextBoundingBox(
                newElement,
                getContainerElement(
                  oldElement,
                  app.scene.getElementsMapIncludingDeleted(),
                ),
                app.scene,
              );
              return newElement;
            }
            return oldElement;
          }

          // "math" or "mixed" — ensure element has math subtype
          const customData = getMathProps.ensureMathProps({
            useTex: oldElement.customData?.useTex,
            mathMode: mathMode as MathMode,
            respectElements: oldElement.customData?.respectElements,
          });
          const newElement: ExcalidrawTextElement = newElementWith(oldElement, {
            subtype: mathSubtype,
            customData,
          });
          redrawTextBoundingBox(
            newElement,
            getContainerElement(
              oldElement,
              app.scene.getElementsMapIncludingDeleted(),
            ),
            app.scene,
          );
          return newElement;
        },
        true,
      );

      const useTex = getMathProps.getUseTex(appState);
      const respectElements = getMathProps.getRespectElements(appState);
      const customData = { ...(appState.customData ?? {}) };
      // When switching to "text" mode, keep the appState default as "mixed"
      // so that NEW text elements still get the math subtype with mixed mode.
      // The "text" toggle only strips the subtype from the selected element(s).
      const appStateMathMode = mathMode === "text" ? "mixed" : mathMode;
      customData[`${mathSubtype}`] = {
        useTex,
        mathMode: appStateMathMode,
        respectElements,
      };
      return {
        elements: modElements,
        appState: { ...appState, customData },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      };
    },
    keyTest: (event) =>
      !event.altKey &&
      !!event[KEYS.CTRL_OR_CMD] &&
      event.shiftKey &&
      event.code === "KeyM",
    PanelComponent: ({ elements, appState, updateData, app }) => {
      // Read the current default math mode from appState (set by addSubtype).
      // This ensures the toggle shows the correct default when no element
      // is selected (e.g. text tool active, about to create a new element).
      const defaultMathMode: MathMode =
        (appState.customData?.[mathSubtype]?.mathMode as MathMode) ??
        ("mixed" as MathMode);

      // getFormValue in zsviczian takes (elements, app, ...) not (elements, appState, ...)
      const value = getFormValue<MathMode | null>(
        elements,
        app,
        (element) => {
          const el = hasBoundTextElement(element)
            ? getBoundTextElement(
                element,
                app.scene.getElementsMapIncludingDeleted(),
              )
            : element;
          if (isTextElement(el)) {
            return isMathElement(el)
              ? getMathProps.ensureMathProps(el.customData).mathMode
              : ("text" as MathMode);
          }
          return null;
        },
        true,
        defaultMathMode,
      );
      return (
        <fieldset>
          <legend>{t("labels.changeMathMode" as any)}</legend>
          <div className="buttonList">
            <RadioSelection<MathMode>
              type="button"
              options={[
                {
                  value: "mixed" as MathMode,
                  text: t("labels.mathModeMixed" as any),
                  icon: MathModeMixedIcon,
                  active: value === "mixed",
                },
                {
                  value: "math" as MathMode,
                  text: t("labels.mathModeMath" as any),
                  icon: MathModeMathIcon,
                  active: value === "math",
                },
                {
                  value: "text" as MathMode,
                  text: t("labels.mathModeText" as any),
                  icon: MathModeTextIcon,
                  active: value === "text",
                },
              ]}
              value={value}
              onClick={(value) => updateData(value)}
            />
          </div>
        </fieldset>
      );
    },
    predicate: (elements, appState, _appProps, app) =>
      enableActionChangeMathProps(elements, appState, app),
    trackEvent: false,
  };

  const actionToggleRespectElements: Action = {
    name: makeCustomActionName("toggleRespectElements"),
    label: t("labels.changeMathMode" as any),
    perform: (elements, appState, formData, app) => {
      const requested = formData as string | undefined;
      const useTex = getMathProps.getUseTex(appState);
      const mathMode = getMathProps.getMathMode(appState);
      const current = getMathProps.getRespectElements(appState);
      const nextValue =
        requested === "on"
          ? true
          : requested === "off"
          ? false
          : !current;

      const modElements = changeProperty(
        elements,
        appState,
        (oldElement) => {
          if (!isMathElement(oldElement)) {
            return oldElement;
          }

          const customData = getMathProps.ensureMathProps({
            useTex: oldElement.customData?.useTex,
            mathMode: oldElement.customData?.mathMode,
            respectElements: nextValue,
          });
          const newElement: ExcalidrawTextElement = newElementWith(oldElement, {
            customData,
          });
          redrawTextBoundingBox(
            newElement,
            getContainerElement(
              oldElement,
              app.scene.getElementsMapIncludingDeleted(),
            ),
            app.scene,
          );
          ShapeCache.delete(newElement);
          return newElement;
        },
        true,
      );

      const customData = { ...(appState.customData ?? {}) };
      customData[`${mathSubtype}`] = {
        useTex,
        mathMode,
        respectElements: nextValue,
      };

      return {
        elements: modElements,
        appState: { ...appState, customData },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      };
    },
    PanelComponent: ({ appState, updateData }) => {
      const value = getMathProps.getRespectElements(appState);
      return (
        <fieldset>
          <legend>Experimental: Respect elements</legend>
          <div className="buttonList">
            <RadioSelection<"off" | "on">
              type="button"
              options={[
                {
                  value: "off",
                  text: "Off",
                  icon: MathModeTextIcon,
                  active: !value,
                },
                {
                  value: "on",
                  text: "On",
                  icon: MathModeMixedIcon,
                  active: value,
                },
              ]}
              value={value ? "on" : "off"}
              onClick={(next) => updateData(next)}
            />
          </div>
        </fieldset>
      );
    },
    predicate: (elements, appState, _appProps, app) =>
      enableActionChangeMathProps(elements, appState, app),
    trackEvent: false,
  };

  // No SubtypeButton action — no separate toolbar toggle
  mathActions.push(actionUseTexTrue);
  mathActions.push(actionUseTexFalse);
  mathActions.push(actionResetUseTex);
  mathActions.push(actionChangeMathMode);
  mathActions.push(actionToggleRespectElements);
  return mathActions;
};

export const prepareMathSubtype = function (
  addSubtypeAction,
  addLangData,
  onSubtypeLoaded,
) {
  // Set the callback first just in case anything in this method
  // calls loadMathJax().
  mathJaxLoadedCallback = onSubtypeLoaded;

  const methods = {} as SubtypeMethods;
  methods.clean = cleanMathElementUpdate;
  methods.ensureLoaded = ensureMathJaxLoaded;
  methods.getEditorStyle = getMathEditorStyle;
  methods.measureText = measureMathElement;
  methods.render = renderMathElement;
  methods.renderSvg = renderSvgMathElement;
  methods.wrapText = wrapMathElement;
  const getLangData: LangLdr = (langCode) =>
    import(
      /* webpackChunkName: "locales/[request]" */ `./locales/${langCode}.json`
    );
  addLangData(fallbackMathJaxLangData, getLangData);
  registerCustomLangData(fallbackMathJaxLangData, getLangData);

  const actions = createMathActions();
  actions.forEach((action) => addSubtypeAction(action));
  // Start loading MathJax eagerly so it's ready when user toggles math mode.
  // If MathJax is already loaded (e.g. from a previous drawing view),
  // fire the callback immediately so redrawTextBoundingBox runs for all
  // math elements in the current scene.
  if (mathJaxLoaded && onSubtypeLoaded) {
    // Use setTimeout so the caller finishes registering methods first
    setTimeout(() => onSubtypeLoaded(isMathElement), 0);
  }
  loadMathJax();

  return { actions, methods };
} as SubtypePrepFn;
