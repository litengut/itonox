import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const require = createRequire(import.meta.url);
const appRoot = resolve(import.meta.dirname, "..");

type BuildPlatform = "mac" | "linux" | "win";
type BuildArch = "arm64" | "x64" | "universal";

/**
 * Runtime npm packages imported (statically or dynamically) by the built
 * Electron main process (`dist/desktop/main.js`). Keep this list limited to
 * desktop runtime dependencies so frontend-only packages stay out of the bundle.
 */
const DESKTOP_RUNTIME_DEPENDENCIES = [
  "@anthropic-ai/claude-agent-sdk",
  "@babel/core",
  "@babel/preset-typescript",
  "@modelcontextprotocol/sdk",
  "@solidjs/babel-plugin",
  "date-fns",
  "electron-log",
  "@napi-rs/keyring",
  "fflate",
  "solid-js",
  "tailwindcss",
  "zod",
] as const;

interface CliOptions {
  platform: BuildPlatform;
  target: string;
  arch: BuildArch;
  outputDir: string;
  skipBuild: boolean;
  keepStage: boolean;
  signed: boolean;
}

function detectHostPlatform(): BuildPlatform {
  if (process.platform === "darwin") return "mac";
  if (process.platform === "win32") return "win";
  return "linux";
}

function detectHostArch(): BuildArch {
  return process.arch === "arm64" ? "arm64" : "x64";
}

function defaultTargetFor(platform: BuildPlatform): string {
  if (platform === "mac") return "dmg";
  if (platform === "win") return "nsis";
  return "AppImage";
}

function parseArgs(argv: string[]): CliOptions {
  let platform: BuildPlatform = detectHostPlatform();
  let target: string | undefined;
  let arch: BuildArch = detectHostArch();
  let outputDir = resolve(appRoot, "release");
  let skipBuild = false;
  let keepStage = false;
  let signed = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--platform") {
      const value = argv[++i];
      if (value !== "mac" && value !== "linux" && value !== "win") {
        throw new Error(`Unsupported --platform "${value}". Expected mac, linux, or win.`);
      }
      platform = value;
    } else if (arg === "--target") {
      target = argv[++i];
      if (!target) throw new Error("Missing value for --target.");
    } else if (arg === "--arch") {
      const value = argv[++i];
      if (value !== "arm64" && value !== "x64" && value !== "universal") {
        throw new Error(`Unsupported --arch "${value}". Expected arm64, x64, or universal.`);
      }
      arch = value;
    } else if (arg === "--output-dir") {
      const value = argv[++i];
      if (!value) throw new Error("Missing value for --output-dir.");
      outputDir = resolve(process.cwd(), value);
    } else if (arg === "--skip-build") {
      skipBuild = true;
    } else if (arg === "--keep-stage") {
      keepStage = true;
    } else if (arg === "--signed") {
      signed = true;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return {
    platform,
    target: target ?? defaultTargetFor(platform),
    arch,
    outputDir,
    skipBuild,
    keepStage,
    signed,
  };
}

function run(command: string, args: string[], options: { cwd: string; env?: NodeJS.ProcessEnv }) {
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    env: options.env ?? process.env,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Command failed (${result.status}): ${command} ${args.join(" ")}`);
  }
}

function resolveElectronVersion(): string {
  const pkgPath = require.resolve("electron/package.json", { paths: [appRoot] });
  const pkg = JSON.parse(readFileSync(pkgPath, "utf-8")) as { version: string };
  return pkg.version;
}

function resolveElectronBuilderBin(): string {
  const pkgPath = require.resolve("electron-builder/package.json", { paths: [appRoot] });
  const pkg = JSON.parse(readFileSync(pkgPath, "utf-8")) as {
    bin?: string | Record<string, string>;
  };
  const relBin = typeof pkg.bin === "string" ? pkg.bin : pkg.bin?.["electron-builder"];
  if (!relBin) throw new Error("Could not resolve electron-builder CLI entrypoint.");
  return resolve(dirname(pkgPath), relBin);
}

function selectRuntimeDependencies(appPkg: {
  dependencies?: Record<string, string>;
}): Record<string, string> {
  const deps = appPkg.dependencies ?? {};
  const selected: Record<string, string> = {};
  for (const name of DESKTOP_RUNTIME_DEPENDENCIES) {
    const version = deps[name];
    if (!version) {
      throw new Error(`Expected runtime dependency "${name}" in apps/electron/package.json.`);
    }
    selected[name] = version;
  }
  return selected;
}

function buildElectronBuilderConfig(options: CliOptions, electronVersion: string) {
  const config: Record<string, unknown> = {
    appId: "com.itonox.nox",
    protocols: [{ name: "OneNote page in Nox", schemes: ["nox-onenote"] }],
    productName: "Nox",
    electronVersion,
    artifactName: "Nox-${version}-${arch}.${ext}",
    publish: null,
    npmRebuild: false,
    directories: {
      output: "out",
    },
    files: [
      "dist/desktop/**",
      "dist/renderer/**",
      "assets/**",
      "node_modules/**",
      "package.json",
    ],
    // dotnet needs the writer and its dependencies on the real filesystem.
    extraResources: [{ from: "officeimo-writer", to: "officeimo-writer" }],
    asarUnpack: [
      "**/node_modules/@napi-rs/keyring*/**",
      "**/node_modules/@anthropic-ai/claude-agent-sdk/**",
      "**/node_modules/@tailwindcss/oxide*/**",
      "dist/desktop/*.node",
    ],
  };

  if (options.platform === "mac") {
    config.mac = {
      icon: "assets/icon.icns",
      category: "public.app-category.productivity",
      target: options.target === "dmg" ? ["dmg", "zip"] : [options.target],
      ...(options.signed ? {} : { identity: null }),
    };
  } else if (options.platform === "linux") {
    config.linux = {
      icon: "assets/icon.png",
      target: [options.target],
    };
  } else {
    config.win = {
      icon: "assets/icon.png",
      target: [options.target],
    };
  }

  return config;
}

function copyArtifacts(stageDistDir: string, outputDir: string, includeDirectories: boolean): string[] {
  mkdirSync(outputDir, { recursive: true });
  const copied: string[] = [];

  for (const entry of readdirSync(stageDistDir)) {
    if (entry.startsWith(".") || entry === "builder-effective-config.yaml" || entry === "builder-debug.yml") {
      continue;
    }
    const from = join(stageDistDir, entry);
    const stat = statSync(from);
    if (!stat.isFile() && !(includeDirectories && stat.isDirectory())) {
      continue;
    }

    const to = join(outputDir, entry);
    rmSync(to, { recursive: true, force: true });
    cpSync(from, to, { recursive: true, force: true, verbatimSymlinks: true });
    copied.push(to);
  }

  return copied;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const appPkg = JSON.parse(readFileSync(join(appRoot, "package.json"), "utf-8")) as {
    name: string;
    productName?: string;
    version: string;
    dependencies?: Record<string, string>;
  };

  if (!options.skipBuild) {
    console.log("[desktop-artifact] Building Nox app...");
    run("bun", ["run", "build"], { cwd: appRoot });
  }

  const electronVersion = resolveElectronVersion();
  const builderBin = resolveElectronBuilderBin();
  const stageDir = mkdtempSync(join(tmpdir(), "nox-desktop-stage-"));

  try {
    console.log(`[desktop-artifact] Staging isolated app in ${stageDir}...`);
    cpSync(join(appRoot, "dist/desktop"), join(stageDir, "dist/desktop"), { recursive: true });
    cpSync(join(appRoot, "dist/renderer"), join(stageDir, "dist/renderer"), { recursive: true });
    cpSync(join(appRoot, "assets"), join(stageDir, "assets"), { recursive: true });

    console.log("[desktop-artifact] Publishing the OneNote writer...");
    run(process.env.DOTNET_EXECUTABLE || "dotnet", [
      "publish", "NoxOneNoteWriter.csproj", "-c", "Release",
      "--self-contained", "false", "-p:UseAppHost=false", "-p:DebugType=None",
      "-o", join(stageDir, "officeimo-writer"),
    ], { cwd: resolve(appRoot, "../../extensions/onenote/officeimo-writer") });

    const stagePkg = {
      name: appPkg.name,
      productName: appPkg.productName ?? "Nox",
      version: appPkg.version,
      private: true,
      type: "module",
      main: "dist/desktop/main.js",
      dependencies: selectRuntimeDependencies(appPkg),
      build: buildElectronBuilderConfig(options, electronVersion),
    };
    writeFileSync(join(stageDir, "package.json"), `${JSON.stringify(stagePkg, null, 2)}\n`);

    console.log("[desktop-artifact] Installing hoisted runtime dependencies in stage...");
    run("bun", ["install", "--production", "--linker=hoisted"], { cwd: stageDir });

    const buildEnv: NodeJS.ProcessEnv = { ...process.env };
    // electron-builder treats empty signing variables as enabled; scrub them before spawning.
    for (const [key, value] of Object.entries(buildEnv)) {
      if (value === "") delete buildEnv[key];
    }
    if (!options.signed) {
      buildEnv.CSC_IDENTITY_AUTO_DISCOVERY = "false";
      delete buildEnv.CSC_LINK;
      delete buildEnv.CSC_KEY_PASSWORD;
      delete buildEnv.APPLE_API_KEY;
      delete buildEnv.APPLE_API_KEY_ID;
      delete buildEnv.APPLE_API_ISSUER;
    }

    const platformFlag = options.platform === "mac" ? "--mac" : options.platform === "win" ? "--win" : "--linux";
    console.log(
      `[desktop-artifact] Packaging ${options.platform}/${options.target} (arch=${options.arch}, version=${appPkg.version}, signed=${options.signed})...`,
    );
    run(
      "node",
      [builderBin, "--projectDir", stageDir, platformFlag, `--${options.arch}`, "--publish", "never"],
      { cwd: appRoot, env: buildEnv },
    );

    const stageOutDir = join(stageDir, "out");
    if (!existsSync(stageOutDir)) {
      throw new Error(`Expected electron-builder output directory at ${stageOutDir}.`);
    }

    const copied = copyArtifacts(stageOutDir, options.outputDir, options.target === "dir");
    if (copied.length === 0) {
      throw new Error(`No artifacts produced in ${stageOutDir}.`);
    }

    console.log("[desktop-artifact] Done. Artifacts:");
    for (const artifact of copied) {
      console.log(`  - ${artifact}`);
    }
  } finally {
    if (options.keepStage) {
      console.log(`[desktop-artifact] Kept stage directory: ${stageDir}`);
    } else {
      rmSync(stageDir, { recursive: true, force: true });
    }
  }
}

main();
