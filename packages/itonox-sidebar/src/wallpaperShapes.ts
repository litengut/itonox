/**
 * Line-art wallpaper shapes, without the DOM: seeded generators for each
 * pattern and the tracers that turn them into smooth lines. The app draws
 * them into canvas paths (wallpapers.ts); apps/wallpaper writes them as SVG
 * for the desktop picture.
 */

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

/**
 * Anything lines can be drawn into: a canvas `Path2D`, or a builder of SVG
 * path data (see `svgPath`).
 */
export type PathSink = {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void;
  closePath(): void;
};

/** The traced lines: all of them, and every fifth (index) line. */
export type Lines<P extends PathSink> = { fine: P; index: P };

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
const generators = {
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
} satisfies Record<string, Generator>;

/** The patterns that can be generated. */
export type ShapePattern = keyof typeof generators;

export const shapePatterns = Object.keys(generators) as ShapePattern[];

/**
 * Draw `points` as one smooth curve: a light smoothing pass takes out the
 * small kinks of the grid, then quadratic curves through the midpoints give
 * a line without corners. Closed loops are joined without a seam.
 */
function addCurve(path: PathSink, points: Point[], closed: boolean) {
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
function traceIso<P extends PathSink>(
  shape: IsoShape,
  width: number,
  height: number,
  step: number,
  makePath: () => P,
): Lines<P> {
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

  const lines: Lines<P> = { fine: makePath(), index: makePath() };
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
function traceFlow<P extends PathSink>(
  shape: FlowShape,
  width: number,
  height: number,
  seed: number,
  makePath: () => P,
): Lines<P> {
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

  const lines: Lines<P> = { fine: makePath(), index: makePath() };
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

/**
 * Generate `pattern` from `seed` and trace it over a `width` × `height`
 * area (sampled every `step` units) into paths made by `makePath`.
 */
export function traceShape<P extends PathSink>(
  pattern: ShapePattern,
  seed: number,
  width: number,
  height: number,
  step: number,
  makePath: () => P,
): Lines<P> {
  const shape = generators[pattern](makeGen(seed), width, height);
  return shape.kind === "iso"
    ? traceIso(shape, width, height, step, makePath)
    : traceFlow(shape, width, height, seed, makePath);
}

/** Collects lines as SVG path data; read it back with `String(path)`. */
export function svgPath(): PathSink & { toString(): string } {
  const parts: string[] = [];
  const n = (v: number) => String(Math.round(v * 100) / 100);
  return {
    moveTo: (x, y) => void parts.push(`M${n(x)} ${n(y)}`),
    lineTo: (x, y) => void parts.push(`L${n(x)} ${n(y)}`),
    quadraticCurveTo: (cx, cy, x, y) =>
      void parts.push(`Q${n(cx)} ${n(cy)} ${n(x)} ${n(y)}`),
    closePath: () => void parts.push("Z"),
    toString: () => parts.join(""),
  };
}
