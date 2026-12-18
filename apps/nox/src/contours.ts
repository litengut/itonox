/**
 * The window's topographic backdrop: contour lines of a smooth noise field,
 * drawn once into two transparent images (every line, and every fifth
 * "index" line) and handed to CSS as `--contour-fine` / `--contour-index`.
 *
 * The images only hold the shape of the lines. zen.css uses them as masks
 * over the space's line colors, so switching or blending spaces recolors the
 * lines without redrawing anything.
 */

const seed = 7;
/** Size of the large landforms, in CSS px. */
const scale = 540;
/** Marching-squares cell size, in CSS px. Smaller is smoother and slower. */
const step = 5;
/** Height between two contour lines. */
const interval = 0.045;
const indexEvery = 5;

function makeNoise(seed: number) {
  let state = seed >>> 0;
  const rand = () => (state = (state * 1664525 + 1013904223) >>> 0) / 4294967296;
  const order = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = order[i & 255]!;
  const gx = new Float32Array(256);
  const gy = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const angle = rand() * Math.PI * 2;
    gx[i] = Math.cos(angle);
    gy[i] = Math.sin(angle);
  }
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const grad = (ix: number, iy: number, dx: number, dy: number) => {
    const h = perm[perm[ix]! + iy]!;
    return gx[h]! * dx + gy[h]! * dy;
  };
  // 2D gradient (Perlin) noise.
  return (x: number, y: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const X = xi & 255;
    const Y = yi & 255;
    const n00 = grad(X, Y, xf, yf);
    const n10 = grad(X + 1, Y, xf - 1, yf);
    const n01 = grad(X, Y + 1, xf, yf - 1);
    const n11 = grad(X + 1, Y + 1, xf - 1, yf - 1);
    const u = fade(xf);
    const top = n00 + u * (n10 - n00);
    const bottom = n01 + u * (n11 - n01);
    return top + fade(yf) * (bottom - top);
  };
}

type Lines = { fine: Path2D; index: Path2D };

function traceContours(width: number, height: number): Lines {
  const noise = makeNoise(seed);
  const detail = scale * 0.45;
  const field = (x: number, y: number) =>
    noise(x / scale, y / scale) +
    0.45 * noise(x / detail + 31.7, y / detail - 12.3);

  const cols = Math.ceil(width / step) + 1;
  const rows = Math.ceil(height / step) + 1;
  const values = new Float32Array(cols * rows);
  let min = Infinity;
  let max = -Infinity;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const value = field(i * step, j * step);
      values[j * cols + i] = value;
      if (value < min) min = value;
      if (value > max) max = value;
    }
  }

  const lines: Lines = { fine: new Path2D(), index: new Path2D() };
  for (let k = Math.ceil(min / interval); k <= Math.floor(max / interval); k++) {
    const level = k * interval;
    const path = k % indexEvery === 0 ? lines.index : lines.fine;
    const segment = (x1: number, y1: number, x2: number, y2: number) => {
      path.moveTo(x1, y1);
      path.lineTo(x2, y2);
    };
    for (let j = 0; j < rows - 1; j++) {
      for (let i = 0; i < cols - 1; i++) {
        const a = values[j * cols + i]!;
        const b = values[j * cols + i + 1]!;
        const c = values[(j + 1) * cols + i + 1]!;
        const d = values[(j + 1) * cols + i]!;
        const corners =
          (a > level ? 8 : 0) | (b > level ? 4 : 0) | (c > level ? 2 : 0) | (d > level ? 1 : 0);
        if (corners === 0 || corners === 15) continue;
        const x = i * step;
        const y = j * step;
        // Where the line crosses each edge of the cell.
        const tx = x + (step * (level - a)) / (b - a);
        const ry = y + (step * (level - b)) / (c - b);
        const bx = x + (step * (level - d)) / (c - d);
        const ly = y + (step * (level - a)) / (d - a);
        switch (corners) {
          case 1: case 14: segment(x, ly, bx, y + step); break;
          case 2: case 13: segment(bx, y + step, x + step, ry); break;
          case 3: case 12: segment(x, ly, x + step, ry); break;
          case 4: case 11: segment(tx, y, x + step, ry); break;
          case 6: case 9: segment(tx, y, bx, y + step); break;
          case 7: case 8: segment(x, ly, tx, y); break;
          case 5: segment(x, ly, tx, y); segment(bx, y + step, x + step, ry); break;
          case 10: segment(tx, y, x + step, ry); segment(x, ly, bx, y + step); break;
        }
      }
    }
  }
  return lines;
}

async function renderLines(
  path: Path2D,
  width: number,
  height: number,
  dpr: number,
  lineWidth: number,
): Promise<string | undefined> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) return undefined;
  ctx.scale(dpr, dpr);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "round";
  ctx.stroke(path);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
  // Free the bitmap now instead of waiting for GC.
  canvas.width = 0;
  canvas.height = 0;
  return blob ? URL.createObjectURL(blob) : undefined;
}

function whenIdle() {
  return new Promise<void>((resolve) => {
    if ("requestIdleCallback" in window) {
      window.requestIdleCallback(() => resolve(), { timeout: 1500 });
    } else setTimeout(resolve, 50);
  });
}

let installed = false;

/**
 * Draw the contour images once, sized to the screen so a resize never needs
 * a redraw, and publish them on `:root`. The lines fade in when ready.
 */
export async function installContours() {
  if (installed) return;
  installed = true;
  await whenIdle();
  const width = Math.max(window.screen.width, window.innerWidth);
  const height = Math.max(window.screen.height, window.innerHeight);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const lines = traceContours(width, height);
  const fine = await renderLines(lines.fine, width, height, dpr, 1);
  const index = await renderLines(lines.index, width, height, dpr, 1.4);
  if (!fine || !index) return;
  const root = document.documentElement.style;
  root.setProperty("--contour-fine", `url(${fine})`);
  root.setProperty("--contour-index", `url(${index})`);
  root.setProperty("--contour-size", `${width}px ${height}px`);
  root.setProperty("--contour-ready", "1");
}
