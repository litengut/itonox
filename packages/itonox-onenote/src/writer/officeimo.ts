import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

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

interface HelperResponse {
  ok: boolean;
  error?: string;
  sectionBase64?: string;
  pageId?: string;
  mappedTextBoxes?: Record<string, string>;
  mappedImages?: Record<string, string>;
}

export function readSectionForWriting(bytes: Uint8Array) {
  if (bytes.length > maxWriterSectionBytes) {
    throw new Error("The OneNote section exceeds 32 MiB.");
  }
  return parseSectionWithAttachments(bytes, new Set()).snapshot;
}

function findDotnetExecutable(): string {
  const candidates = [
    process.env.DOTNET_EXECUTABLE,
    process.env.DOTNET_ROOT ? path.join(process.env.DOTNET_ROOT, "dotnet") : undefined,
    "/opt/homebrew/bin/dotnet",
    "/opt/homebrew/opt/dotnet/bin/dotnet",
    "/opt/homebrew/opt/dotnet@10/bin/dotnet",
    "/usr/local/share/dotnet/dotnet",
    "/usr/local/bin/dotnet",
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return "dotnet";
}

function findProjectDir(): string {
  const here = import.meta.dirname;
  const candidates = [
    process.env.ITONOX_OFFICEIMO_WRITER_DIR,
    path.resolve(here, "../../officeimo-writer"),
    path.resolve(here, "../../../../packages/itonox-onenote/officeimo-writer"),
    path.resolve(here, "../../../packages/itonox-onenote/officeimo-writer"),
    path.resolve(process.cwd(), "packages/itonox-onenote/officeimo-writer"),
    path.resolve(process.cwd(), "../../packages/itonox-onenote/officeimo-writer"),
  ].filter((p): p is string => Boolean(p));

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "ItonoxOneNoteWriter.csproj"))) {
      return dir;
    }
  }
  throw new Error(
    "Could not locate the OfficeIMO writer project (packages/itonox-onenote/officeimo-writer).",
  );
}

function findBuiltDll(projectDir: string): string | null {
  const releaseDir = path.join(projectDir, "bin", "Release");
  if (!fs.existsSync(releaseDir)) return null;
  for (const entry of fs.readdirSync(releaseDir)) {
    const dll = path.join(releaseDir, entry, "ItonoxOneNoteWriter.dll");
    if (fs.existsSync(dll)) {
      return dll;
    }
  }
  return null;
}

function isBuildStale(projectDir: string, dllPath: string): boolean {
  try {
    const dllMtime = fs.statSync(dllPath).mtimeMs;
    for (const file of ["Program.cs", "ItonoxOneNoteWriter.csproj"]) {
      const srcPath = path.join(projectDir, file);
      if (fs.existsSync(srcPath) && fs.statSync(srcPath).mtimeMs > dllMtime) {
        return true;
      }
    }
    return false;
  } catch {
    return true;
  }
}

let buildPromise: Promise<string> | null = null;

async function ensureWriterDll(signal?: AbortSignal): Promise<{
  dotnet: string;
  dllPath: string;
}> {
  const dotnet = findDotnetExecutable();
  const projectDir = findProjectDir();
  const existing = findBuiltDll(projectDir);
  if (existing && !isBuildStale(projectDir, existing)) {
    return { dotnet, dllPath: existing };
  }

  if (!buildPromise) {
    buildPromise = (async () => {
      const csproj = path.join(projectDir, "ItonoxOneNoteWriter.csproj");
      await runProcess(dotnet, ["build", csproj, "-c", "Release", "--nologo"], {
        cwd: projectDir,
        signal,
      });
      const built = findBuiltDll(projectDir);
      if (!built) {
        throw new Error(
          "dotnet build completed, but ItonoxOneNoteWriter.dll was not found.",
        );
      }
      return built;
    })().finally(() => {
      buildPromise = null;
    });
  }

  const dllPath = await buildPromise;
  return { dotnet, dllPath };
}

function runProcess(
  command: string,
  args: string[],
  options: { cwd?: string; stdin?: string; signal?: AbortSignal } = {},
): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    options.signal?.throwIfAborted();
    const child = spawn(command, args, {
      cwd: options.cwd,
      stdio: ["pipe", "pipe", "pipe"],
      signal: options.signal,
    });
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderrChunks.push(chunk));
    child.once("error", (err) => {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        reject(
          new Error(
            "The .NET runtime (dotnet) is required for the OfficeIMO OneNote writer.",
          ),
        );
      } else {
        reject(err);
      }
    });
    child.once("close", (code) => {
      resolve({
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
    parsed = JSON.parse(stdout) as HelperResponse;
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
  // Verify the OfficeIMO output also parses cleanly with Itonox's local reader.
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
