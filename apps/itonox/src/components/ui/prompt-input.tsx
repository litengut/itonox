import { useState } from "react";
import type { Ref } from "react";
import {
  ArrowUp,
  ChevronDown,
  FileText,
  Paperclip,
  Square,
  X,
} from "lucide-react";
import { Button, buttonVariants } from "./button";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "./input-group";

import { FileInput, FileInputTrigger } from "@ui-sdk/react/file-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { Badge } from "./badge";
import { Alert, AlertDescription } from "./alert";

export type PromptAttachment = { name: string; text: string };
type AttachedFile = PromptAttachment & { id: string };
export type PromptEffort = "" | "low" | "medium" | "high";
export type PromptSubmission = {
  text: string;
  attachments: PromptAttachment[];
  effort: PromptEffort;
};

type EffortOption = Exclude<PromptEffort, ""> | "default";

const effortOptions: { value: EffortOption; label: string }[] = [
  { value: "default", label: "Default effort" },
  { value: "low", label: "Low effort" },
  { value: "medium", label: "Medium effort" },
  { value: "high", label: "High effort" },
];

const maxFiles = 4;
const maxFileBytes = 32 * 1024;
const fileExtensions = /\.(txt|md|csv|tsv|json|log|tex)$/i;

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
  const [effort, setEffort] = useState<PromptEffort>("");
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const canSend = !running && !blocked && !reading && !!draft.trim();

  async function attach(files: File[]) {
    if (!files.length) return;
    if (files.length + attachments.length > maxFiles) {
      setError("Attach up to four files.");
      return;
    }
    setReading(true);
    setError("");
    try {
      const loaded = await Promise.all(
        files.map(async (file) => {
          if (!fileExtensions.test(file.name) || file.size > maxFileBytes) {
            throw new Error("Choose text files of 32 KB or less.");
          }
          const text = new TextDecoder("utf-8", { fatal: true }).decode(
            await file.arrayBuffer(),
          );
          if (text.includes("\0")) throw new Error("Choose UTF-8 text files.");
          return { id: crypto.randomUUID(), name: file.name, text };
        }),
      );
      setAttachments((current) => [...current, ...loaded]);
    } catch (reason) {
      setError(
        reason instanceof TypeError
          ? "Choose UTF-8 text files."
          : String((reason as Error).message),
      );
    } finally {
      setReading(false);
    }
  }

  return (
    <form
      className="composer"
      aria-label="Codex prompt"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canSend) return;
        onSend({
          text: draft,
          attachments: attachments.map(({ name, text }) => ({ name, text })),
          effort,
        });
        setAttachments([]);
        setError("");
      }}
    >
      <InputGroup className="codex-composer">
        {attachments.length > 0 && (
          <ul className="prompt-attachments" aria-label="Attached files">
            {attachments.map(({ id, name }) => (
              <li key={id}>
                <Badge variant="outline" className="max-w-full">
                  <FileText size={13} aria-hidden="true" />
                  <span title={name}>{name}</span>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Remove ${name}`}
                    onClick={() =>
                      setAttachments((current) =>
                        current.filter((attachment) => attachment.id !== id),
                      )
                    }
                  >
                    <X size={12} />
                  </Button>
                </Badge>
              </li>
            ))}
          </ul>
        )}
        <InputGroupTextarea
          className="min-h-16 px-3 pt-3"
          ref={inputRef}
          aria-label="Prompt Codex"
          placeholder="Ask about this note…"
          value={draft}
          onValueChange={onDraft}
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
            accept=".txt,.md,.csv,.tsv,.json,.log,.tex"
            value={pickedFiles}
            disabled={running || reading || attachments.length >= maxFiles}
            onReject={() => setError("Choose text files of 32 KB or less.")}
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
              title="Attach text files"
              aria-label="Attach text files"
            >
              <Paperclip size={15} />
            </FileInputTrigger>
          </FileInput>
          <Select<EffortOption>
            items={effortOptions}
            value={effort || "default"}
            disabled={running}
            onValueChange={(value) => {
              if (value) setEffort(value === "default" ? "" : value);
            }}
          >
            <SelectTrigger
              aria-label="Reasoning effort"
              className="effort-trigger"
            >
              <SelectValue />
              <ChevronDown size={16} aria-hidden="true" />
            </SelectTrigger>
            <SelectContent className="effort-options">
              {effortOptions.map(({ value, label }) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {running ? (
            <Button
              type="button"
              size="icon-sm"
              variant="secondary"
              className="codex-composer-action"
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
              className="codex-composer-action"
              aria-label="Send to Codex"
              title="Send to Codex · Enter"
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
