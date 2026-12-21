/** @jsxImportSource @solidjs/web */
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import {
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onSettled,
  Show,
} from "solid-js";
import { Portal } from "@solidjs/web";
import { ChevronDown } from "lucide";
import { useApp } from "@nox/core/context";
import { isKind, noteTitle } from "@nox/core/notes";
import {
  blockScope,
  inlineComponent,
  findSolidFences,
  newBlockId,
  parseFenceInfo,
} from "@nox/interactive/blocks/fence";
import {
  createAppNoteProperties,
  formatPropertyValue,
} from "@nox/interactive/properties";
import {
  approveLocalEdit,
  rememberUntrustedBlocks,
} from "@nox/interactive/blocks/approvals";
import { isTrusted, trustSource } from "@nox/interactive/renderer/trust";
import { NoteProperties } from "@nox/properties/NoteProperties";
import { NoteTags } from "@nox/properties/ui/NoteTags";
import { Icon } from "@nox/ui/Icon";
import { Popover, PopoverContent, PopoverTrigger } from "@nox/ui/Popover";
import { BlockManager, type BlockActions } from "./blockManager";
import { mountBlock } from "./BlockView";
import {
  blockByKey,
  openBlock,
  fencesField,
  runBlockAtCursor,
  setBlockErrors,
  solidBlocks,
  solidCompletions,
  solidSlashCommands,
} from "./blocks";
import { FormatBar } from "./FormatBar";
import { createEditor, withMarkdown, type ToolbarState } from "./editor";
import { propertyCompletions, propertyValues } from "./properties";
import {
  createImageEmbedElement,
  createInstagramEmbedElement,
  parseImageEmbed,
  parseInstagramEmbed,
} from "./instagramEmbed";
import { mayHaveSolid } from "./solidScan";
import { renderPreview, resolveNote, type LinkTarget } from "./syntax";
import "./editor.css";
import {
  segmentedCompact,
  segmentedCompactIndicator,
  segmentedCompactItem,
} from "@nox/ui/styles";
import { cn } from "@nox/ui/cn";
import { NoteFooters } from "../NoteBanners";

const layerClass = "pointer-events-none absolute left-0 top-0 z-[3] h-0 w-0";

export function MarkdownNote(props: { id: string; active: boolean }) {
  const app = useApp();
  const note = () => app.notesById().get(props.id);
  const markdownText = () => {
    const current = note();
    return current && isKind(current, "markdown") ? current.text : "";
  };
  const title = () => {
    const current = note();
    return (current && noteTitle(current)) || "Untitled";
  };
  const linkTargets = (): LinkTarget[] =>
    app.latestNotes().map((item) => ({
      id: item.id,
      title: noteTitle(item),
      kind: String(item.properties.kind ?? ""),
    }));
  const [source, setSource] = createSignal(false);
  const [tools, setTools] = createSignal<ToolbarState>();
  const previewing = () => app.markdownPreview() && props.active;
  let host!: HTMLDivElement;
  // Footers (Backlinks…) scroll with the text: the editor gets them after its content.
  const editorFooter = document.createElement("div");
  editorFooter.className = "md-footer";
  let previewRoot!: HTMLElement;
  let previewLayer!: HTMLDivElement;
  let editor: ReturnType<typeof createEditor> | undefined;
  const openNote = (title: string) => {
    const target = resolveNote(linkTargets(), title);
    if (target) app.open(target.id);
    else app.setMessage(`No note named “${title}” was found.`);
  };

  const properties = createAppNoteProperties(app, props.id);

  // The block toolbar edits the text through the editor, which exists (hidden)
  // in Preview too.
  const fenceOf = (key: string) =>
    editor ? blockByKey(editor.view.state, key) : undefined;
  const actions: BlockActions = {
    edit(key, line) {
      const fence = fenceOf(key);
      if (!editor || !fence) return;
      if (app.markdownPreview()) app.setMarkdownPreview(false);
      const { doc } = editor.view.state;
      const target =
        !fence.inline && line !== undefined && fence.line + line <= doc.lines
          ? doc.line(fence.line + line).from
          : fence.codeFrom;
      editor.view.focus();
      editor.view.dispatch({
        selection: { anchor: Math.min(target, doc.length) },
        effects: openBlock.of(key),
        scrollIntoView: true,
      });
    },
    copy(key) {
      const fence = fenceOf(key);
      if (fence && editor)
        void navigator.clipboard.writeText(
          editor.view.state.sliceDoc(fence.from, fence.to),
        );
    },
    duplicate(key) {
      const fence = fenceOf(key);
      if (!fence || !editor) return;
      const { state } = editor.view;
      const keys = state.field(fencesField).map((item) => item.key);
      const info = parseFenceInfo(fence.info);
      const text = fence.inline
        ? inlineComponent(fence.source, newBlockId(keys))
        : state.sliceDoc(fence.from, fence.to).replace(
            /^([ ]{0,3}(?:`{3,}|~{3,}))[^\n]*/,
            (_, marker: string) =>
              `${marker}solid id="${newBlockId(keys)}"` +
              Object.entries(info.attrs)
                .filter(([name]) => name !== "id")
                .map(([name, value]) => ` ${name}="${value}"`)
                .join(""),
          );
      // A copy of approved code may run; a copy of unapproved code waits too.
      const copy = findSolidFences(text)[0];
      if (copy && isTrusted(blockScope(props.id, fence.key), fence.source))
        trustSource(blockScope(props.id, copy.key), copy.source);
      editor.view.dispatch({
        changes: {
          from: fence.to,
          insert: fence.inline ? text : "\n\n" + text,
        },
        userEvent: "input.solid",
      });
    },
    remove(key) {
      const fence = fenceOf(key);
      if (!fence || !editor) return;
      const { doc } = editor.view.state;
      editor.view.dispatch({
        changes: {
          from: fence.from,
          to: fence.inline ? fence.to : Math.min(doc.length, fence.to + 1),
        },
        userEvent: "delete.solid",
      });
    },
  };

  let previewFrame = 0;
  const layoutPreview = () => {
    cancelAnimationFrame(previewFrame);
    previewFrame = requestAnimationFrame(() => {
      if (previewing()) manager.layout(previewRoot, previewLayer);
    });
  };
  const editorLayer = document.createElement("div");
  editorLayer.className = layerClass;
  const manager = new BlockManager({
    app,
    noteId: props.id,
    properties,
    actions,
    onHeight: () => {
      const view = editor?.view;
      view?.requestMeasure({
        key: editorLayer,
        read: () => null,
        write: () => {
          if (!previewing() && !source())
            manager.layout(view.contentDOM, editorLayer);
        },
      });
      layoutPreview();
    },
    onErrors: (errors) =>
      queueMicrotask(() =>
        editor?.view.dispatch({ effects: setBlockErrors.of(errors) }),
      ),
    // CodeMirror can create a block while it updates inside a Solid effect,
    // where Solid refuses to start a new root (and, under an owner, to write
    // signals). Mount on the next microtask instead, outside any effect.
    mount: (host, blockProps) => {
      let dispose: (() => void) | undefined;
      let cancelled = false;
      queueMicrotask(() => {
        if (!cancelled) dispose = mountBlock(host, blockProps);
      });
      return () => {
        cancelled = true;
        dispose?.();
      };
    },
  });
  onCleanup(() => {
    cancelAnimationFrame(previewFrame);
    manager.dispose();
  });
  const blocks = solidBlocks(manager, editorLayer, () => !previewing());

  // The text as last seen: code the user writes in a local edit is approved to run.
  let known = markdownText();
  let knownSolid = mayHaveSolid(known);
  // The text whose unapproved blocks are remembered (a save remembers its own text).
  let remembered: string | undefined;
  createEffect(
    () => ({ text: markdownText(), source: source() }),
    ({ text, source }) => {
      if (!editor) {
        editor = createEditor(host, {
          text,
          source,
          notes: linkTargets,
          openNote,
          toolbar: setTools,
          extensions: blocks.base,
          live: [blocks.live, propertyValues(properties)],
          sourceMode: blocks.source,
          keys: [{ key: "Mod-Enter", run: runBlockAtCursor(manager) }],
          completions: [
            solidCompletions(properties),
            propertyCompletions(properties),
          ],
          slash: solidSlashCommands,
          save: (markdown) => {
            // Without a `solid` block before or after, there is nothing to approve.
            const hadSolid = knownSolid;
            knownSolid = mayHaveSolid(markdown);
            if (hadSolid || knownSolid) approveLocalEdit(props.id, known, markdown);
            remembered = markdown;
            known = markdown;
            app.update(props.id, (latest) => withMarkdown(latest, markdown));
          },
        });
        editor.view.scrollDOM.append(editorFooter);
      } else {
        editor.setText(text);
        editor.setSource(source);
      }
      if (text !== known) knownSolid = mayHaveSolid(text);
      known = text;
      if (text !== remembered) {
        remembered = text;
        rememberUntrustedBlocks(props.id, text);
      }
    },
  );
  let reading = false;
  createEffect(
    () => ({ active: props.active, preview: app.markdownPreview() }),
    ({ active, preview }) => {
      if (active && !preview) {
        // Lay the blocks out over the editor again.
        editor?.view.dispatch({});
        editor?.view.requestMeasure();
        if (reading) editor?.view.focus();
      }
      reading = active && preview;
    },
  );
  onCleanup(() => editor?.view.destroy());

  const previewHtml = createMemo(() =>
    previewing() ? renderPreview(markdownText()) : "",
  );
  // Property values in the preview, and the blocks over their slots.
  createEffect(
    () =>
      previewing()
        ? { html: previewHtml(), values: properties.values() }
        : null,
    (preview) => {
      if (!preview) return manager.hide(previewLayer);
      const { values } = preview;
      for (const span of previewRoot.querySelectorAll<HTMLElement>(
        "[data-prop]",
      )) {
        const def = properties.resolve(span.dataset.prop!);
        span.textContent = def
          ? formatPropertyValue(values[def.name]) || "—"
          : `{{${span.dataset.prop}}}`;
        span.classList.toggle("text-danger", !def);
      }
      for (const code of previewRoot.querySelectorAll<HTMLElement>(
        "pre > code.language-instagram",
      )) {
        const embed = parseInstagramEmbed(code.textContent ?? "");
        const pre = code.parentElement;
        if (embed && pre) {
          pre.replaceWith(createInstagramEmbedElement(embed));
        }
      }
      for (const code of previewRoot.querySelectorAll<HTMLElement>(
        "pre > code.language-image",
      )) {
        const embed = parseImageEmbed(code.textContent ?? "");
        const pre = code.parentElement;
        if (embed && pre) {
          pre.replaceWith(createImageEmbedElement(embed));
        }
      }
      layoutPreview();
    },
  );
  onSettled(() => {
    const observer = new ResizeObserver(layoutPreview);
    observer.observe(previewRoot);
    return () => observer.disconnect();
  });

  return (
    <>
      <div class="box-border flex min-h-[46px] flex-none items-center gap-2.5 border-b border-border py-2 pr-3.5 pl-5 md-topbar">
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
                <span class="markdown-toolbar-title max-w-[40%] min-w-0 flex-[0_1_auto] truncate text-[13.5px] font-semibold">{title()}</span>
                <Icon icon={ChevronDown} size={13} />
              </button>
            )}
          />
          <PopoverContent align="start" sideOffset={7} class="md-tags">
            <Show when={note()}>
              {(current) => (
                <NoteTags note={current()} class="flex min-w-0 flex-1 flex-wrap items-center gap-[5px]" />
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
          class={cn(segmentedCompact, "markdown-mode")}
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
          <SegmentedControlIndicator class={segmentedCompactIndicator} />
          <SegmentedControlItem value="live" class={segmentedCompactItem}>
            Live
          </SegmentedControlItem>
          <SegmentedControlItem value="source" class={segmentedCompactItem}>
            Source
          </SegmentedControlItem>
          <SegmentedControlItem value="preview" class={segmentedCompactItem}>
            Preview
          </SegmentedControlItem>
        </SegmentedControl>
      </div>
      <Show when={note()}>
        {(current) => <NoteProperties note={current()} />}
      </Show>
      <div
        class="md-writing"
        hidden={app.markdownPreview()}
        inert={app.syncing()}
        data-source={source() ? "" : undefined}
      >
        <div class="md-editor" ref={host} />
      </div>
      <div
        class="rail-scroll relative min-h-0 flex-1 overflow-y-auto px-6 pt-9 pb-20"
        hidden={!previewing()}
        onScroll={layoutPreview}
      >
        <article
          ref={previewRoot}
          class="markdown-article markdown-content mx-auto box-border block w-full max-w-[720px] text-[16px] leading-[1.65] text-surface-fg"
          onClick={(event) => {
            const note = (event.target as Element).closest<HTMLElement>(
              "button[data-note]",
            )?.dataset.note;
            if (note) openNote(note);
          }}
          innerHTML={previewHtml()}
        />
        <div ref={previewLayer} class={layerClass} />
        <Show when={previewing() && note()}>
          {(current) => (
            <div class="mx-auto w-full max-w-[720px]">
              <NoteFooters note={current()} />
            </div>
          )}
        </Show>
      </div>
      <Show when={!app.markdownPreview() && note()}>
        {(current) => (
          <Portal mount={editorFooter}>
            <NoteFooters note={current()} />
          </Portal>
        )}
      </Show>
    </>
  );
}
