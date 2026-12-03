/**
 * Inline color codes for text elements.
 *
 * Uses Excalidraw's COLOR_PALETTE at the stroke color index [4].
 *
 * Syntax:
 *   §r  = red        §b  = blue       §g  = green
 *   §y  = yellow     §o  = orange     §p  = purple (grape)
 *   §v  = violet     §i  = pink       §c  = cyan
 *   §t  = teal       §w  = white      §k  = black
 *   §a  = gray       §§  = reset to default
 *
 * Codes are stripped from rendered/measured text; only the color
 * effect is applied. During WYSIWYG editing the raw codes are visible.
 */

export interface ColorSegment {
  text: string;
  /** null means "use the element's default strokeColor" */
  color: string | null;
}

// Excalidraw COLOR_PALETTE stroke colors (index [4] = weight 800)
const COLOR_MAP: Record<string, string> = {
  r: "#e03131", // red[4]
  b: "#1971c2", // blue[4]
  g: "#2f9e44", // green[4]
  y: "#f08c00", // yellow[4]
  o: "#e8590c", // orange[4]
  p: "#9c36b5", // grape[4]  (purple)
  v: "#6741d9", // violet[4]
  i: "#c2255c", // pink[4]
  c: "#0c8599", // cyan[4]
  t: "#099268", // teal[4]
  w: "#ffffff", // white
  k: "#1e1e1e", // black (Excalidraw's default black)
  a: "#343a40", // gray[4]
};

/**
 * Regex that matches §x (single-char code) or §§ (reset),
 * optionally followed by a single space that is also consumed.
 */
const COLOR_CODE_RE = /§(§|[rbgyopvictawk]) ?/g;

/** Set of valid code letters (including '§' for reset). */
const VALID_CODE_CHARS = new Set([
  "§",
  "r", "b", "g", "y", "o", "p", "v", "i", "c", "t", "a", "w", "k",
]);

/**
 * Returns true if `text[index]` is the start of a 2-char §-color code.
 * Useful for character-by-character iteration in text wrapping.
 */
export const isColorCodeAt = (text: string, index: number): boolean => {
  if (text[index] !== "§") {
    return false;
  }
  const next = text[index + 1];
  return next !== undefined && VALID_CODE_CHARS.has(next);
};

/**
 * Returns the total number of characters to skip for a §-color code
 * starting at `index`, including one optional trailing space.
 * Returns 0 if there is no color code at `index`.
 */
export const colorCodeLengthAt = (text: string, index: number): number => {
  if (!isColorCodeAt(text, index)) {
    return 0;
  }
  // 2 chars for the code itself, plus 1 if followed by a space
  return text[index + 2] === " " ? 3 : 2;
};

/**
 * Returns true if the text contains any §-color codes.
 */
export const hasColorCodes = (text: string): boolean => {
  return text.includes("§");
};

/**
 * Strip all §-color codes from text, returning only the visible characters.
 * Used for measurement and wrapping.
 */
export const stripColorCodes = (text: string): string => {
  if (!text.includes("§")) {
    return text;
  }
  return text.replace(COLOR_CODE_RE, "");
};

/**
 * Parse a single line of text into colored segments.
 * Each segment has the visible text and the color to render it in.
 * `color: null` means use the element's default strokeColor.
 */
export const parseColorSegments = (
  line: string,
  initialColor: string | null = null,
): { segments: ColorSegment[]; lastColor: string | null } => {
  const segments: ColorSegment[] = [];
  let currentColor = initialColor;
  let lastIndex = 0;

  COLOR_CODE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = COLOR_CODE_RE.exec(line)) !== null) {
    // Push text before this code
    if (match.index > lastIndex) {
      const text = line.slice(lastIndex, match.index);
      if (text) {
        segments.push({ text, color: currentColor });
      }
    }

    // Update color
    const code = match[1];
    if (code === "§") {
      currentColor = null; // reset
    } else {
      currentColor = COLOR_MAP[code] ?? null;
    }

    lastIndex = COLOR_CODE_RE.lastIndex;
  }

  // Push remaining text after the last code
  if (lastIndex < line.length) {
    segments.push({ text: line.slice(lastIndex), color: currentColor });
  }

  return { segments, lastColor: currentColor };
};

/**
 * Parse multi-line text into an array of line segment arrays.
 * Color state carries across lines (a §r on line 1 affects line 2+).
 */
export const parseColorLines = (
  text: string,
  defaultColor?: string | null,
): ColorSegment[][] => {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const result: ColorSegment[][] = [];
  let currentColor: string | null = defaultColor ?? null;

  for (const line of lines) {
    if (!line.includes("§")) {
      // Fast path: no codes on this line
      result.push([{ text: line, color: currentColor }]);
    } else {
      const { segments, lastColor } = parseColorSegments(line, currentColor);
      // If all codes were stripped and nothing visible remains, push an empty segment
      result.push(segments.length > 0 ? segments : [{ text: "", color: currentColor }]);
      currentColor = lastColor;
    }
  }

  return result;
};
