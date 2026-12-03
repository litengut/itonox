import { useRef, useState } from "react";
import type { Ref } from "react";
import { ArrowUp, FileText, Paperclip, Square, X } from "lucide-react";
import { Button } from "./button";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "./input-group";

import { NativeSelect, NativeSelectOption } from "./native-select";
import { Badge } from "./badge";
import { Alert, AlertDescription } from "./alert";

export type PromptAttachment = { name: string; text: string };
export type PromptEffort = "" | "low" | "medium" | "high";
export type PromptSubmission = {
  text: string;
  attachments: PromptAttachment[];
  effort: PromptEffort;
};

const maxFiles = 4;
const maxFileBytes = 32 * 1024;
const fileExtensions = /\.(txt|md|csv|tsv|json|log|tex)$/i;

// shadcn Prompt Input composition using the app's Input Group and buttons.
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
  const picker = useRef<HTMLInputElement>(null);
  const [attachments, setAttachments] = useState<PromptAttachment[]>([]);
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
          return { name: file.name, text };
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
        onSend({ text: draft, attachments, effort });
        setAttachments([]);
        setError("");
      }}
    >
      <InputGroup>
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          accept=".txt,.md,.csv,.tsv,.json,.log,.tex"
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            void attach(files);
          }}
        />
        {attachments.length > 0 && (
          <ul className="prompt-attachments" aria-label="Attached files">
            {attachments.map(({ name }, index) => (
              <li key={index}>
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
                        current.filter((_, position) => position !== index),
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
          className="min-h-12"
          ref={inputRef}
          aria-label="Prompt Codex"
          placeholder="Ask about this note…"
          value={draft}
          onChange={(event) => onDraft(event.target.value)}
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
        <InputGroupAddon align="block-end">
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            title="Attach text files"
            aria-label="Attach text files"
            disabled={running || reading || attachments.length >= maxFiles}
            onClick={() => picker.current?.click()}
          >
            <Paperclip size={15} />
          </Button>
          <NativeSelect
            size="sm"
            className="ml-auto"
            aria-label="Reasoning effort"
            value={effort}
            disabled={running}
            onChange={(event) => setEffort(event.target.value as PromptEffort)}
          >
            <NativeSelectOption value="">Default effort</NativeSelectOption>
            <NativeSelectOption value="low">Low effort</NativeSelectOption>
            <NativeSelectOption value="medium">
              Medium effort
            </NativeSelectOption>
            <NativeSelectOption value="high">High effort</NativeSelectOption>
          </NativeSelect>
          {running ? (
            <Button
              type="button"
              size="icon-sm"
              variant="secondary"
              aria-label="Stop request"
              title="Stop request"
              onClick={onStop}
              disabled={stopping}
            >
              <Square size={14} />
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon-sm"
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
