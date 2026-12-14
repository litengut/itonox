/** @jsxImportSource @solidjs/web */
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import { ChevronDown } from "lucide";
import { useApp } from "@itonox/core/context";
import { NoteTags } from "@itonox/tags/ui/NoteTags";
import { Icon } from "@itonox/ui/Icon";
import { Popover, PopoverContent, PopoverTrigger } from "@itonox/ui/Popover";
import { FormatBar } from "./FormatBar";
import { createEditor, withMarkdown, type ToolbarState } from "./editor";
import { renderNote, resolveNote } from "./syntax";
import "./editor.css";

export function MarkdownNote(props: { id: string; active: boolean }) {
  const app = useApp();
  const note = () => app.notesById().get(props.id);
  const title = () => note()?.title || "Untitled";
  const [source, setSource] = createSignal(false);
  const [tools, setTools] = createSignal<ToolbarState>();
  let host!: HTMLDivElement;
  let editor: ReturnType<typeof createEditor> | undefined;
  const openNote = (title: string) => {
    const target = resolveNote(app.latestNotes(), title);
    if (target) app.open(target.id);
    else app.setMessage(`No note named “${title}” was found.`);
  };

  createEffect(
    () => ({ text: note()?.markdown ?? "", source: source() }),
    ({ text, source }) => {
      if (!editor) {
        editor = createEditor(host, {
          text,
          source,
          notes: app.latestNotes,
          openNote,
          toolbar: setTools,
          save: (markdown) =>
            app.update(props.id, (latest) => withMarkdown(latest, markdown)),
        });
      } else {
        editor.setText(text);
        editor.setSource(source);
      }
    },
  );
  let reading = false;
  createEffect(
    () => ({ active: props.active, preview: app.markdownPreview() }),
    ({ active, preview }) => {
      if (active && !preview) {
        editor?.view.requestMeasure();
        if (reading) editor?.view.focus();
      }
      reading = active && preview;
    },
  );
  onCleanup(() => editor?.view.destroy());

  return (
    <>
      <div class="markdown-toolbar md-topbar">
        <Popover>
          <PopoverTrigger
            render={(part) => (
              <button
                {...part}
                type="button"
                class="md-title"
                title={title() + " · Edit tags"}
                aria-label={`Edit tags for ${title()}`}
              >
                <span class="markdown-toolbar-title">{title()}</span>
                <Icon icon={ChevronDown} size={13} />
              </button>
            )}
          />
          <PopoverContent align="start" sideOffset={7} class="md-tags">
            <Show when={note()}>
              {(current) => (
                <NoteTags note={current()} class="note-toolbar-tags" />
              )}
            </Show>
          </PopoverContent>
        </Popover>
        <Show when={!app.markdownPreview()}>
          <FormatBar
            state={tools()}
            run={(command) => {
              if (!editor) return;
              editor.view.focus();
              command(editor.view);
            }}
          />
        </Show>
        <SegmentedControl
          class="markdown-mode"
          aria-label="Markdown mode"
          value={
            app.markdownPreview() ? "preview" : source() ? "source" : "live"
          }
          onValueChange={(value: string | null) => {
            if (!value) return;
            if (value !== "preview") setSource(value === "source");
            app.setMarkdownPreview(value === "preview");
          }}
        >
          <SegmentedControlIndicator />
          <SegmentedControlItem value="live">Live</SegmentedControlItem>
          <SegmentedControlItem value="source">Source</SegmentedControlItem>
          <SegmentedControlItem value="preview">Preview</SegmentedControlItem>
        </SegmentedControl>
      </div>
      <div
        class="md-writing"
        hidden={app.markdownPreview()}
        inert={app.syncing()}
        data-source={source() ? "" : undefined}
      >
        <div class="md-editor" ref={host} />
      </div>
      <Show when={app.markdownPreview() && props.active}>
        <div class="markdown-scroll rail-scroll">
          <article
            class="markdown-article markdown-content"
            onClick={(event) => {
              const note = (event.target as Element).closest<HTMLElement>(
                "button[data-note]",
              )?.dataset.note;
              if (note) openNote(note);
            }}
            innerHTML={renderNote(note()?.markdown ?? "")}
          />
        </div>
      </Show>
    </>
  );
}
