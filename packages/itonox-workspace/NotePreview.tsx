/** @jsxImportSource @solidjs/web */
import type { JSX } from "@solidjs/web";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@ui-sdk/solid/hover-card";
import { ExternalLink, FileText } from "lucide";
import { For, Show } from "solid-js";
import { usePreviewApp } from "@itonox/core/context";
import { hasDrawing } from "@itonox/canvas/data";
import {
  isKind,
  kindLabel,
  notePreview,
  noteTitle,
  specOf,
} from "@itonox/core/notes";
import { noteDescription } from "@itonox/agent/aiIndex";
import { readTags } from "@itonox/query/tags";
import { DrawingPreview } from "@itonox/canvas/DrawingPreview";
import { Button } from "@itonox/ui/Button";
import { cn } from "@itonox/ui/cn";
import { isDragActive } from "@itonox/ui/DragDrop";
import { Icon } from "@itonox/ui/Icon";
import { Markdown } from "@itonox/ui/Markdown";
import { popupSurface } from "@itonox/ui/styles";

/**
 * A rich preview card for a note by ID: canvas thumbnail, rendered Markdown
 * excerpt, or interactive note summary, plus title, tags, and an Open button.
 */
export function NotePreviewCard(props: {
  noteId: string;
  class?: string;
  onOpen?: () => void;
}) {
  const app = usePreviewApp();
  const note = () => app.notesById().get(props.noteId);

  return (
    <Show
      when={note()}
      fallback={
        <div class={cn("p-3 text-xs text-fg-muted", props.class)}>
          Note not found.
        </div>
      }
    >
      {(current) => {
        const description = () => noteDescription(current());
        const snippet = () => notePreview(current());
        const canvasNote = () => {
          const n = current();
          return isKind(n, "canvas") && hasDrawing(n) ? n : undefined;
        };
        const markdownText = () => {
          const n = current();
          return isKind(n, "markdown") && n.text.trim() ? n.text : undefined;
        };
        const open = () => {
          app.open(current().id, undefined, true);
          props.onOpen?.();
        };

        return (
          <div class={cn("flex flex-col text-surface-fg", props.class)}>
            <Show when={canvasNote()}>
              {(canvas) => (
                <div class="h-36 w-full overflow-hidden border-b border-border bg-surface-2">
                  <DrawingPreview
                    elements={canvas().elements}
                    files={canvas().files}
                    dark={app.appearance() === "dark"}
                  />
                </div>
              )}
            </Show>

            <div class="flex flex-col gap-2 p-3">
              <div class="flex items-start gap-2">
                <span class="mt-0.5 flex-none text-fg-muted">
                  <Icon icon={specOf(current())?.icon ?? FileText} size={14} />
                </span>
                <div class="min-w-0 flex-1">
                  <div class="truncate text-[13px] font-semibold leading-snug">
                    {noteTitle(current()) || "Untitled"}
                  </div>
                  <div class="text-[11px] text-fg-faint">
                    {kindLabel(String(current().properties.kind ?? ""))}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Open note"
                  title="Open note"
                  onClick={(event) => {
                    event.stopPropagation();
                    open();
                  }}
                >
                  <Icon icon={ExternalLink} size={13} />
                </Button>
              </div>

              <Show
                when={markdownText()}
                fallback={
                  <Show when={description() || snippet()}>
                    <p class="m-0 line-clamp-4 text-[12px] leading-relaxed text-fg-muted">
                      {description() || snippet()}
                    </p>
                  </Show>
                }
              >
                {(text) => (
                  <div class="relative max-h-40 overflow-hidden text-[12px] leading-relaxed text-fg-muted">
                    <Markdown text={text().slice(0, 1200)} />
                    <div class="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-surface to-transparent" />
                  </div>
                )}
              </Show>

              <Show when={readTags(current()).length}>
                <div class="flex flex-wrap gap-1 pt-0.5">
                  <For each={readTags(current()).slice(0, 6)}>
                    {(tag) => (
                      <span class="rounded-full bg-field px-2 py-0.5 text-[11px] text-fg-muted">
                        #{tag}
                      </span>
                    )}
                  </For>
                  <Show when={readTags(current()).length > 6}>
                    <span class="px-1 text-[11px] text-fg-faint">
                      +{readTags(current()).length - 6}
                    </span>
                  </Show>
                </div>
              </Show>
            </div>
          </div>
        );
      }}
    </Show>
  );
}

/**
 * Wraps any element representing a note and displays a rich hover preview card
 * when the user pauses their pointer or keyboard focus on it.
 */
export function NotePreview(props: {
  noteId: string;
  children: JSX.Element;
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  delay?: number;
  closeDelay?: number;
  disabled?: boolean;
  class?: string;
  contentClass?: string;
}) {
  return (
    <HoverCard
      delay={props.delay ?? 300}
      closeDelay={props.closeDelay ?? 150}
      disabled={props.disabled || isDragActive()}
    >
      <HoverCardTrigger
        render={(part) => (
          <div {...part} class={cn("block", props.class)}>
            {props.children}
          </div>
        )}
      />
      <HoverCardContent
        side={props.side ?? "right"}
        align={props.align ?? "start"}
        sideOffset={8}
        collisionPadding={12}
        class={cn(
          popupSurface,
          "w-80 overflow-hidden p-0 transition-opacity duration-120 data-starting-style:opacity-0 data-ending-style:opacity-0",
          props.contentClass,
        )}
      >
        <NotePreviewCard noteId={props.noteId} />
      </HoverCardContent>
    </HoverCard>
  );
}
