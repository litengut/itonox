import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const extensionRoot = resolve(import.meta.dirname, "..");
const nativeDir = join(extensionRoot, "native");
const swiftSrc = join(nativeDir, "NoxAppleMaps.swift");
const bridgeSrc = join(nativeDir, "bridge.mm");
const buildDir = join(nativeDir, "build");
const defaultOut = join(buildDir, "nox_apple_maps.node");

function findNodeIncludeDir(): string {
  const candidates = [
    process.env.NODE_INCLUDE_DIR,
    "/opt/homebrew/include/node",
    "/usr/local/include/node",
    join(dirname(process.execPath), "../include/node"),
  ].filter((p): p is string => Boolean(p));

  for (const dir of candidates) {
    if (existsSync(join(dir, "node_api.h"))) return dir;
  }

  // Try asking `node` where its headers live
  try {
    const nodePath = execFileSync("which", ["node"], { encoding: "utf8" }).trim();
    const derived = resolve(dirname(nodePath), "../include/node");
    if (existsSync(join(derived, "node_api.h"))) return derived;
  } catch {}

  throw new Error(
    "Could not locate node_api.h. Install Node (e.g. brew install node) or set NODE_INCLUDE_DIR.",
  );
}

function isUpToDate(outputPath: string): boolean {
  if (!existsSync(outputPath)) return false;
  const outMtime = statSync(outputPath).mtimeMs;
  return (
    statSync(swiftSrc).mtimeMs <= outMtime &&
    statSync(bridgeSrc).mtimeMs <= outMtime
  );
}

export function buildAppleMapsAddon(outputPath = defaultOut): string | null {
  if (process.platform !== "darwin") {
    return null;
  }

  const targetOut = resolve(outputPath);
  if (isUpToDate(targetOut)) {
    return targetOut;
  }

  mkdirSync(dirname(targetOut), { recursive: true });
  mkdirSync(buildDir, { recursive: true });

  const arch = process.arch === "arm64" ? "arm64" : "x86_64";
  const targetTriple = `${arch}-apple-macosx13.0`;
  const sdkPath = execFileSync("xcrun", ["--show-sdk-path"], {
    encoding: "utf8",
  }).trim();
  const nodeInclude = findNodeIncludeDir();
  const swiftObj = join(buildDir, `NoxAppleMaps.${arch}.o`);

  execFileSync(
    "swiftc",
    [
      "-emit-object",
      "-parse-as-library",
      "-O",
      "-target",
      targetTriple,
      "-sdk",
      sdkPath,
      "-module-name",
      "NoxAppleMaps",
      swiftSrc,
      "-o",
      swiftObj,
    ],
    { stdio: "inherit" },
  );

  execFileSync(
    "clang++",
    [
      "-shared",
      "-undefined",
      "dynamic_lookup",
      "-fPIC",
      "-O2",
      "-std=c++17",
      "-target",
      targetTriple,
      "-isysroot",
      sdkPath,
      "-I",
      nodeInclude,
      "-fobjc-arc",
      bridgeSrc,
      swiftObj,
      "-framework",
      "AppKit",
      "-framework",
      "MapKit",
      "-framework",
      "CoreLocation",
      "-framework",
      "QuartzCore",
      `-L${join(sdkPath, "usr/lib/swift")}`,
      "-Wl,-rpath,/usr/lib/swift",
      "-o",
      targetOut,
    ],
    { stdio: "inherit" },
  );

  return targetOut;
}

if (import.meta.main) {
  const out = buildAppleMapsAddon(process.argv[2]);
  if (out) {
    console.log(`Built Apple Maps native addon: ${out}`);
  } else {
    console.log("Skipping Apple Maps native addon (non-macOS platform).");
  }
}
