/**
 * Line-art wallpapers for the window: thin lines on the space's tinted
 * ground, every fifth line a little stronger (like the index lines on a
 * topographic map).
 *
 * Each wallpaper is drawn once, on first use, into two transparent images
 * (all lines, and the index lines), sized to the screen so resizing never
 * redraws. They are published on `:root` as `--wp-<id>-fine`,
 * `--wp-<id>-index` and `--wp-<id>-ready`; a tint layer points its
 * `--wallpaper-*` variables at them (see tint.ts), and zen.css uses them as
 * masks over the space's line colors. Switching or blending spaces therefore
 * only changes CSS variables.
 */

import { itonox } from "@itonox/core/bridge";

export const wallpapers = {
  contours: { label: "Contours" },
  dunes: { label: "Dunes" },
  tides: { label: "Tides" },
  ripples: { label: "Ripples" },
  strata: { label: "Strata" },
  currents: { label: "Currents" },
  plain: { label: "Plain" },
} as const;

export type Wallpaper = keyof typeof wallpapers;

export const wallpaperNames: readonly Wallpaper[] = [
  "contours",
  "dunes",
  "tides",
  "ripples",
  "strata",
  "currents",
  "plain",
];

export const defaultWallpaper: Wallpaper = "contours";

export const isWallpaper = (value: unknown): value is Wallpaper =>
  typeof value === "string" && Object.hasOwn(wallpapers, value);

/**
 * A wallpaper as a space stores it: a pattern, optionally followed by the
 * seed of a generated variation ("contours" or "contours:48213"). Without a
 * seed the pattern draws its original layout.
 */
export type WallpaperId = Wallpaper | `${Wallpaper}:${number}`;

const maxSeed = 2 ** 31 - 1;

/** Split a stored wallpaper into its pattern and seed, if it is valid. */
export function parseWallpaperId(
  value: unknown,
): { pattern: Wallpaper; seed?: number } | undefined {
  if (typeof value !== "string") return undefined;
  const [pattern, seed, ...rest] = value.split(":");
  if (rest.length || !isWallpaper(pattern)) return undefined;
  if (seed === undefined) return { pattern };
  if (pattern === "plain" || !/^[1-9]\d{0,9}$/.test(seed)) return undefined;
  const n = Number(seed);
  return n <= maxSeed ? { pattern, seed: n } : undefined;
}

export const isWallpaperId = (value: unknown): value is WallpaperId =>
  parseWallpaperId(value) !== undefined;

export const resolveWallpaperId = (value: unknown): WallpaperId =>
  isWallpaperId(value) ? value : defaultWallpaper;

/** The pattern a stored wallpaper draws. */
export const wallpaperPattern = (id: WallpaperId): Wallpaper =>
  parseWallpaperId(id)?.pattern ?? defaultWallpaper;

/** A stable seed made from any text (FNV-1a). */
export function seedFrom(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  }
  return 1 + (hash % (maxSeed - 1));
}

/**
 * Give an unseeded wallpaper a seed of its own, made from `owner` (such as
 * a space id), so every space draws a different picture of its pattern.
 */
export function seedWallpaper(id: WallpaperId, owner: string): WallpaperId {
  const parsed = parseWallpaperId(id);
  if (!parsed || parsed.pattern === "plain" || parsed.seed !== undefined) return id;
  return `${parsed.pattern}:${seedFrom(`${owner}/${parsed.pattern}`)}`;
}

/** A new random variation of `pattern`. */
export function generateWallpaper(pattern: Wallpaper): WallpaperId {
  if (pattern === "plain") return pattern;
  return `${pattern}:${1 + Math.floor(Math.random() * (maxSeed - 1))}`;
}

const indexEvery = 5;

type Noise = (x: number, y: number) => number;

/** A seeded random number generator, 0..1 (Numerical Recipes LCG). */
function makeRandom(seed: number) {
  let state = seed >>> 0;
  return () => (state = (state * 1664525 + 1013904223) >>> 0) / 4294967296;
}

function makeNoise(seed: number): Noise {
  const rand = makeRandom(seed);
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
  // 2D gradient (Perlin) noise, roughly -0.7..0.7.
  return (x, y) => {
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

type Point = [number, number];

/** A wallpaper drawn as the iso-lines of a height field. */
type IsoShape = {
  kind: "iso";
  /** Height between two lines. */
  interval: number;
  field: (x: number, y: number) => number;
};

/** A wallpaper drawn as streamlines through a flow field. */
type FlowShape = {
  kind: "flow";
  /** Distance kept between neighboring lines. */
  spacing: number;
  /** Direction of the flow at a point, in radians. */
  angle: (x: number, y: number) => number;
};

/**
 * Everything a pattern's generator may draw on. All of it comes from one
 * seed, so a seed always makes the same picture and a new seed a new one.
 */
type Gen = {
  /** A fresh, independent noise field. */
  noise: () => Noise;
  /** A number between `min` and `max`. */
  range: (min: number, max: number) => number;
  /** True with probability `p`. */
  chance: (p: number) => boolean;
  /** Any direction, in radians. */
  angle: () => number;
};

function makeGen(seed: number): Gen {
  const rand = makeRandom(seed);
  // Mix the seed well first: neighboring seeds should look nothing alike.
  for (let i = 0; i < 4; i++) rand();
  let fields = 0;
  return {
    noise: () => makeNoise((seed + 0x9e3779b9 * ++fields) >>> 0),
    range: (min, max) => min + rand() * (max - min),
    chance: (p) => rand() < p,
    angle: () => rand() * Math.PI * 2,
  };
}

/** Rotate a point by `theta` around the origin. */
function rotate(x: number, y: number, theta: number): Point {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return [x * c - y * s, x * s + y * c];
}

type Generator = (g: Gen, width: number, height: number) => IsoShape | FlowShape;

/**
 * Pattern generators. Each one picks its own proportions (scale, direction,
 * density, warp, ...) from the seed and returns the field to trace.
 */
const generators: Record<Exclude<Wallpaper, "plain">, Generator> = {
  // Rolling hills on a topographic map.
  contours: (g) => {
    const base = g.noise();
    const detail = g.noise();
    const warpField = g.noise();
    const scale = g.range(380, 720);
    const stretch = g.range(0.7, 1.4);
    const theta = g.angle();
    const detailAmount = g.range(0.25, 0.6);
    const detailScale = scale * g.range(0.35, 0.55);
    const warp = g.chance(0.6) ? g.range(0.2, 0.8) : 0;
    // Some maps get sharp ridges instead of round hills.
    const ridged = g.chance(0.25);
    return {
      kind: "iso",
      interval: g.range(0.038, 0.055) * (ridged ? 0.8 : 1),
      field: (x, y) => {
        const [rx, ry] = rotate(x, y, theta);
        const u = rx / scale;
        const v = ry / (scale * stretch);
        const w = warp ? warp * warpField(u * 0.6, v * 0.6) : 0;
        let h = base(u + w, v - w);
        if (ridged) h = 0.7 - Math.sqrt(h * h + 0.0009);
        return h + detailAmount * detail(rx / detailScale + 31.7, ry / detailScale - 12.3);
      },
    };
  },
  // Wind-stretched sand: long crests, lines crowding along each ridge.
  dunes: (g) => {
    const crest = g.noise();
    const warpField = g.noise();
    const detail = g.noise();
    const theta = g.angle();
    const long = g.range(800, 1400);
    const short = g.range(200, 320);
    const warp = g.range(0.5, 1.2);
    const detailAmount = g.range(0.15, 0.35);
    return {
      kind: "iso",
      interval: g.range(0.024, 0.034),
      field: (x, y) => {
        const [rx, ry] = rotate(x, y, theta);
        const w = warp * warpField(rx / 700, ry / 700);
        // A softened |n|, so the crests are sharp but never a corner.
        const n = crest(rx / long + w, ry / short + w);
        return Math.sqrt(n * n + 0.0004) + detailAmount * detail(rx / 300, ry / 300);
      },
    };
  },
  // Long swells, like water lines on sand.
  tides: (g) => {
    const swell = g.noise();
    const chop = g.noise();
    const theta = g.range(-0.6, 0.6);
    const spacing = g.range(18, 34);
    const swellAmount = g.range(2.2, 4.8);
    const swellScale = g.range(600, 1000);
    const chopAmount = g.range(0.4, 1);
    return {
      kind: "iso",
      interval: 1,
      field: (x, y) => {
        const [rx, ry] = rotate(x, y, theta);
        return ry / spacing + swellAmount * swell(rx / swellScale, ry / (swellScale * 1.25)) +
          chopAmount * chop(rx / 260, ry / 260);
      },
    };
  },
  // Rings spreading from a few points, bending into each other.
  ripples: (g, width, height) => {
    const wobble = g.noise();
    const centers = Array.from({ length: 2 + Math.floor(g.range(0, 4)) }, () =>
      [g.range(-0.1, 1.1) * width, g.range(-0.1, 1.1) * height] as const);
    const ring = g.range(16, 30);
    const wobbleAmount = g.range(0.8, 2.4);
    const wobbleScale = g.range(380, 700);
    const softness = g.range(40, 90);
    return {
      kind: "iso",
      interval: 1,
      field: (x, y) => {
        // A smooth minimum of the distances, so rings meet without a corner.
        let sum = 0;
        for (const [cx, cy] of centers) {
          sum += Math.exp(-Math.hypot(x - cx, y - cy) / softness);
        }
        const nearest = -softness * Math.log(sum);
        return nearest / ring + wobbleAmount * wobble(x / wobbleScale, y / wobbleScale);
      },
    };
  },
  // Folded layers, like cut stone or agate.
  strata: (g) => {
    const fold = g.noise();
    const grain = g.noise();
    const theta = g.angle();
    const spacing = g.range(14, 28);
    const foldAmount = g.range(8, 20);
    const foldScale = g.range(560, 960);
    const grainAmount = g.range(1, 3);
    return {
      kind: "iso",
      interval: 1,
      field: (x, y) => {
        const [rx, ry] = rotate(x, y, theta);
        return ry / spacing + foldAmount * fold(rx / foldScale, ry / foldScale) +
          grainAmount * grain(rx / 260, ry / 260);
      },
    };
  },
  // Streamlines of a slow current.
  currents: (g) => {
    const flow = g.noise();
    const eddy = g.noise();
    const scale = g.range(420, 900);
    const turn = g.range(1.6, 3.2);
    const base = g.angle();
    const eddyAmount = g.chance(0.5) ? g.range(0.3, 0.9) : 0;
    return {
      kind: "flow",
      spacing: g.range(10, 16),
      angle: (x, y) =>
        base + flow(x / scale, y / scale) * Math.PI * turn +
        (eddyAmount ? eddyAmount * eddy(x / (scale * 0.4), y / (scale * 0.4)) : 0),
    };
  },
};

/**
 * Draw `points` as one smooth curve: a light smoothing pass takes out the
 * small kinks of the grid, then quadratic curves through the midpoints give
 * a line without corners. Closed loops are joined without a seam.
 */
function addCurve(path: Path2D, points: Point[], closed: boolean) {
  const n = points.length;
  if (n < 2) return;
  let pts = points;
  for (let pass = 0; pass < 2; pass++) {
    pts = pts.map((p, i) => {
      if (!closed && (i === 0 || i === n - 1)) return p;
      const a = pts[(i - 1 + n) % n]!;
      const b = pts[(i + 1) % n]!;
      return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4];
    });
  }
  const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (closed) {
    const start = mid(pts[n - 1]!, pts[0]!);
    path.moveTo(start[0], start[1]);
    for (let i = 0; i < n; i++) {
      const p = pts[i]!;
      const m = mid(p, pts[(i + 1) % n]!);
      path.quadraticCurveTo(p[0], p[1], m[0], m[1]);
    }
    path.closePath();
    return;
  }
  path.moveTo(pts[0]![0], pts[0]![1]);
  for (let i = 1; i < n - 1; i++) {
    const p = pts[i]!;
    const m = mid(p, pts[i + 1]!);
    path.quadraticCurveTo(p[0], p[1], m[0], m[1]);
  }
  path.lineTo(pts[n - 1]![0], pts[n - 1]![1]);
}

/**
 * Marching squares over `field`, visiting only the levels each cell spans.
 * The pieces found in each cell are then chained, through the grid edges
 * they share, into whole lines that are drawn as smooth curves.
 */
function traceIso(shape: IsoShape, width: number, height: number, step: number): Lines {
  const { field } = shape;
  const cols = Math.ceil(width / step) + 1;
  const rows = Math.ceil(height / step) + 1;
  const values = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) values[j * cols + i] = field(i * step, j * step);
  }

  // Each piece joins two edge crossings. A crossing is named by its level
  // and grid edge, so the two cells sharing an edge name it the same way.
  const edgeCount = 2 * cols * rows;
  const keyOf = (level: number, edge: number) => (level + 1e6) * edgeCount + edge;
  const ends: number[] = []; // key of each piece's two ends
  const coords: number[] = []; // x, y of each piece's two ends
  const levels: number[] = [];
  const byKey = new Map<number, number[]>();
  const link = (key: number, piece: number) => {
    const list = byKey.get(key);
    if (list) list.push(piece);
    else byKey.set(key, [piece]);
  };

  const { interval } = shape;
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const a = values[j * cols + i]!;
      const b = values[j * cols + i + 1]!;
      const c = values[(j + 1) * cols + i + 1]!;
      const d = values[(j + 1) * cols + i]!;
      const low = Math.min(a, b, c, d);
      const high = Math.max(a, b, c, d);
      const x = i * step;
      const y = j * step;
      // Edge ids: horizontal edges are even, vertical ones odd.
      const top = 2 * (j * cols + i);
      const bottom = 2 * ((j + 1) * cols + i);
      const left = top + 1;
      const right = 2 * (j * cols + i + 1) + 1;
      for (let k = Math.ceil(low / interval); k * interval <= high; k++) {
        const level = k * interval;
        const corners =
          (a > level ? 8 : 0) | (b > level ? 4 : 0) | (c > level ? 2 : 0) | (d > level ? 1 : 0);
        if (corners === 0 || corners === 15) continue;
        // Where the line crosses each edge of the cell.
        const T = [x + (step * (level - a)) / (b - a), y, top] as const;
        const R = [x + step, y + (step * (level - b)) / (c - b), right] as const;
        const B = [x + (step * (level - d)) / (c - d), y + step, bottom] as const;
        const L = [x, y + (step * (level - a)) / (d - a), left] as const;
        const piece = (p: readonly [number, number, number], q: readonly [number, number, number]) => {
          const id = levels.length;
          levels.push(k);
          const kp = keyOf(k, p[2]);
          const kq = keyOf(k, q[2]);
          ends.push(kp, kq);
          coords.push(p[0], p[1], q[0], q[1]);
          link(kp, id);
          link(kq, id);
        };
        switch (corners) {
          case 1: case 14: piece(L, B); break;
          case 2: case 13: piece(B, R); break;
          case 3: case 12: piece(L, R); break;
          case 4: case 11: piece(T, R); break;
          case 6: case 9: piece(T, B); break;
          case 7: case 8: piece(L, T); break;
          case 5: piece(L, T); piece(B, R); break;
          case 10: piece(T, R); piece(L, B); break;
        }
      }
    }
  }

  const lines: Lines = { fine: new Path2D(), index: new Path2D() };
  const used = new Uint8Array(levels.length);
  // Walk from `key` (an end of `piece`) through the pieces that follow it.
  const walk = (piece: number, key: number, out: Point[]) => {
    let current = piece;
    let at = key;
    for (;;) {
      const next = byKey.get(at)?.find((p) => p !== current && !used[p]);
      if (next === undefined) return at;
      used[next] = 1;
      const far = ends[2 * next] === at ? 1 : 0;
      out.push([coords[4 * next + 2 * far]!, coords[4 * next + 2 * far + 1]!]);
      at = ends[2 * next + far]!;
      current = next;
    }
  };
  for (let piece = 0; piece < levels.length; piece++) {
    if (used[piece]) continue;
    used[piece] = 1;
    const forth: Point[] = [[coords[4 * piece + 2]!, coords[4 * piece + 3]!]];
    const back: Point[] = [[coords[4 * piece]!, coords[4 * piece + 1]!]];
    const endKey = walk(piece, ends[2 * piece + 1]!, forth);
    const closed = endKey === ends[2 * piece];
    if (!closed) walk(piece, ends[2 * piece]!, back);
    const points = [...back.reverse(), ...forth];
    // A loop ends where it started; drop the repeated point.
    if (closed) points.pop();
    // Skip specks where the field barely touches a level.
    let length = 0;
    for (let i = 1; i < points.length; i++) {
      length += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
    }
    if (length < 4 * step) continue;
    const k = levels[piece]!;
    addCurve(k % indexEvery === 0 ? lines.index : lines.fine, points, closed);
  }
  return lines;
}

/**
 * Evenly spaced streamlines: seed on a jittered grid, trace both ways, and
 * stop a line where it would come closer than `spacing` to another one.
 */
function traceFlow(shape: FlowShape, width: number, height: number, seed: number): Lines {
  const { angle, spacing } = shape;
  const cell = spacing;
  const cols = Math.ceil(width / cell) + 1;
  const rows = Math.ceil(height / cell) + 1;
  // Which line owns each cell (0 = free).
  const owner = new Int32Array(cols * rows);
  const cellAt = (x: number, y: number) =>
    Math.floor(y / cell) * cols + Math.floor(x / cell);
  const free = (x: number, y: number, line: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const cx = Math.floor(x / cell);
    const cy = Math.floor(y / cell);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const id = owner[ny * cols + nx]!;
        if (id === 0 || id === line) continue;
        // Neighbor cells only block when actually close.
        if (dx !== 0 || dy !== 0) {
          const px = Math.max(nx * cell, Math.min(x, (nx + 1) * cell));
          const py = Math.max(ny * cell, Math.min(y, (ny + 1) * cell));
          if (Math.hypot(x - px, y - py) > spacing * 0.5) continue;
        }
        return false;
      }
    }
    return true;
  };

  const lines: Lines = { fine: new Path2D(), index: new Path2D() };
  const stepLength = 2;
  const maxSteps = 900;
  const rand = makeRandom(seed ^ 0x9e3779b9);
  const jitter = () => (rand() - 0.5) * cell;
  let count = 0;
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const sx = (gx + 0.5) * cell + jitter();
      const sy = (gy + 0.5) * cell + jitter();
      const line = count + 1;
      if (!free(sx, sy, line)) continue;
      const half = (direction: 1 | -1) => {
        const points: Point[] = [];
        let x = sx;
        let y = sy;
        for (let i = 0; i < maxSteps; i++) {
          const a = angle(x, y);
          const nx = x + Math.cos(a) * stepLength * direction;
          const ny = y + Math.sin(a) * stepLength * direction;
          if (!free(nx, ny, line)) break;
          x = nx;
          y = ny;
          points.push([x, y]);
          owner[cellAt(x, y)] = line;
        }
        return points;
      };
      owner[cellAt(sx, sy)] = line;
      const back = half(-1).reverse();
      const forth = half(1);
      const points = [...back, [sx, sy] as Point, ...forth];
      if (points.length < 12) continue;
      count++;
      addCurve(count % indexEvery === 0 ? lines.index : lines.fine, points, false);
    }
  }
  return lines;
}

function trace(
  wallpaper: Exclude<Wallpaper, "plain">,
  seed: number,
  width: number,
  height: number,
  step: number,
) {
  const shape = generators[wallpaper](makeGen(seed), width, height);
  return shape.kind === "iso"
    ? traceIso(shape, width, height, step)
    : traceFlow(shape, width, height, seed);
}

/** The name a drawn wallpaper's CSS variables use. */
const drawKey = (id: WallpaperId) => id.replace(":", "-");

function strokeCanvas(path: Path2D, width: number, height: number, scale: number, lineWidth: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return undefined;
  ctx.scale(scale, scale);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke(path);
  return canvas;
}

async function toObjectUrl(canvas: HTMLCanvasElement | undefined) {
  if (!canvas) return undefined;
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
  // Free the bitmap now instead of waiting for GC.
  canvas.width = 0;
  canvas.height = 0;
  return blob ? URL.createObjectURL(blob) : undefined;
}

function whenIdle() {
  return new Promise<void>((resolve) => {
    if ("requestIdleCallback" in window) {
      window.requestIdleCallback(() => resolve(), { timeout: 1000 });
    } else setTimeout(resolve, 30);
  });
}

/*
 * The wallpaper is drawn in screen points, not CSS pixels, so page zoom
 * (Cmd -/+) never scales its lines: a zoomed page shows the same image with
 * its size and position divided by the zoom factor. While the window is
 * maximized it also starts at the display's corner instead of the window's,
 * so its lines continue the same wallpaper set as the desktop picture.
 */
type Origin = { x: number; y: number; scale: number };
let origin: Origin | undefined;
let originReady: Promise<void> | undefined;
let size: { width: number; height: number } | undefined;
const placed = { size: "", position: "" };

/** CSS pixels per screen point. */
const zoom = () =>
  origin ? (window.devicePixelRatio || 1) / origin.scale : 1;

function place() {
  const z = zoom();
  const position = origin && (origin.x || origin.y)
    ? `${-origin.x / z}px ${-origin.y / z}px`
    : "0px 0px";
  if (position !== placed.position) {
    // Only the tint layers get the position, so a move restyles nothing else.
    for (const layer of document.querySelectorAll<HTMLElement>(".window-tint"))
      layer.style.setProperty("--wallpaper-position", position);
    placed.position = position;
  }
  if (!size) return;
  const css = `${size.width / z}px ${size.height / z}px`;
  if (css !== placed.size) {
    document.documentElement.style.setProperty("--wallpaper-size", css);
    placed.size = css;
  }
}

/** Follow the window's place on its display and the page zoom. */
export function anchorWallpaper() {
  // A layer that was just mounted has no position yet.
  placed.position = "";
  place();
  if (originReady || !itonox?.windowOrigin) return;
  const update = (next: Origin) => {
    origin = next;
    place();
  };
  itonox.onWindowOrigin(update);
  // Page zoom changes devicePixelRatio and fires a resize.
  window.addEventListener("resize", place);
  originReady = itonox.windowOrigin().then(update, () => {});
}

/** Drawn wallpapers, oldest first, with the image URLs they hold. */
const drawn = new Map<string, string[]>();
// Generated variations each hold a screen-sized image, so only the most
// recently used ones are kept.
const keepDrawn = 12;
let queue = Promise.resolve();

function forget(key: string) {
  const urls = drawn.get(key);
  drawn.delete(key);
  for (const url of urls ?? []) URL.revokeObjectURL(url);
  const root = document.documentElement.style;
  for (const part of ["fine", "index", "ready"]) root.removeProperty(`--wp-${key}-${part}`);
}

/**
 * Draw `wallpaper` for the window if it has not been drawn yet. The lines
 * fade in once ready; calling it again is free.
 */
export function ensureWallpaper(wallpaper: WallpaperId) {
  const parsed = parseWallpaperId(wallpaper);
  if (!parsed || parsed.pattern === "plain") return;
  const { pattern } = parsed;
  const seed = parsed.seed ?? seedFrom(pattern);
  const key = drawKey(wallpaper);
  const known = drawn.get(key);
  // Mark it as recently used.
  drawn.delete(key);
  drawn.set(key, known ?? []);
  if (known) return;
  for (const old of drawn.keys()) {
    if (drawn.size <= keepDrawn) break;
    forget(old);
  }
  queue = queue.then(async () => {
    anchorWallpaper();
    await Promise.all([whenIdle(), originReady]);
    if (!drawn.has(key)) return;
    // The screen in points (CSS sizes times the zoom), at least the window.
    const z = zoom();
    const width = Math.ceil(Math.max(window.screen.width, window.innerWidth) * z);
    const height = Math.ceil(Math.max(window.screen.height, window.innerHeight) * z);
    const scale = Math.min(origin?.scale ?? (window.devicePixelRatio || 1), 2);
    const lines = trace(pattern, seed, width, height, 4);
    const fine = await toObjectUrl(strokeCanvas(lines.fine, width, height, scale, 1));
    const index = await toObjectUrl(strokeCanvas(lines.index, width, height, scale, 1.4));
    if (!fine || !index) return;
    if (!drawn.has(key)) {
      URL.revokeObjectURL(fine);
      URL.revokeObjectURL(index);
      return;
    }
    drawn.set(key, [fine, index]);
    size ??= { width, height };
    place();
    const root = document.documentElement.style;
    root.setProperty(`--wp-${key}-fine`, `url(${fine})`);
    root.setProperty(`--wp-${key}-index`, `url(${index})`);
    root.setProperty(`--wp-${key}-ready`, "1");
  });
}

/** Point a tint layer (or `:root`) at a wallpaper's images. */
export function applyWallpaper(style: CSSStyleDeclaration, wallpaper: WallpaperId) {
  if (wallpaperPattern(wallpaper) === "plain") {
    style.setProperty("--wallpaper-fine", "none");
    style.setProperty("--wallpaper-index", "none");
    style.setProperty("--wallpaper-ready", "0");
    return;
  }
  ensureWallpaper(wallpaper);
  const key = drawKey(wallpaper);
  style.setProperty("--wallpaper-fine", `var(--wp-${key}-fine, none)`);
  style.setProperty("--wallpaper-index", `var(--wp-${key}-index, none)`);
  style.setProperty("--wallpaper-ready", `var(--wp-${key}-ready, 0)`);
}

const thumbWidth = 1200;
const thumbHeight = 780;
const thumbs = new Map<WallpaperId, string>();

/**
 * A small preview of `wallpaper` (a whole window, scaled down) as a data URL
 * for use as a mask, so the picker shows it in the current line color.
 */
export function wallpaperThumb(wallpaper: WallpaperId, width: number, height: number): string {
  const cached = thumbs.get(wallpaper);
  if (cached) return cached;
  const parsed = parseWallpaperId(wallpaper);
  if (!parsed || parsed.pattern === "plain") return "none";
  const lines = trace(parsed.pattern, parsed.seed ?? seedFrom(parsed.pattern), thumbWidth, thumbHeight, 9);
  const scale = (Math.max(width / thumbWidth, height / thumbHeight)) * Math.min(window.devicePixelRatio || 1, 2);
  const both = new Path2D();
  both.addPath(lines.fine);
  both.addPath(lines.index);
  const canvas = strokeCanvas(both, thumbWidth, thumbHeight, scale, 1.1 / scale);
  const url = canvas ? `url(${canvas.toDataURL()})` : "none";
  // Keep the originals and a few recent variations.
  if (thumbs.size > 24) {
    for (const old of thumbs.keys()) {
      if (old.includes(":")) {
        thumbs.delete(old);
        break;
      }
    }
  }
  thumbs.set(wallpaper, url);
  return url;
}
