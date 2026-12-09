import { useState } from "react";
import type { Ref } from "react";
import { ArrowUp, FileText, Plus, Square, X } from "lucide-react";
import { Button, buttonVariants } from "./button";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "./input-group";

import { FileInput, FileInputTrigger } from "@ui-sdk/react/file-input";
import { ModelPicker } from "./model-picker";
import {
  loadEffort,
  loadModel,
  type PromptEffort,
  type PromptModel,
} from "./models";
import { Alert, AlertDescription } from "./alert";

export type PromptAttachment =
  | { name: string; text: string }
  | { name: string; mediaType: string; data: string };
type AttachedFile = PromptAttachment & {
  id: string;
  preview?: string;
  size: number;
};

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
export type PromptSubmission = {
  text: string;
  attachments: PromptAttachment[];
  effort: PromptEffort;
  model?: PromptModel;
};

const maxFiles = 8;
const maxTextBytes = 256 * 1024;
const maxBinaryBytes = 10 * 1024 * 1024;
const imageTypes = ["image/png", "image/jpeg", "image/gif", "image/webp"];

function base64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

async function readAttachment(file: File): Promise<AttachedFile> {
  const id = crypto.randomUUID();
  const name = file.name || "pasted-image.png";
  const pdf = file.type === "application/pdf" || /\.pdf$/i.test(name);
  if (imageTypes.includes(file.type) || pdf) {
    if (file.size > maxBinaryBytes)
      throw new Error(`${name} is larger than 10 MB.`);
    const mediaType = pdf ? "application/pdf" : file.type;
    const data = base64(await file.arrayBuffer());
    return {
      id,
      name,
      size: file.size,
      mediaType,
      data,
      preview: pdf ? undefined : `data:${mediaType};base64,${data}`,
    };
  }
  if (file.size > maxTextBytes)
    throw new Error(`${name} is larger than 256 KB.`);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(
      await file.arrayBuffer(),
    );
  } catch {
    text = "\0";
  }
  if (text.includes("\0"))
    throw new Error(
      `${name} isn't supported. Attach text, code, images, or PDFs.`,
    );
  return { id, name, size: file.size, text };
}

export function PromptInput({
  inputRef,
  draft,
  onDraft,
  onSend,
  onStop,
  running,
  stopping,
  blocked,
}: {
  inputRef: Ref<HTMLTextAreaElement>;
  draft: string;
  onDraft: (value: string) => void;
  onSend: (submission: PromptSubmission) => void;
  onStop: () => void;
  running: boolean;
  stopping: boolean;
  blocked: boolean;
}) {
  const [pickedFiles, setPickedFiles] = useState<File[]>([]);
  const [attachments, setAttachments] = useState<AttachedFile[]>([]);
  const [effort, setEffort] = useState<PromptEffort>(loadEffort);
  const [model, setModel] = useState<PromptModel>(loadModel);
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const canSend = !running && !blocked && !reading && !!draft.trim();

  async function attach(files: File[]) {
    if (!files.length) return;
    if (files.length + attachments.length > maxFiles) {
      setError(`Attach up to ${maxFiles} files.`);
      return;
    }
    setReading(true);
    setError("");
    try {
      const loaded = await Promise.all(files.map(readAttachment));
      setAttachments((current) => [...current, ...loaded]);
    } catch (reason) {
      setError(String((reason as Error).message));
    } finally {
      setReading(false);
    }
  }

  return (
    <form
      className="composer"
      aria-label="Claude prompt"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canSend) return;
        onSend({
          text: draft,
          attachments: attachments.map(({ id, preview, size, ...file }) => file),
          effort,
          model,
        });
        setAttachments([]);
        setError("");
      }}
    >
      <InputGroup
        className="claude-composer"
        data-dragging={dragging || undefined}
        onDragOver={(event) => {
          if (running || !event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node))
            setDragging(false);
        }}
        onDrop={(event) => {
          setDragging(false);
          if (running || !event.dataTransfer.files.length) return;
          event.preventDefault();
          void attach([...event.dataTransfer.files]);
        }}
      >
        {attachments.length > 0 && (
          <ul className="prompt-attachments" aria-label="Attached files">
            {attachments.map(({ id, name, preview, size, ...file }) => (
              <li key={id} className="prompt-file" title={name}>
                {preview ? (
                  <img src={preview} alt={name} className="prompt-file-image" />
                ) : (
                  <div className="prompt-file-card">
                    {"text" in file ? (
                      <pre aria-hidden="true">{file.text.slice(0, 220)}</pre>
                    ) : (
                      <FileText size={22} aria-hidden="true" />
                    )}
                    <span className="prompt-file-name">{name}</span>
                    <span className="prompt-file-meta">
                      {"text" in file
                        ? (name.split(".").pop() || "text").toUpperCase()
                        : "PDF"}{" "}
                      · {formatSize(size)}
                    </span>
                  </div>
                )}
                <button
                  type="button"
                  className="prompt-file-remove"
                  aria-label={`Remove ${name}`}
                  onClick={() =>
                    setAttachments((current) =>
                      current.filter((attachment) => attachment.id !== id),
                    )
                  }
                >
                  <X size={11} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <InputGroupTextarea
          className="min-h-12 px-4 pt-3.5"
          ref={inputRef}
          aria-label="Prompt Claude"
          placeholder="Reply"
          value={draft}
          onValueChange={onDraft}
          onPaste={(event) => {
            const files = [...event.clipboardData.files];
            if (!files.length || running) return;
            event.preventDefault();
            void attach(files);
          }}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        {error && (
          <Alert variant="destructive" className="w-auto self-stretch mx-2">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <InputGroupAddon align="block-end" className="gap-1.5">
          <FileInput
            aria-label="Prompt attachments"
            multiple
            value={pickedFiles}
            disabled={running || reading || attachments.length >= maxFiles}
            onReject={() => setError("That file can't be attached.")}
            onValueChange={(files, details) => {
              if (details.rejected.length) {
                details.cancel();
                return;
              }
              setPickedFiles(files);
              void attach(files).finally(() => setPickedFiles([]));
            }}
          >
            <FileInputTrigger
              className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
              title="Attach files, images, or PDFs"
              aria-label="Attach files"
            >
              <Plus size={17} />
            </FileInputTrigger>
          </FileInput>
          <ModelPicker
            model={model}
            effort={effort}
            disabled={running}
            onModel={setModel}
            onEffort={setEffort}
          />
          {running ? (
            <Button
              type="button"
              size="icon-sm"
              variant="secondary"
              className="claude-composer-action"
              aria-label="Stop request"
              title="Stop request"
              onClick={onStop}
              disabled={stopping}
            >
              <Square size={14} aria-hidden="true" />
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon-sm"
              className="claude-composer-action"
              aria-label="Send to Claude"
              title="Send to Claude · Enter"
              disabled={!canSend}
            >
              <ArrowUp size={17} />
            </Button>
          )}
        </InputGroupAddon>
      </InputGroup>
    </form>
  );
}
