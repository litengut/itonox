/** @jsxImportSource @solidjs/web */
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { Textarea } from "@ui-sdk/solid/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@ui-sdk/solid/tooltip";
import { Sparkles } from "lucide";
import { Show } from "solid-js";
import { OneNoteConflictBanner } from "../../onenote/OneNoteUI";
import { useApp } from "../app/context";
import { Canvas } from "../canvas/Canvas";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { shortcutLabel } from "../ui/Kbd";
import { Markdown } from "../ui/Markdown";
import "./views.css";

function MarkdownNote(props: { id: string }) {
  const app = useApp();
  const id = props.id;
  const note = () => app.notesById().get(id);
  return (
    <>
      <div class="markdown-toolbar">
        <span class="markdown-toolbar-title">{note()?.title || "Untitled"}</span>
        <SegmentedControl
          class="markdown-mode"
          aria-label="Markdown mode"
          value={app.markdownPreview() ? "preview" : "edit"}
          onValueChange={(value: string | null) =>
            app.setMarkdownPreview(value === "preview")
          }
        >
          <SegmentedControlIndicator />
          <SegmentedControlItem value="edit">Edit</SegmentedControlItem>
          <SegmentedControlItem value="preview">Preview</SegmentedControlItem>
        </SegmentedControl>
        <Tooltip>
          <TooltipTrigger
            render={(part) => (
              <Button
                {...part}
                variant="ghost"
                size="icon"
                aria-label="Claude"
                aria-pressed={app.showClaude() ? "true" : "false"}
                onClick={() => app.setShowClaude(!app.showClaude())}
              >
                <Icon icon={Sparkles} size={15} />
              </Button>
            )}
          />
          <TooltipContent>Claude ({shortcutLabel("Shift+J")})</TooltipContent>
        </Tooltip>
      </div>
      <Show
        when={app.markdownPreview()}
        fallback={
          <div class="markdown-scroll scroll-on-move">
            <Textarea
              class="markdown-editor"
              aria-label="Markdown source"
              placeholder="Start writing…"
              autoResize
              value={note()?.markdown ?? ""}
              onValueChange={(markdown: string) => {
                app.update(id, (item) =>
                  item.markdown === markdown
                    ? item
                    : { ...item, markdown, updated: Date.now() },
                );
              }}
            />
          </div>
        }
      >
        <div class="markdown-scroll scroll-on-move">
          <article class="markdown-article">
            <Markdown text={note()?.markdown ?? ""} />
          </article>
        </div>
      </Show>
    </>
  );
}

/** The open note: the canvas island, or a Markdown editor/preview. */
export function NoteView() {
  const app = useApp();
  return (
    // Keyed on the note id: switching notes remounts the whole view.
    <Show when={app.activeNote()?.id} keyed>
      {(id) => {
        const note = () => app.notesById().get(id);
        return (
          <Show when={note()}>
            {(current) => (
              <div class="note-view">
                <OneNoteConflictBanner note={current()} />
                <Show when={current().kind === "markdown"} fallback={<Canvas />}>
                  <MarkdownNote id={id} />
                </Show>
              </div>
            )}
          </Show>
        );
      }}
    </Show>
  );
}
