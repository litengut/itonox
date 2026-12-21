import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

import { parseSectionWithAttachments } from "../parser";

export const maxWriterSectionBytes = 32 * 1024 * 1024;

export interface TextEdit {
  pageId: string;
  objectId: string;
  text: string;
  expectedText: string;
}

export interface TextBoxInput {
  elementId: string;
  text: string;
  x: number;
  y: number;
  width: number;
  fontSize?: number;
  markdown?: boolean;
}

export interface ImageInput {
  elementId: string;
  objectId?: string;
  extension: "png" | "jpg";
  bytes: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WriterOptions {
  signal?: AbortSignal;
}

export interface OfficeImoMutationResult {
  bytes: Uint8Array;
  pageId?: string;
  mappedTextBoxes: Record<string, string>;
  mappedImages: Record<string, string>;
}

interface HelperRequest {
  op: "create-page" | "delete-page" | "mutate-page";
  sectionBase64: string;
  pageId?: string;
  title?: string;
  textEdits?: TextEdit[];
  newTextBoxes?: TextBoxInput[];
  images?: ImageInput[];
  maxOutputBytes?: number;
}

const helperResponse = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  sectionBase64: z.string().optional(),
  pageId: z.string().optional(),
  mappedTextBoxes: z.record(z.string(), z.string()).optional(),
  mappedImages: z.record(z.string(), z.string()).optional(),
});
type HelperResponse = z.infer<typeof helperResponse>;

export function readSectionForWriting(bytes: Uint8Array) {
  if (bytes.length > maxWriterSectionBytes) {
    throw new Error("The OneNote section exceeds 32 MiB.");
  }
  return parseSectionWithAttachments(bytes).snapshot;
}

const DEFAULT_INVOKE_TIMEOUT_MS = 60_000;
const DEFAULT_BUILD_TIMEOUT_MS = 120_000;
const MAX_STDOUT_BYTES = 64 * 1024 * 1024;
const MAX_STDERR_BYTES = 1024 * 1024;

function findDotnetExecutable(): string {
  const isWin = process.platform === "win32";
  const exeName = isWin ? "dotnet.exe" : "dotnet";
  const candidates = [
    process.env.DOTNET_EXECUTABLE,
    process.env.DOTNET_ROOT ? path.join(process.env.DOTNET_ROOT, exeName) : undefined,
    ...(isWin
      ? [
          process.env.ProgramFiles
            ? path.join(process.env.ProgramFiles, "dotnet", "dotnet.exe")
            : undefined,
          process.env.LOCALAPPDATA
            ? path.join(process.env.LOCALAPPDATA, "Microsoft", "dotnet", "dotnet.exe")
            : undefined,
        ]
      : [
          "/opt/homebrew/bin/dotnet",
          "/opt/homebrew/opt/dotnet/bin/dotnet",
          "/opt/homebrew/opt/dotnet@10/bin/dotnet",
          "/usr/local/share/dotnet/dotnet",
          "/usr/local/bin/dotnet",
          "/usr/share/dotnet/dotnet",
          "/usr/bin/dotnet",
        ]),
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return exeName;
}

function findProjectDir(): string {
  const here = import.meta.dirname;
  const { resourcesPath } = process as NodeJS.Process & { resourcesPath?: string };
  const candidates = [
    resourcesPath && path.join(resourcesPath, "officeimo-writer"),
    path.resolve(here, "../../../officeimo-writer"),
    // From the bundled Electron main (apps/electron/dist/desktop) or apps/electron.
    path.resolve(here, "../../../../extensions/onenote/officeimo-writer"),
    path.resolve(here, "../../../extensions/onenote/officeimo-writer"),
    process.env.NOX_OFFICEIMO_WRITER_DIR ?? process.env.ITONOX_OFFICEIMO_WRITER_DIR,
  ].filter((p): p is string => Boolean(p));

  for (const dir of candidates) {
    if (
      fs.existsSync(path.join(dir, "NoxOneNoteWriter.csproj")) ||
      fs.existsSync(path.join(dir, "NoxOneNoteWriter.dll"))
    ) {
      return dir;
    }
  }
  throw new Error(
    "Could not locate the OfficeIMO writer project (extensions/onenote/officeimo-writer).",
  );
}

function readTargetFramework(projectDir: string): string | null {
  const csprojPath = path.join(projectDir, "NoxOneNoteWriter.csproj");
  if (!fs.existsSync(csprojPath)) return null;
  try {
    const xml = fs.readFileSync(csprojPath, "utf8");
    const match = /<TargetFramework>\s*([^<\s]+)\s*<\/TargetFramework>/i.exec(xml);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

function findBuiltDll(projectDir: string): string | null {
  const directDll = path.join(projectDir, "NoxOneNoteWriter.dll");
  if (fs.existsSync(directDll)) {
    return directDll;
  }
  const releaseDir = path.join(projectDir, "bin", "Release");
  if (!fs.existsSync(releaseDir)) return null;
  const tfm = readTargetFramework(projectDir);
  if (tfm) {
    const expected = path.join(releaseDir, tfm, "NoxOneNoteWriter.dll");
    return fs.existsSync(expected) ? expected : null;
  }
  for (const entry of fs.readdirSync(releaseDir).sort().reverse()) {
    const dll = path.join(releaseDir, entry, "NoxOneNoteWriter.dll");
    if (fs.existsSync(dll)) {
      return dll;
    }
  }
  return null;
}

function isBuildStale(projectDir: string, dllPath: string): boolean {
  try {
    const csprojPath = path.join(projectDir, "NoxOneNoteWriter.csproj");
    const programPath = path.join(projectDir, "Program.cs");
    // Prebuilt/packaged deployment without source files.
    if (!fs.existsSync(csprojPath) && !fs.existsSync(programPath)) {
      return false;
    }
    const dllMtime = fs.statSync(dllPath).mtimeMs;
    for (const rel of [
      "Program.cs",
      "NoxOneNoteWriter.csproj",
      path.join("obj", "project.assets.json"),
    ]) {
      const srcPath = path.join(projectDir, rel);
      if (fs.existsSync(srcPath) && fs.statSync(srcPath).mtimeMs > dllMtime) {
        return true;
      }
    }
    return false;
  } catch {
    return true;
  }
}

function raceWithSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(
      signal.reason instanceof Error
        ? signal.reason
        : new DOMException("The operation was aborted.", "AbortError"),
    );
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(
        signal.reason instanceof Error
          ? signal.reason
          : new DOMException("The operation was aborted.", "AbortError"),
      );
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      },
    );
  });
}

let buildPromise: Promise<string> | null = null;

async function ensureWriterDll(signal?: AbortSignal): Promise<{
  dotnet: string;
  dllPath: string;
}> {
  signal?.throwIfAborted();
  const dotnet = findDotnetExecutable();
  const projectDir = findProjectDir();
  const existing = findBuiltDll(projectDir);
  if (existing && !isBuildStale(projectDir, existing)) {
    return { dotnet, dllPath: existing };
  }

  const csproj = path.join(projectDir, "NoxOneNoteWriter.csproj");
  if (!fs.existsSync(csproj)) {
    throw new Error(
      "Prebuilt NoxOneNoteWriter.dll was not found and no .csproj is available to build it.",
    );
  }

  if (!buildPromise) {
    buildPromise = (async () => {
      const { stdout, stderr, code } = await runProcess(
        dotnet,
        ["build", csproj, "-c", "Release", "--nologo"],
        {
          cwd: projectDir,
          timeoutMs: DEFAULT_BUILD_TIMEOUT_MS,
          maxStdoutBytes: MAX_STDERR_BYTES,
          maxStderrBytes: MAX_STDERR_BYTES,
        },
      );
      if (code !== 0) {
        const detail = (stderr || stdout).trim();
        throw new Error(
          detail
            ? `Failed to build OfficeIMO writer (exit ${code}): ${detail}`
            : `Failed to build OfficeIMO writer (exit ${code}).`,
        );
      }
      const built = findBuiltDll(projectDir);
      if (!built) {
        throw new Error(
          "dotnet build completed, but NoxOneNoteWriter.dll was not found.",
        );
      }
      return built;
    })().finally(() => {
      buildPromise = null;
    });
  }

  const dllPath = await raceWithSignal(buildPromise, signal);
  return { dotnet, dllPath };
}

function runProcess(
  command: string,
  args: string[],
  options: {
    cwd?: string;
    stdin?: string;
    signal?: AbortSignal;
    timeoutMs?: number;
    maxStdoutBytes?: number;
    maxStderrBytes?: number;
  } = {},
): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    options.signal?.throwIfAborted();
    const maxStdout = options.maxStdoutBytes ?? MAX_STDOUT_BYTES;
    const maxStderr = options.maxStderrBytes ?? MAX_STDERR_BYTES;
    const timeoutMs = options.timeoutMs ?? DEFAULT_INVOKE_TIMEOUT_MS;

    const child = spawn(command, args, {
      cwd: options.cwd,
      stdio: ["pipe", "pipe", "pipe"],
      signal: options.signal,
    });
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutLen = 0;
    let stderrLen = 0;
    let settled = false;

    const finish = (err: Error | null, result?: { stdout: string; stderr: string; code: number }) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (err) {
        reject(err);
      } else {
        resolve(result!);
      }
    };

    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            child.kill();
            finish(
              new Error(
                `OfficeIMO writer process timed out after ${Math.round(timeoutMs / 1000)}s.`,
              ),
            );
          }, timeoutMs)
        : null;

    child.stdout.on("data", (chunk: Buffer) => {
      stdoutLen += chunk.length;
      if (stdoutLen > maxStdout) {
        child.kill();
        finish(new Error("OfficeIMO writer stdout exceeded size limit."));
        return;
      }
      stdoutChunks.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderrLen += chunk.length;
      if (stderrLen > maxStderr) {
        child.kill();
        finish(new Error("OfficeIMO writer stderr exceeded size limit."));
        return;
      }
      stderrChunks.push(chunk);
    });
    child.stdin.on("error", () => {
      // Ignore EPIPE if child exits before reading stdin
    });
    child.once("error", (err) => {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        finish(
          new Error(
            "The .NET runtime (dotnet) is required for the OfficeIMO OneNote writer.",
          ),
        );
      } else {
        finish(err);
      }
    });
    child.once("close", (code) => {
      finish(null, {
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: Buffer.concat(stderrChunks).toString("utf8"),
        code: code ?? 1,
      });
    });
    if (options.stdin !== undefined) {
      child.stdin.end(options.stdin, "utf8");
    } else {
      child.stdin.end();
    }
  });
}

async function invokeOfficeImo(
  request: HelperRequest,
  options?: WriterOptions,
): Promise<OfficeImoMutationResult> {
  options?.signal?.throwIfAborted();
  const { dotnet, dllPath } = await ensureWriterDll(options?.signal);
  const { stdout, stderr, code } = await runProcess(dotnet, [dllPath], {
    stdin: JSON.stringify(request),
    signal: options?.signal,
  });

  let parsed: HelperResponse | null = null;
  try {
    parsed = helperResponse.parse(JSON.parse(stdout));
  } catch {
    const detail = (stderr || stdout).trim();
    throw new Error(
      detail
        ? `OfficeIMO writer failed (exit ${code}): ${detail}`
        : `OfficeIMO writer failed with exit code ${code}.`,
    );
  }

  if (!parsed.ok || !parsed.sectionBase64) {
    throw new Error(parsed.error || `OfficeIMO writer failed (exit ${code}).`);
  }

  const outputBytes = new Uint8Array(Buffer.from(parsed.sectionBase64, "base64"));
  // Verify the OfficeIMO output also parses cleanly with Nox's local reader.
  readSectionForWriting(outputBytes);

  return {
    bytes: outputBytes,
    pageId: parsed.pageId,
    mappedTextBoxes: parsed.mappedTextBoxes ?? {},
    mappedImages: parsed.mappedImages ?? {},
  };
}

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString(
    "base64",
  );
}

export async function mutatePageWithOfficeImo(
  bytes: Uint8Array,
  params: {
    pageId: string;
    textEdits?: readonly TextEdit[];
    newTextBoxes?: readonly TextBoxInput[];
    images?: readonly ImageInput[];
  },
  options?: WriterOptions,
): Promise<OfficeImoMutationResult> {
  if (bytes.length > maxWriterSectionBytes) {
    throw new Error("The OneNote section exceeds 32 MiB.");
  }
  return invokeOfficeImo(
    {
      op: "mutate-page",
      sectionBase64: toBase64(bytes),
      pageId: params.pageId,
      textEdits: params.textEdits ? [...params.textEdits] : undefined,
      newTextBoxes: params.newTextBoxes ? [...params.newTextBoxes] : undefined,
      images: params.images ? [...params.images] : undefined,
      maxOutputBytes: maxWriterSectionBytes,
    },
    options,
  );
}

export async function createPageWithOfficeImo(
  bytes: Uint8Array,
  params: {
    title: string;
    newTextBoxes?: readonly TextBoxInput[];
    images?: readonly ImageInput[];
  },
  options?: WriterOptions,
): Promise<OfficeImoMutationResult & { pageId: string }> {
  if (bytes.length > maxWriterSectionBytes) {
    throw new Error("The OneNote section exceeds 32 MiB.");
  }
  const res = await invokeOfficeImo(
    {
      op: "create-page",
      sectionBase64: toBase64(bytes),
      title: params.title,
      newTextBoxes: params.newTextBoxes ? [...params.newTextBoxes] : undefined,
      images: params.images ? [...params.images] : undefined,
      maxOutputBytes: maxWriterSectionBytes,
    },
    options,
  );
  if (!res.pageId) {
    throw new Error("OfficeIMO did not return a pageId for the created page.");
  }
  return { ...res, pageId: res.pageId };
}

export async function deletePageWithOfficeImo(
  bytes: Uint8Array,
  pageId: string,
  options?: WriterOptions,
): Promise<Uint8Array> {
  if (bytes.length > maxWriterSectionBytes) {
    throw new Error("The OneNote section exceeds 32 MiB.");
  }
  const res = await invokeOfficeImo(
    {
      op: "delete-page",
      sectionBase64: toBase64(bytes),
      pageId,
      maxOutputBytes: maxWriterSectionBytes,
    },
    options,
  );
  return res.bytes;
}

export async function stageTextEdit(
  bytes: Uint8Array,
  edit: TextEdit,
  options?: WriterOptions,
): Promise<Uint8Array> {
  const res = await mutatePageWithOfficeImo(
    bytes,
    { pageId: edit.pageId, textEdits: [edit] },
    options,
  );
  return res.bytes;
}

export async function stageNewPage(
  bytes: Uint8Array,
  title: string,
  options?: WriterOptions,
): Promise<{ bytes: Uint8Array; pageId: string }> {
  const res = await createPageWithOfficeImo(bytes, { title }, options);
  return { bytes: res.bytes, pageId: res.pageId };
}

export async function stageDeletePage(
  bytes: Uint8Array,
  pageId: string,
  options?: WriterOptions,
): Promise<Uint8Array> {
  return deletePageWithOfficeImo(bytes, pageId, options);
}

export async function stageTextBox(
  bytes: Uint8Array,
  box: TextBoxInput & { pageId: string },
  options?: WriterOptions,
): Promise<Uint8Array> {
  const res = await mutatePageWithOfficeImo(
    bytes,
    { pageId: box.pageId, newTextBoxes: [box] },
    options,
  );
  return res.bytes;
}

export async function stageTextBoxes(
  bytes: Uint8Array,
  pageId: string,
  boxes: readonly TextBoxInput[],
  options?: WriterOptions,
): Promise<Uint8Array> {
  if (!boxes.length) {
    throw new Error("At least one text box is required.");
  }
  const res = await mutatePageWithOfficeImo(
    bytes,
    { pageId, newTextBoxes: boxes },
    options,
  );
  return res.bytes;
}

export async function stageImages(
  bytes: Uint8Array,
  pageId: string,
  images: readonly ImageInput[],
  options?: WriterOptions,
): Promise<Uint8Array> {
  if (!images.length) {
    throw new Error("At least one image is required.");
  }
  const res = await mutatePageWithOfficeImo(
    bytes,
    { pageId, images },
    options,
  );
  return res.bytes;
}
