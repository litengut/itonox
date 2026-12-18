import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { augmentedEnv, resolveBinary } from "@itonox/ai/runner";
import type { LocalToolsStatus, TranscriptionBackend } from "../types";
import { listOllamaModels } from "@itonox/ai/ollama";

const execFileAsync = promisify(execFile);

function hasBinary(name: string): boolean {
  const resolved = resolveBinary(name);
  if (path.isAbsolute(resolved)) return existsSync(resolved);
  return false;
}

export async function detectLocalTools(ollamaUrl: string): Promise<LocalToolsStatus> {
  const ollama = await listOllamaModels(ollamaUrl);
  return {
    ffmpeg: hasBinary("ffmpeg"),
    whisperCli: hasBinary("whisper-cli") || hasBinary("whisper") || hasBinary("mlx_whisper"),
    uv: hasBinary("uv") && hasBinary("uvx"),
    swift: process.platform === "darwin" && hasBinary("swift"),
    ollamaReachable: ollama.reachable,
    ollamaModels: ollama.models,
  };
}

export type EphemeralMediaResult = {
  framesBase64: string[];
  transcript: string;
};

/**
 * Download an Instagram video or cover images to `os.tmpdir()`, extract
 * keyframes + local audio transcript, and immediately delete every temp file.
 * Zero `.mp4` files are ever persisted to disk.
 */
export async function extractEphemeralMedia(options: {
  videoUrl?: string;
  imageUrls: string[];
  fetcher: (url: string) => Promise<Response>;
  needFrames: boolean;
  transcription: TranscriptionBackend;
  signal: AbortSignal;
  onPhase?: (phase: "extracting" | "transcribing") => void;
}): Promise<EphemeralMediaResult> {
  const workDir = path.join(os.tmpdir(), `nox-ig-${randomUUID()}`);
  await fs.mkdir(workDir, { recursive: true, mode: 0o700 });
  const framesBase64: string[] = [];
  let transcript = "";

  try {
    if (options.videoUrl && hasBinary("ffmpeg")) {
      options.onPhase?.("extracting");
      try {
        const videoPath = path.join(workDir, "video.mp4");
        const response = await options.fetcher(options.videoUrl);
        if (response.ok) {
          const bytes = Buffer.from(await response.arrayBuffer());
          await fs.writeFile(videoPath, bytes);

          if (options.needFrames) {
            const extracted = await extractKeyframesWithFfmpeg(videoPath, workDir, options.signal);
            framesBase64.push(...extracted);
          }

          if (options.transcription !== "off") {
            const wavPath = path.join(workDir, "audio.wav");
            const hasAudio = await extractAudioWavWithFfmpeg(videoPath, wavPath, options.signal);
            if (hasAudio) {
              options.onPhase?.("transcribing");
              transcript = await transcribeAudioLocal(
                wavPath,
                workDir,
                options.transcription,
                options.signal,
              );
            }
          }
        }
      } catch {
        // Fall back to cover/carousel images + caption if video download fails.
      }
    }

    // Fallback or photo/carousel posts: fetch up to 4 cover/carousel images in memory.
    if (options.needFrames && !framesBase64.length && options.imageUrls.length) {
      for (const imgUrl of options.imageUrls.slice(0, 4)) {
        if (options.signal.aborted) break;
        try {
          const resp = await options.fetcher(imgUrl);
          if (!resp.ok) continue;
          const buf = Buffer.from(await resp.arrayBuffer());
          if (buf.byteLength > 0 && buf.byteLength <= 8 * 1024 * 1024) {
            framesBase64.push(buf.toString("base64"));
          }
        } catch {
          // Skip individual failed carousel image.
        }
      }
    }

    return { framesBase64, transcript };
  } finally {
    // Always remove temp video, audio, and keyframe files immediately.
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function extractKeyframesWithFfmpeg(
  videoPath: string,
  workDir: string,
  signal: AbortSignal,
): Promise<string[]> {
  const ffmpeg = resolveBinary("ffmpeg");
  const outPattern = path.join(workDir, "frame-%02d.jpg");
  try {
    // Sample up to 5 frames scaled to max 768px width for fast local/cloud vision.
    await execFileAsync(
      ffmpeg,
      [
        "-y",
        "-i",
        videoPath,
        "-vf",
        "fps=1/4,scale='min(768,iw)':-2",
        "-vframes",
        "5",
        "-q:v",
        "4",
        outPattern,
      ],
      { env: augmentedEnv(), signal, timeout: 30_000 },
    );
  } catch {
    // Very short videos (< 4s) may produce 0 frames with fps=1/4; grab the first frame.
    try {
      await execFileAsync(
        ffmpeg,
        [
          "-y",
          "-i",
          videoPath,
          "-vf",
          "scale='min(768,iw)':-2",
          "-vframes",
          "1",
          "-q:v",
          "4",
          path.join(workDir, "frame-01.jpg"),
        ],
        { env: augmentedEnv(), signal, timeout: 15_000 },
      );
    } catch {
      return [];
    }
  }

  const files = (await fs.readdir(workDir))
    .filter((name) => /^frame-\d+\.jpg$/.test(name))
    .sort()
    .slice(0, 5);

  const frames: string[] = [];
  for (const file of files) {
    const buf = await fs.readFile(path.join(workDir, file));
    if (buf.byteLength > 0) frames.push(buf.toString("base64"));
  }
  return frames;
}

async function extractAudioWavWithFfmpeg(
  videoPath: string,
  wavPath: string,
  signal: AbortSignal,
): Promise<boolean> {
  const ffmpeg = resolveBinary("ffmpeg");
  try {
    await execFileAsync(
      ffmpeg,
      [
        "-y",
        "-i",
        videoPath,
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-f",
        "wav",
        wavPath,
      ],
      { env: augmentedEnv(), signal, timeout: 30_000 },
    );
    const stat = await fs.stat(wavPath);
    return stat.size > 1000;
  } catch {
    return false;
  }
}

async function transcribeAudioLocal(
  wavPath: string,
  workDir: string,
  backend: TranscriptionBackend,
  signal: AbortSignal,
): Promise<string> {
  if (backend === "off") return "";

  const order: Array<Exclude<TranscriptionBackend, "auto" | "off">> =
    backend === "auto"
      ? ["whisper-cli", "mlx-whisper", "macos-speech"]
      : [backend];

  for (const candidate of order) {
    if (signal.aborted) return "";
    try {
      if (candidate === "whisper-cli") {
        const text = await runWhisperCli(wavPath, workDir, signal);
        if (text) return text;
      } else if (candidate === "mlx-whisper") {
        const text = await runMlxWhisper(wavPath, workDir, signal);
        if (text) return text;
      } else if (candidate === "macos-speech") {
        const text = await runMacOsSpeech(wavPath, workDir, signal);
        if (text) return text;
      }
    } catch {
      // Try next backend in auto mode.
    }
  }
  return "";
}

async function runWhisperCli(
  wavPath: string,
  workDir: string,
  signal: AbortSignal,
): Promise<string> {
  if (hasBinary("mlx_whisper")) {
    const outDir = path.join(workDir, "whisper-out");
    await fs.mkdir(outDir, { recursive: true });
    await execFileAsync(
      resolveBinary("mlx_whisper"),
      [
        wavPath,
        "--model",
        "mlx-community/whisper-base-mlx",
        "--output-format",
        "txt",
        "--output-dir",
        outDir,
      ],
      { env: augmentedEnv(), signal, timeout: 120_000 },
    );
    const txtPath = path.join(outDir, "audio.txt");
    if (existsSync(txtPath)) {
      return (await fs.readFile(txtPath, "utf8")).trim();
    }
  }

  if (hasBinary("whisper")) {
    const outDir = path.join(workDir, "whisper-out");
    await fs.mkdir(outDir, { recursive: true });
    await execFileAsync(
      resolveBinary("whisper"),
      [wavPath, "--model", "base", "--output_format", "txt", "--output_dir", outDir],
      { env: augmentedEnv(), signal, timeout: 120_000 },
    );
    const txtPath = path.join(outDir, "audio.txt");
    if (existsSync(txtPath)) {
      return (await fs.readFile(txtPath, "utf8")).trim();
    }
  }

  return "";
}

async function runMlxWhisper(
  wavPath: string,
  workDir: string,
  signal: AbortSignal,
): Promise<string> {
  if (!hasBinary("uvx")) return "";
  const outDir = path.join(workDir, "mlx-out");
  await fs.mkdir(outDir, { recursive: true });
  await execFileAsync(
    resolveBinary("uvx"),
    [
      "--from",
      "mlx-whisper",
      "mlx_whisper",
      wavPath,
      "--model",
      "mlx-community/whisper-base-mlx",
      "--output-format",
      "txt",
      "--output-dir",
      outDir,
    ],
    { env: augmentedEnv(), signal, timeout: 180_000 },
  );
  const txtPath = path.join(outDir, "audio.txt");
  if (!existsSync(txtPath)) return "";
  return (await fs.readFile(txtPath, "utf8")).trim();
}

const macOsSpeechSwift = `
import Foundation
import Speech

guard CommandLine.arguments.count > 1 else { exit(1) }
let url = URL(fileURLWithPath: CommandLine.arguments[1])
let sem = DispatchSemaphore(value: 0)
var output = ""

SFSpeechRecognizer.requestAuthorization { status in
  guard status == .authorized, let recognizer = SFSpeechRecognizer(), recognizer.isAvailable else {
    sem.signal()
    return
  }
  let request = SFSpeechURLRecognitionRequest(url: url)
  request.shouldReportPartialResults = false
  if #available(macOS 13, *) {
    request.requiresOnDeviceRecognition = true
  }
  recognizer.recognitionTask(with: request) { result, error in
    if let result = result, result.isFinal {
      output = result.bestTranscription.formattedString
      sem.signal()
    } else if error != nil {
      sem.signal()
    }
  }
}
_ = sem.wait(timeout: .now() + 60)
print(output)
`;

async function runMacOsSpeech(
  wavPath: string,
  workDir: string,
  signal: AbortSignal,
): Promise<string> {
  if (process.platform !== "darwin" || !hasBinary("swift")) return "";
  const scriptPath = path.join(workDir, "transcribe.swift");
  await fs.writeFile(scriptPath, macOsSpeechSwift, "utf8");
  const { stdout } = await execFileAsync(
    resolveBinary("swift"),
    [scriptPath, wavPath],
    { env: augmentedEnv(), signal, timeout: 70_000 },
  );
  return stdout.trim();
}
