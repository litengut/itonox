/**
 * Nox wallpaper: draws a fresh line-art desktop picture (a random pattern,
 * seed and palette, from the same generators as the app's window wallpaper)
 * and sets it on every screen. A LaunchAgent runs it every hour.
 *
 *   bun run index.ts now [--pattern contours] [--seed 123] [--hue 275] [--dry]
 *   bun run index.ts install     # run now and every hour, also after login
 *   bun run index.ts uninstall
 */

import { Resvg } from "@resvg/resvg-js";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  shapePatterns,
  svgPath,
  traceShape,
  type ShapePattern,
} from "@itonox/sidebar/wallpaperShapes";

const label = "com.itonox.nox-wallpaper";
const everySeconds = 60 * 60;
const dataDir = join(homedir(), "Library", "Application Support", "Nox Wallpaper");
const agentPath = join(homedir(), "Library", "LaunchAgents", `${label}.plist`);

// ---------------------------------------------------------------- colors

/** OKLCH to an sRGB hex color, clipped into gamut. */
function oklch(l: number, c: number, h: number): string {
  const rad = (h * Math.PI) / 180;
  const a = c * Math.cos(rad);
  const b = c * Math.sin(rad);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
  return `#${linear
    .map((v) => {
      const x = Math.max(0, Math.min(1, v));
      const srgb = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
      return Math.round(srgb * 255).toString(16).padStart(2, "0");
    })
    .join("")}`;
}

type Palette = { h: number; c: number; h2: number; h3: number; angle: number };

/** A random, harmonious palette, like the theme editor's random gradient. */
function randomPalette(hue?: number): Palette {
  const h = hue ?? Math.random() * 360;
  const c = 0.06 + Math.random() * 0.07;
  const dir = Math.random() < 0.5 ? 1 : -1;
  const h2 = (h + dir * (35 + Math.random() * 85) + 360) % 360;
  const h3 = (h - dir * (20 + Math.random() * 40) + 360) % 360;
  return { h, c, h2, h3, angle: Math.random() * 360 };
}

// ---------------------------------------------------------------- drawing

type Screen = { width: number; height: number; scale: number };

/**
 * The picture as SVG, in screen points. Colors and line strengths follow the
 * app's window (zen.css: --win-base, --win-line, --win-line-2, grain), with a
 * soft gradient and glow so a whole desktop doesn't look flat.
 */
function wallpaperSvg(
  screen: Screen,
  pattern: ShapePattern,
  seed: number,
  p: Palette,
  dark: boolean,
): string {
  const { width, height } = screen;
  const lines = traceShape(pattern, seed, width, height, 4, svgPath);
  const ground = dark
    ? [oklch(0.25, p.c * 0.42, p.h), oklch(0.2, p.c * 0.45, p.h2), oklch(0.32, p.c * 0.7, p.h3)]
    : [oklch(0.935, p.c * 0.45, p.h), oklch(0.9, p.c * 0.5, p.h2), oklch(0.97, p.c * 0.5, p.h3)];
  const fine = dark ? oklch(0.8, p.c * 1.2, p.h2) : oklch(0.5, p.c * 1.4, p.h2);
  const index = dark ? oklch(0.84, p.c * 1.3, p.h3) : oklch(0.45, p.c * 1.5, p.h3);
  const [fineOpacity, indexOpacity] = dark ? [0.16, 0.3] : [0.22, 0.36];
  const grain = dark ? 0.2 : 0.35;
  const rad = (p.angle * Math.PI) / 180;
  const gx = 0.5 + Math.cos(rad) / 2;
  const gy = 0.5 + Math.sin(rad) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="ground" x1="${1 - gx}" y1="${1 - gy}" x2="${gx}" y2="${gy}">
      <stop offset="0" stop-color="${ground[0]}"/>
      <stop offset="1" stop-color="${ground[1]}"/>
    </linearGradient>
    <radialGradient id="glow" cx="${0.2 + Math.random() * 0.6}" cy="${0.15 + Math.random() * 0.5}" r="0.7">
      <stop offset="0" stop-color="${ground[2]}" stop-opacity="0.55"/>
      <stop offset="1" stop-color="${ground[2]}" stop-opacity="0"/>
    </radialGradient>
    <filter id="noise" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" stitchTiles="stitch"/>
      <feColorMatrix values="1.8 0 0 0 -0.4  1.8 0 0 0 -0.4  1.8 0 0 0 -0.4  0 0 0 0 1"/>
    </filter>
    <pattern id="grain" width="220" height="220" patternUnits="userSpaceOnUse">
      <rect width="220" height="220" filter="url(#noise)"/>
    </pattern>
  </defs>
  <rect width="100%" height="100%" fill="url(#ground)"/>
  <rect width="100%" height="100%" fill="url(#glow)"/>
  <g fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="${lines.fine}" stroke="${fine}" stroke-opacity="${fineOpacity}" stroke-width="1"/>
    <path d="${lines.index}" stroke="${index}" stroke-opacity="${indexOpacity}" stroke-width="1.4"/>
  </g>
  <rect width="100%" height="100%" fill="url(#grain)" opacity="${grain}" style="mix-blend-mode:overlay"/>
</svg>`;
}

// ---------------------------------------------------------------- macOS

/** Run a JavaScript for Automation script with `args` as its argv. */
function jxa(script: string, args: string[] = []): string {
  const result = spawnSync("osascript", ["-l", "JavaScript", "-e", script, ...args], {
    encoding: "utf8",
  });
  if (result.status !== 0) throw new Error(result.stderr.trim() || "osascript failed");
  return result.stdout.trim();
}

function screens(): Screen[] {
  const json = jxa(`ObjC.import("AppKit");
    JSON.stringify(ObjC.unwrap($.NSScreen.screens).map((s) => ({
      width: s.frame.size.width, height: s.frame.size.height, scale: s.backingScaleFactor,
    })))`);
  const list = JSON.parse(json) as Screen[];
  return list.length ? list : [{ width: 1728, height: 1117, scale: 2 }];
}

function isDark(): boolean {
  const result = spawnSync("defaults", ["read", "-g", "AppleInterfaceStyle"], { encoding: "utf8" });
  return result.stdout.trim() === "Dark";
}

/** Set one picture per screen, in `NSScreen.screens` order. */
function setDesktop(paths: string[]) {
  jxa(
    `ObjC.import("AppKit");
    function run(paths) {
      const workspace = $.NSWorkspace.sharedWorkspace;
      ObjC.unwrap($.NSScreen.screens).forEach((screen, i) => {
        const url = $.NSURL.fileURLWithPath(paths[Math.min(i, paths.length - 1)]);
        const error = Ref();
        if (!workspace.setDesktopImageURLForScreenOptionsError(url, screen, $({}), error))
          throw new Error("Could not set the desktop picture");
      });
    }`,
    paths,
  );
}

// ---------------------------------------------------------------- commands

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}

function now(args: string[]) {
  const patternArg = flag(args, "pattern");
  if (patternArg && !shapePatterns.includes(patternArg as ShapePattern))
    throw new Error(`Unknown pattern "${patternArg}". Try: ${shapePatterns.join(", ")}`);
  const pattern =
    (patternArg as ShapePattern | undefined) ??
    shapePatterns[Math.floor(Math.random() * shapePatterns.length)]!;
  const seed = Number(flag(args, "seed")) || 1 + Math.floor(Math.random() * (2 ** 31 - 2));
  const hueArg = flag(args, "hue");
  const palette = randomPalette(hueArg === undefined ? undefined : Number(hueArg));
  const dark = isDark();

  mkdirSync(dataDir, { recursive: true });
  // A new file name each time: macOS caches desktop pictures by path.
  const stamp = Date.now();
  const paths = screens().map((screen, i) => {
    const svg = wallpaperSvg(screen, pattern, seed, palette, dark);
    const png = new Resvg(svg, {
      fitTo: { mode: "zoom", value: screen.scale },
      background: "#000",
    }).render().asPng();
    const path = join(dataDir, `wallpaper-${stamp}-${i}.png`);
    writeFileSync(path, png);
    return path;
  });
  const current = { pattern, seed, palette, dark, at: new Date(stamp).toISOString() };
  console.log(`${current.at} ${pattern}:${seed} hue ${Math.round(palette.h)} ${dark ? "dark" : "light"}`);
  // --dry: only draw the pictures, for a look before setting them.
  if (args.includes("--dry")) {
    console.log(paths.join("\n"));
    return;
  }
  setDesktop(paths);

  for (const name of readdirSync(dataDir)) {
    if (/^wallpaper-.*\.png$/.test(name) && !paths.includes(join(dataDir, name)))
      rmSync(join(dataDir, name), { force: true });
  }
  writeFileSync(join(dataDir, "current.json"), JSON.stringify(current, null, 2));
}

function launchctl(...args: string[]) {
  return spawnSync("launchctl", args, { encoding: "utf8" });
}

function install() {
  const domain = `gui/${process.getuid?.() ?? 501}`;
  const script = join(import.meta.dir, "index.ts");
  const log = join(dataDir, "wallpaper.log");
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(join(homedir(), "Library", "LaunchAgents"), { recursive: true });
  const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  writeFileSync(
    agentPath,
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${label}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xml(process.execPath)}</string>
    <string>${xml(script)}</string>
    <string>now</string>
  </array>
  <key>WorkingDirectory</key><string>${xml(import.meta.dir)}</string>
  <key>StartInterval</key><integer>${everySeconds}</integer>
  <key>RunAtLoad</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>LowPriorityIO</key><true/>
  <key>Nice</key><integer>10</integer>
  <key>StandardOutPath</key><string>${xml(log)}</string>
  <key>StandardErrorPath</key><string>${xml(log)}</string>
</dict>
</plist>
`,
  );
  launchctl("bootout", domain, agentPath);
  const result = launchctl("bootstrap", domain, agentPath);
  if (result.status !== 0) throw new Error(result.stderr.trim() || "launchctl bootstrap failed");
  console.log(`Installed ${agentPath}\nA new wallpaper now, then every hour. Log: ${log}`);
}

function uninstall() {
  const domain = `gui/${process.getuid?.() ?? 501}`;
  if (existsSync(agentPath)) {
    launchctl("bootout", domain, agentPath);
    rmSync(agentPath);
  }
  console.log("Uninstalled. The current desktop picture stays until you change it.");
}

const [command = "now", ...rest] = process.argv.slice(2);
try {
  if (command === "now") now(rest);
  else if (command === "install") install();
  else if (command === "uninstall") uninstall();
  else throw new Error(`Unknown command "${command}". Use now, install or uninstall.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
