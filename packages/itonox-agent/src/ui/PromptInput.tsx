/** @jsxImportSource @solidjs/web */
import { createSignal, For, Show } from "solid-js";
import { Textarea } from "@ui-sdk/solid/textarea";
import { FileInput, FileInputTrigger } from "@ui-sdk/solid/file-input";
import { ArrowUp, FileText, Paperclip, Square, X } from "lucide";
import { Icon } from "@itonox/ui/Icon";
import { Button, buttonClass } from "@itonox/ui/Button";
import {
  modelProvider,
  providerMeta,
  type PromptEffort,
  type PromptModel,
} from "@itonox/ai/models";
import { loadEffort, loadModel } from "./modelSettings";
import type { PromptAttachment, PromptSubmission } from "./types";
import { ModelPicker } from "./ModelPicker";
import "./claude.css";
import { cn } from "@itonox/ui/cn";
import { alert } from "@itonox/ui/styles";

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
      class="composer m-0"
      aria-label={`${providerLabel()} prompt`}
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
        class="flex flex-col gap-1.5 rounded-[16px] bg-surface-2/80 pt-3 pr-2.5 pb-2 pl-3 shadow-[inset_0_0_0_1px_var(--border),0_14px_32px_-18px_rgb(0_0_0/55%)] backdrop-blur-[16px] backdrop-saturate-[1.4] [transition:background_160ms,box-shadow_200ms,translate_240ms_var(--ease-spring)] focus-within:shadow-[inset_0_0_0_1px_color-mix(in_oklch,var(--accent)_45%,var(--border)),0_14px_32px_-18px_rgb(0_0_0/55%)] data-[dragging=true]:bg-accent-soft data-[dragging=true]:shadow-[0_0_0_1.5px_var(--accent)]"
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
          <ul
            class="flex gap-1.5 overflow-x-auto px-0.5 pt-0.5 pb-1"
            aria-label="Attached files">
            <For each={attachments()}>
              {(file) => (
                <li class="group/file relative flex-none" title={file.name}>
                  <Show
                    when={file.preview}
                    fallback={
                      <div class="box-border flex h-[58px] w-28 flex-col gap-0.5 overflow-hidden rounded-md bg-surface px-[9px] py-[7px] text-surface-muted shadow-[0_0_0_0.5px_var(--border)]">
                        <Show
                          when={"text" in file}
                          fallback={<Icon icon={FileText} size={20} />}
                        >
                          <pre
                            class="min-h-0 flex-1 overflow-hidden font-mono text-[9px] leading-[1.3] opacity-70"
                            aria-hidden="true"
                          >
                            {"text" in file ? file.text.slice(0, 220) : ""}
                          </pre>
                        </Show>
                        <span class="truncate text-[11.5px] font-medium text-surface-fg">{file.name}</span>
                        <span class="text-[10.5px]">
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
                      class="block size-[58px] rounded-md object-cover shadow-[0_0_0_0.5px_var(--border)]"
                    />
                  </Show>
                  <button
                    type="button"
                    class="absolute -top-[5px] -right-[5px] grid size-[17px] cursor-default place-items-center rounded-full bg-surface-fg text-surface opacity-0 transition-opacity duration-120 group-hover/file:opacity-100 focus-visible:opacity-100"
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
          class="box-border max-h-[40vh] min-h-11 w-full resize-none rounded-md bg-transparent px-1 py-0.5 leading-[1.5] text-surface-fg outline-none placeholder:text-surface-muted/80 group-data-full/panel:min-h-14 group-data-full/panel:text-[15px]"
          ref={(element: HTMLTextAreaElement) => props.inputRef?.(element)}
          aria-label={`Prompt ${providerLabel()}`}
          placeholder="Ask about your notes or describe a change…"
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
          <div class={cn(alert("danger"), "mx-0.5")} role="alert">
            {error()}
          </div>
        </Show>
        <div class="flex items-center gap-1">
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
          <span class="flex-1" />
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
                class="rounded-full"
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
              class="rounded-full"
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
