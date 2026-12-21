import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createWriteStream, promises as fs } from "node:fs";
import net from "node:net";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/**
 * Self-contained local llama.cpp runtime for EmbeddingGemma 2 (text + vision).
 *
 * Downloads the prebuilt `llama-server` binary and the official BF16 GGUF
 * weights + multimodal projector on demand into `<userData>/semantic/`, runs
 * `llama-server --embeddings` lazily on a local ephemeral port with GPU
 * offload, and shuts it down after an idle period or when the app quits.
 */

export const llamaReleaseTag = "b13146";
export const defaultEmbeddingModel = "embeddinggemma-2-bf16";

const modelRepo = "ggml-org/embeddinggemma-2-GGUF";
const modelFilename = "embeddinggemma-2-BF16.gguf";
const mmprojFilename = "mmproj-embeddinggemma-2-BF16.gguf";

const hfResolve = (file: string) =>
  `https://huggingface.co/${modelRepo}/resolve/main/${file}`;

export type RuntimeProgress = {
  label: string;
  done: number;
  total: number;
};

export type RunningLlama = {
  url: string;
  mediaMarker: string;
};

export interface SemanticRuntime {
  readonly model: string;
  isInstalled: () => Promise<boolean>;
  install: (onProgress?: (progress: RuntimeProgress) => void) => Promise<void>;
  ensureRunning: () => Promise<RunningLlama>;
  stop: () => Promise<void>;
}

function runtimeAsset(
  platform = process.platform,
  arch = process.arch,
): { url: string; archive: "tar.gz" | "zip"; binary: string } {
  const base = `https://github.com/ggml-org/llama.cpp/releases/download/${llamaReleaseTag}`;
  if (platform === "darwin" && arch === "arm64")
    return {
      url: `${base}/llama-${llamaReleaseTag}-bin-macos-arm64.tar.gz`,
      archive: "tar.gz",
      binary: "llama-server",
    };
  if (platform === "darwin" && arch === "x64")
    return {
      url: `${base}/llama-${llamaReleaseTag}-bin-macos-x64.tar.gz`,
      archive: "tar.gz",
      binary: "llama-server",
    };
  if (platform === "linux" && arch === "arm64")
    return {
      url: `${base}/llama-${llamaReleaseTag}-bin-ubuntu-arm64.tar.gz`,
      archive: "tar.gz",
      binary: "llama-server",
    };
  if (platform === "linux" && arch === "x64")
    return {
      url: `${base}/llama-${llamaReleaseTag}-bin-ubuntu-x64.tar.gz`,
      archive: "tar.gz",
      binary: "llama-server",
    };
  if (platform === "win32" && arch === "arm64")
    return {
      url: `${base}/llama-${llamaReleaseTag}-bin-win-cpu-arm64.zip`,
      archive: "zip",
      binary: "llama-server.exe",
    };
  if (platform === "win32" && arch === "x64")
    return {
      url: `${base}/llama-${llamaReleaseTag}-bin-win-cpu-x64.zip`,
      archive: "zip",
      binary: "llama-server.exe",
    };
  throw new Error(
    `No prebuilt llama.cpp runtime is available for ${platform}/${arch}.`,
  );
}

async function fileReady(filePath: string) {
  try {
    const stat = await fs.stat(filePath);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

async function downloadFile(
  url: string,
  destination: string,
  label: string,
  onProgress?: (progress: RuntimeProgress) => void,
) {
  await fs.mkdir(path.dirname(destination), { recursive: true });
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok || !response.body)
    throw new Error(`Download failed for ${label} (${response.status}).`);
  const total = Number(response.headers.get("content-length") || 0);
  const tmp = `${destination}.tmp-${process.pid}-${Date.now()}`;
  let done = 0;
  let lastEmit = 0;
  const emit = (force = false) => {
    if (!onProgress) return;
    const now = Date.now();
    if (!force && now - lastEmit < 200) return;
    lastEmit = now;
    onProgress({ label, done, total });
  };
  emit(true);
  try {
    const source = Readable.fromWeb(
      response.body as unknown as import("node:stream/web").ReadableStream,
    );
    source.on("data", (chunk: Buffer) => {
      done += chunk.length;
      emit();
    });
    await pipeline(source, createWriteStream(tmp));
    await fs.rename(tmp, destination);
    emit(true);
  } catch (error) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
}

async function extractArchive(
  archivePath: string,
  destination: string,
  archive: "tar.gz" | "zip",
) {
  const staging = `${destination}.tmp-${process.pid}-${Date.now()}`;
  await fs.mkdir(staging, { recursive: true });
  try {
    if (archive === "tar.gz") {
      await execFileAsync("tar", [
        "-xzf",
        archivePath,
        "-C",
        staging,
        "--strip-components=1",
      ]);
    } else {
      await execFileAsync("tar", ["-xf", archivePath, "-C", staging]);
    }
    await fs.rm(destination, { recursive: true, force: true });
    await fs.rename(staging, destination);
  } catch (error) {
    await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
}

export function createLlamaRuntime(
  userData: string,
  {
    model = defaultEmbeddingModel,
    idleMs = 10 * 60_000,
    serverPath = process.env.NOX_LLAMA_SERVER ?? process.env.ITONOX_LLAMA_SERVER,
    modelPath = process.env.NOX_EMBEDDING_MODEL_PATH ?? process.env.ITONOX_EMBEDDING_MODEL_PATH,
    mmprojPath = process.env.NOX_EMBEDDING_MMPROJ_PATH ?? process.env.ITONOX_EMBEDDING_MMPROJ_PATH,
  } = {},
): SemanticRuntime {
  const asset = runtimeAsset();
  const runtimeDir = path.join(
    userData,
    "semantic",
    "runtime",
    `llama-${llamaReleaseTag}`,
  );
  const modelsDir = path.join(userData, "semantic", "models", model);
  const binPath = serverPath || path.join(runtimeDir, asset.binary);
  const weightsPath = modelPath || path.join(modelsDir, modelFilename);
  const projectorPath = mmprojPath || path.join(modelsDir, mmprojFilename);

  let installing: Promise<void> | undefined;
  let starting: Promise<RunningLlama> | undefined;
  let child: ChildProcess | undefined;
  let running: RunningLlama | undefined;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;

  function touchIdle() {
    clearTimeout(idleTimer);
    if (!child || idleMs <= 0) return;
    idleTimer = setTimeout(() => {
      void stop();
    }, idleMs);
    idleTimer.unref?.();
  }

  async function isInstalled() {
    const [hasBin, hasModel, hasMmproj] = await Promise.all([
      fileReady(binPath),
      fileReady(weightsPath),
      fileReady(projectorPath),
    ]);
    return hasBin && hasModel && hasMmproj;
  }

  async function install(onProgress?: (progress: RuntimeProgress) => void) {
    if (installing) return installing;
    installing = (async () => {
      if (!(await fileReady(binPath))) {
        const archivePath = path.join(
          userData,
          "semantic",
          "runtime",
          `llama-${llamaReleaseTag}.${asset.archive}`,
        );
        await downloadFile(asset.url, archivePath, "llama.cpp runtime", onProgress);
        await extractArchive(archivePath, runtimeDir, asset.archive);
        await fs.rm(archivePath, { force: true }).catch(() => {});
        if (process.platform !== "win32")
          await fs.chmod(binPath, 0o755).catch(() => {});
      }
      if (!(await fileReady(weightsPath))) {
        await downloadFile(
          hfResolve(modelFilename),
          weightsPath,
          "EmbeddingGemma 2 weights",
          onProgress,
        );
      }
      if (!(await fileReady(projectorPath))) {
        await downloadFile(
          hfResolve(mmprojFilename),
          projectorPath,
          "EmbeddingGemma 2 vision encoder",
          onProgress,
        );
      }
    })().finally(() => {
      installing = undefined;
    });
    return installing;
  }

  async function waitForReady(
    url: string,
    proc: ChildProcess,
    stderrLines: string[],
  ): Promise<RunningLlama> {
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      if (proc.exitCode !== null || proc.signalCode !== null) {
        const detail = stderrLines.slice(-6).join("\n").trim();
        throw new Error(
          `llama-server exited early (${proc.exitCode ?? proc.signalCode})${detail ? `: ${detail}` : "."}`,
        );
      }
      try {
        const health = await fetch(`${url}/health`);
        if (health.ok) {
          const props = (await (await fetch(`${url}/props`)).json()) as {
            media_marker?: string;
          };
          return { url, mediaMarker: props.media_marker || "<__media__>" };
        }
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error("Embedded llama-server took too long to start.");
  }

  async function ensureRunning(): Promise<RunningLlama> {
    if (running && child && child.exitCode === null) {
      touchIdle();
      return running;
    }
    if (starting) return starting;
    starting = (async () => {
      if (!(await isInstalled())) {
        throw new Error(
          "Semantic search model isn't downloaded yet. Run “Download semantic search model”.",
        );
      }
      const port = await freePort();
      const url = `http://127.0.0.1:${port}`;
      const args = [
        "--model",
        weightsPath,
        "--mmproj",
        projectorPath,
        "--embeddings",
        "--host",
        "127.0.0.1",
        "--port",
        String(port),
        "--ctx-size",
        "4096",
        "--batch-size",
        "2048",
        "--ubatch-size",
        "2048",
        "--parallel",
        "2",
        "-ngl",
        "99",
        "--log-disable",
      ];
      const proc = spawn(binPath, args, {
        cwd: path.dirname(binPath),
        stdio: ["ignore", "ignore", "pipe"],
      });
      const stderrLines: string[] = [];
      proc.stderr?.on("data", (chunk: Buffer) => {
        const text = chunk.toString("utf8").trim();
        if (text) stderrLines.push(text);
        if (stderrLines.length > 20) stderrLines.shift();
      });
      proc.once("exit", () => {
        if (child === proc) {
          child = undefined;
          running = undefined;
          clearTimeout(idleTimer);
        }
      });
      child = proc;
      try {
        running = await waitForReady(url, proc, stderrLines);
        touchIdle();
        return running;
      } catch (error) {
        await stop();
        throw error;
      }
    })().finally(() => {
      starting = undefined;
    });
    return starting;
  }

  async function stop() {
    clearTimeout(idleTimer);
    const proc = child;
    child = undefined;
    running = undefined;
    if (!proc || proc.exitCode !== null) return;
    await new Promise<void>((resolve) => {
      const killTimer = setTimeout(() => {
        try {
          proc.kill("SIGKILL");
        } catch {}
        resolve();
      }, 3000);
      killTimer.unref?.();
      proc.once("exit", () => {
        clearTimeout(killTimer);
        resolve();
      });
      try {
        proc.kill("SIGTERM");
      } catch {
        clearTimeout(killTimer);
        resolve();
      }
    });
  }

  return { model, isInstalled, install, ensureRunning, stop };
}
