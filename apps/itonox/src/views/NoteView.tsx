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
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { OneNoteConflictBanner } from "../../onenote/OneNoteUI";
import { useApp } from "../app/context";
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

/**
 * Pool of kept-alive Markdown notes: every space's active Markdown note stays
 * mounted at all times so switching spaces never remounts the editor.
 */
export function NoteView(props: { active: boolean }) {
  const app = useApp();
  const [pool, setPool] = createSignal<string[]>([]);

  const activeMarkdownId = createMemo(() => {
    const note = app.activeNote();
    return note?.kind === "markdown" ? note.id : undefined;
  });

  // Mount every space's active Markdown note immediately and keep them alive.
  createEffect(
    () => ({
      ready: app.ready(),
      spaces: app.spaces(),
      byId: app.notesById(),
      activeId: activeMarkdownId(),
    }),
    ({ ready, spaces, byId, activeId }) => {
      if (!ready) return;
      const needed: string[] = [];
      for (const space of spaces) {
        if (space.active && byId.get(space.active)?.kind === "markdown") {
          needed.push(space.active);
        }
      }
      if (activeId && !needed.includes(activeId)) needed.push(activeId);
      setPool((current) => {
        const live = current.filter(
          (id) => byId.get(id)?.kind === "markdown" && needed.includes(id),
        );
        const missing = needed.filter((id) => !live.includes(id));
        if (!missing.length && live.length === current.length) return current;
        return [...live, ...missing];
      });
    },
  );

  return (
    <div class="markdown-pool">
      <For each={pool()}>
        {(id) => {
          const note = () => app.notesById().get(id);
          const isActive = () => props.active && activeMarkdownId() === id;
          return (
            <div
              class="markdown-slot"
              data-active={isActive() ? "" : undefined}
              aria-hidden={isActive() ? undefined : "true"}
              inert={!isActive()}
            >
              <Show when={note()}>
                {(current) => (
                  <div class="note-view">
                    <OneNoteConflictBanner note={current()} />
                    <MarkdownNote id={id} />
                  </div>
                )}
              </Show>
            </div>
          );
        }}
      </For>
    </div>
  );
}
