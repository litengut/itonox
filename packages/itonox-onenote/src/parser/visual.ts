export interface AttachmentPlacement {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Fragment {
  width: number;
  height: number;
  markup: string;
  attachments?: AttachmentPlacement[];
}

export interface TextRun {
  text: string;
  size: number;
  bold?: boolean;
  italic?: boolean;
  color?: string;
  decoration?: string;
}

export function renderInk(
  strokes: readonly {
    points: [number, number][];
    width: number;
    color: string;
    opacity: number;
    highlighter?: boolean;
  }[],
): Fragment {
  let width = 0;
  let height = 0;
  let markup = "";
  const round = (value: number) => Math.round(value * 100) / 100;
  for (const stroke of strokes) {
    if (!stroke.points.length) continue;
    for (const [x, y] of stroke.points) {
      width = Math.max(width, x + stroke.width / 2);
      height = Math.max(height, y + stroke.width / 2);
    }
    const [first, ...rest] = stroke.points;
    const d =
      `M${round(first![0])} ${round(first![1])}` +
      (rest.length
        ? rest.map(([x, y]) => `L${round(x)} ${round(y)}`).join("")
        : "l0 0");
    const cap = stroke.highlighter ? "square" : "round";
    markup += `<path d="${d}" fill="none" stroke="${xml(stroke.color)}" stroke-width="${round(stroke.width)}" stroke-linecap="${cap}" stroke-linejoin="${stroke.highlighter ? "bevel" : "round"}"${stroke.opacity < 1 ? ` opacity="${round(stroke.opacity)}"` : ""}/>`;
  }
  return { width: Math.max(1, width), height: Math.max(1, height), markup };
}

export function xml(text: string) {
  return text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      }[char]!),
  );
}

export function translate(markup: string, x: number, y: number) {
  return `<g transform="translate(${x} ${y})">${markup}</g>`;
}

export function renderText(runs: TextRun[], width: number): Fragment {
  const size = runs.reduce((max, run) => Math.max(max, run.size), 1);
  const lineHeight = size * 1.25;
  const lines: (TextRun & { source: TextRun })[][] = [[]];
  let used = 0;
  let maxWidth = 0;
  function nextLine() {
    lines.push([]);
    used = 0;
  }
  for (const run of runs) {
    for (const token of run.text.match(/\r\n|[\r\n]|[^\S\r\n]+|[^\s]+/gu) ??
      []) {
      if (/^[\r\n]/.test(token)) {
        nextLine();
        continue;
      }
      const advance = run.size * (run.bold ? 0.62 : 0.55);
      if (used && used + Array.from(token).length * advance > width) nextLine();
      for (const glyph of token) {
        if (used && used + advance > width) nextLine();
        const line = lines.at(-1)!;
        const previous = line.at(-1);
        if (previous?.source === run) previous.text += glyph;
        else line.push({ ...run, text: glyph, source: run });
        used += advance;
        maxWidth = Math.max(maxWidth, used);
      }
    }
  }
  const markup = lines
    .map((line, index) => {
      const spans = line
        .map(
          (run) =>
            `<tspan font-size="${run.size}" fill="${run.color ?? "#1e1e1e"}"` +
            (run.bold ? ' font-weight="bold"' : "") +
            (run.italic ? ' font-style="italic"' : "") +
            (run.decoration ? ` text-decoration="${run.decoration}"` : "") +
            `>${xml(run.text)}</tspan>`,
        )
        .join("");
      return `<text x="0" y="${
        size + index * lineHeight
      }" font-family="Arial, sans-serif" xml:space="preserve">${spans}</text>`;
    })
    .join("");
  return {
    width: Math.max(1, Math.min(width, Math.ceil(maxWidth * 1.1))),
    height: lines.length * lineHeight,
    markup,
  };
}

export function renderTable(
  rows: { fill?: string; render: (width: number) => Fragment }[][],
  widths: number[],
  borders: boolean,
): Fragment {
  const padding = 6;
  const width = widths.reduce((total, column) => total + column, 0) + 1;
  let y = 0.5;
  const markup: string[] = [];
  const attachments: AttachmentPlacement[] = [];
  for (const row of rows) {
    const cells = widths.map((column, index) =>
      row[index]?.render(column - padding * 2),
    );
    const height =
      Math.max(16, ...cells.map((cell) => cell?.height ?? 0)) + padding * 2;
    let x = 0.5;
    for (const [index, column] of widths.entries()) {
      markup.push(
        `<rect x="${x}" y="${y}" width="${column}" height="${height}" fill="${
          row[index]?.fill ?? "none"
        }"` +
          (borders ? ' stroke="#999999"' : "") +
          "/>",
      );
      const cell = cells[index];
      if (cell) {
        markup.push(translate(cell.markup, x + padding, y + padding));
        for (const attachment of cell.attachments ?? []) {
          attachments.push({
            ...attachment,
            x: attachment.x + x + padding,
            y: attachment.y + y + padding,
          });
        }
      }
      x += column;
    }
    y += height;
  }
  return { width, height: y + 0.5, markup: markup.join(""), attachments };
}

export function renderAttachment(
  fileName: string,
  available: boolean,
  maxWidth: number,
): Fragment {
  const width = Math.max(70, Math.min(220, maxWidth));
  const label = renderText([{ text: fileName, size: 13 }], width - 8);
  const x = (width - 30) / 2;
  const icon =
    '<path d="M1 1H21L30 10V39H1Z M21 1V10H30" fill="#fafafa" stroke="#777" stroke-linejoin="round"/>';
  const note = available
    ? ""
    : '<text x="0" y="12" font-size="12" font-family="Arial" fill="#555">File unavailable</text>';
  return {
    width,
    height: 48 + label.height + (available ? 0 : 16),
    markup:
      translate(icon, x, 0) +
      translate(label.markup, Math.max(4, (width - label.width) / 2), 46) +
      translate(note, 4, 48 + label.height),
  };
}
