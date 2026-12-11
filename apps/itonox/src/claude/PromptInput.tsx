/** @jsxImportSource @solidjs/web */
import { createSignal, For, Show } from "solid-js";
import { Textarea } from "@ui-sdk/solid/textarea";
import { FileInput, FileInputTrigger } from "@ui-sdk/solid/file-input";
import { ArrowUp, FileText, Paperclip, Square, X } from "lucide";
import { Icon } from "../ui/Icon";
import { Button, buttonClass } from "../ui/Button";
import {
  loadEffort,
  loadModel,
  modelProvider,
  providerMeta,
  type PromptEffort,
  type PromptModel,
} from "../ui/models";
import type { PromptAttachment, PromptSubmission } from "../app/types";
import { ModelPicker } from "./ModelPicker";
import "./claude.css";

type AttachedFile = PromptAttachment & {
  id: string;
  preview?: string;
  size: number;
};

const maxFiles = 8;
const maxTextBytes = 256 * 1024;
const maxBinaryBytes = 10 * 1024 * 1024;
const imageTypes = ["image/png", "image/jpeg", "image/gif", "image/webp"];

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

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

/** The Claude composer: textarea, attachments, model picker, send/stop. */
export function PromptInput(props: {
  inputRef?: (element: HTMLTextAreaElement) => void;
  draft: string;
  onDraft: (value: string) => void;
  onSend: (submission: PromptSubmission) => void;
  onStop: () => void;
  running: boolean;
  stopping: boolean;
  blocked: boolean;
  /** Overrides the default "Reply to …" placeholder. */
  placeholder?: string;
}) {
  const [pickedFiles, setPickedFiles] = createSignal<File[]>([]);
  const [attachments, setAttachments] = createSignal<AttachedFile[]>([]);
  const [effort, setEffort] = createSignal<PromptEffort>(loadEffort());
  const [model, setModel] = createSignal<PromptModel>(loadModel());
  const [reading, setReading] = createSignal(false);
  const [dragging, setDragging] = createSignal(false);
  const [error, setError] = createSignal("");

  const providerLabel = () => providerMeta[modelProvider(model())].label;
  const canSend = () =>
    !props.running && !props.blocked && !reading() && !!props.draft.trim();

  async function attach(files: File[]) {
    if (!files.length) return;
    if (files.length + attachments().length > maxFiles) {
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
      class="composer"
      aria-label="Claude prompt"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canSend()) return;
        props.onSend({
          text: props.draft,
          attachments: attachments().map(
            ({ id, preview, size, ...file }) => file as PromptAttachment,
          ),
          effort: effort(),
          model: model(),
        });
        setAttachments([]);
        setError("");
      }}
    >
      <div
        class="claude-composer"
        data-dragging={dragging() ? "true" : undefined}
        onDragOver={(event) => {
          if (props.running || !event.dataTransfer?.types.includes("Files"))
            return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null))
            setDragging(false);
        }}
        onDrop={(event) => {
          setDragging(false);
          if (props.running || !event.dataTransfer?.files.length) return;
          event.preventDefault();
          void attach([...event.dataTransfer.files]);
        }}
      >
        <Show when={attachments().length}>
          <ul class="prompt-attachments" aria-label="Attached files">
            <For each={attachments()}>
              {(file) => (
                <li class="prompt-file" title={file.name}>
                  <Show
                    when={file.preview}
                    fallback={
                      <div class="prompt-file-card">
                        <Show
                          when={"text" in file}
                          fallback={<Icon icon={FileText} size={20} />}
                        >
                          <pre aria-hidden="true">
                            {"text" in file ? file.text.slice(0, 220) : ""}
                          </pre>
                        </Show>
                        <span class="prompt-file-name">{file.name}</span>
                        <span class="prompt-file-meta">
                          {"text" in file
                            ? (file.name.split(".").pop() || "text").toUpperCase()
                            : "PDF"}{" "}
                          · {formatSize(file.size)}
                        </span>
                      </div>
                    }
                  >
                    <img
                      src={file.preview}
                      alt={file.name}
                      class="prompt-file-image"
                    />
                  </Show>
                  <button
                    type="button"
                    class="prompt-file-remove"
                    aria-label={`Remove ${file.name}`}
                    onClick={() =>
                      setAttachments((current) =>
                        current.filter((item) => item.id !== file.id),
                      )
                    }
                  >
                    <Icon icon={X} size={11} />
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <Textarea
          class="claude-textarea"
          ref={(element: HTMLTextAreaElement) => props.inputRef?.(element)}
          aria-label={`Prompt ${providerLabel()}`}
          placeholder={props.placeholder ?? `Reply to ${providerLabel()}…`}
          rows={1}
          autoResize
          submitShortcut="enter"
          value={props.draft}
          onValueChange={(value: string) => props.onDraft(value)}
          onPaste={(event: ClipboardEvent) => {
            const files = [...(event.clipboardData?.files ?? [])];
            if (!files.length || props.running) return;
            event.preventDefault();
            void attach(files);
          }}
        />
        <Show when={error()}>
          <div class="alert alert-danger claude-composer-error" role="alert">
            {error()}
          </div>
        </Show>
        <div class="claude-composer-bar">
          <FileInput
            aria-label="Prompt attachments"
            multiple
            value={pickedFiles()}
            disabled={
              props.running || reading() || attachments().length >= maxFiles
            }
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
              class={buttonClass("ghost", "icon-sm")}
              title="Attach files, images, or PDFs"
              aria-label="Attach files"
            >
              <Icon icon={Paperclip} size={15} />
            </FileInputTrigger>
          </FileInput>
          <span class="claude-composer-spacer" />
          <ModelPicker
            model={model()}
            effort={effort()}
            disabled={props.running}
            onModel={setModel}
            onEffort={setEffort}
          />
          <Show
            when={props.running}
            fallback={
              <Button
                type="submit"
                variant="primary"
                size="icon-sm"
                class="claude-send"
                aria-label={`Send to ${providerLabel()}`}
                title={`Send to ${providerLabel()} · Enter`}
                disabled={!canSend()}
              >
                <Icon icon={ArrowUp} size={16} />
              </Button>
            }
          >
            <Button
              type="button"
              variant="secondary"
              size="icon-sm"
              class="claude-send"
              aria-label="Stop request"
              title="Stop request"
              onClick={props.onStop}
              disabled={props.stopping}
            >
              <Icon icon={Square} size={13} />
            </Button>
          </Show>
        </div>
      </div>
    </form>
  );
}
