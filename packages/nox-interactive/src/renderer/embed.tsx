/** @jsxImportSource @solidjs/web */
import { CaptureUpdateAction, getCommonBounds, newEmbeddableElement } from "@excalidraw/element";
import { restoreElements } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { render } from "@solidjs/web";
import { Blocks, ExternalLink, Loader, RotateCw, ShieldAlert } from "lucide";
import { createMemo, createSignal, For, Show } from "solid-js";
import { PreviewContext, previewAppOf } from "@nox/core/context";
import { isKind, noteTitle } from "@nox/core/notes";
import { prop } from "@nox/core/properties";
import { Button } from "@nox/ui/Button";
import { Icon } from "@nox/ui/Icon";
import { createAppNoteProperties } from "../properties";
import { SandboxFrame } from "./SandboxFrame";
import { createBuild, createRunTrust } from "./build";
import { readDiagnostics } from "./runtime";
import { isTrusted, trustPending } from "./trust";
import { ServicesContext, useServices, type CoreServices } from "@nox/core/extensions";

export const interactiveEmbedPrefix = "nox://interactive/";

export function interactiveEmbedLink(noteId: string) {
  return `${interactiveEmbedPrefix}${encodeURIComponent(noteId)}`;
}

export function parseInteractiveEmbedLink(link: string | null | undefined) {
  // Canvases saved before the rename link to `itonox://interactive/...`.
  if (link?.startsWith("itonox://")) link = "nox://" + link.slice("itonox://".length);
  if (!link || !link.startsWith(interactiveEmbedPrefix)) return null;
  const rest = link.slice(interactiveEmbedPrefix.length).split(/[?#]/)[0];
  if (!rest) return null;
  try {
    return decodeURIComponent(rest);
  } catch {
    return rest;
  }
}

function InteractiveEmbed(props: { noteId: string }) {
  const { chat, notes, spaces } = useServices();
  const id = props.noteId;
  const note = () => notes.byId().get(id);
  // Properties of this note: shared with its blocks, embeds and Properties panel.
  const properties = createAppNoteProperties(id);
  const exists = () => {
    const current = note();
    return !!current && isKind(current, "interactive");
  };
  const source = createMemo(() => {
    const current = note();
    return current && isKind(current, "interactive") ? current.source : "";
  });
  const permissions = createMemo(() => {
    const current = note();
    return current ? prop(current, "interactive:permissions") : undefined;
  });
  const { trusted, checking } = createRunTrust(
    source,
    () => isTrusted(id, source(), permissions()),
    () => {},
    () => trustPending(id, source(), permissions()),
  );
  const [reload, setReload] = createSignal(0);
  const diagnostics = () => readDiagnostics(id);
  const { building, ready, compileError } = createBuild(() => ({
    scope: id,
    source: source(),
    mode: "module",
    enabled: exists() && trusted(),
    reload: reload(),
  }));

  function openNote(openAssistant = false) {
    spaces.open({ type: "note", id }, { keep: true });
    if (openAssistant) chat.setShowClaude(true);
  }

  return (
    <div
      class="box-border flex size-full flex-col overflow-hidden rounded-[var(--embeddable-radius,var(--radius-md))] bg-surface font-sans text-surface-fg"
      data-interactive-embed={id}>
      <div class="flex h-7 flex-none items-center gap-1.5 border-b border-border bg-surface-2 pr-2 pl-2.5 text-[12px] text-surface-fg select-none">
        <Icon icon={Blocks} size={13} class="flex-none text-fg-muted" />
        <span class="min-w-0 flex-1 truncate font-medium">
          {exists() ? noteTitle(note()!) || "Untitled" : "Missing interactive note"}
        </span>
        <Show when={building()}>
          <Icon icon={Loader} size={12} class="spin flex-none text-fg-faint" />
        </Show>
        <Show when={exists()}>
          <button
            type="button"
            class="inline-flex size-5 cursor-pointer items-center justify-center rounded-[5px] text-surface-muted hover:bg-hover hover:text-surface-fg"
            title="Reload"
            aria-label="Reload"
            onClick={(event) => {
              event.stopPropagation();
              setReload((value) => value + 1);
            }}
          >
            <Icon icon={RotateCw} size={12} />
          </button>
          <button
            type="button"
            class="inline-flex size-5 cursor-pointer items-center justify-center rounded-[5px] text-surface-muted hover:bg-hover hover:text-surface-fg"
            title="Open interactive note"
            aria-label="Open interactive note"
            onClick={(event) => {
              event.stopPropagation();
              openNote();
            }}
          >
            <Icon icon={ExternalLink} size={12} />
          </button>
        </Show>
      </div>

      <div class="scroll-on-move relative min-h-0 flex-1 overflow-auto">
        <Show
          when={exists()}
          fallback={
            <div class="bg-dots flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-[12.5px] text-surface-muted">
              <Icon icon={ShieldAlert} size={18} class="text-fg-muted" />
              <span>This interactive note was deleted or not found.</span>
            </div>
          }
        >
          <Show when={!trusted() && !checking()}>
            <div class="bg-dots flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-[12.5px] text-surface-muted">
              <Icon icon={ShieldAlert} size={18} class="text-warning" />
              <span>Review this note's code before running it.</span>
              <Button variant="primary" size="xs" onClick={() => openNote()}>
                Open note
              </Button>
            </div>
          </Show>

          <Show when={compileError()}>
            {(error) => (
              <div class="bg-dots flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-[12.5px] text-surface-muted">
                <Icon icon={ShieldAlert} size={16} class="text-danger" />
                <span class="line-clamp-3 font-mono text-[11px]">
                  {error().error}
                </span>
                <Button
                  variant="primary"
                  size="xs"
                  onClick={() => openNote(true)}
                >
                  Open &amp; fix
                </Button>
              </div>
            )}
          </Show>

          <Show when={diagnostics().runtimeError && ready().length}>
            <div class="absolute inset-x-0 top-0 z-5 flex items-center gap-2 bg-danger-soft py-1.5 pr-2.5 pl-3.5 text-[12.5px] backdrop-blur-[12px]" role="alert">
              <Icon
                icon={ShieldAlert}
                size={13}
                class="flex-none text-danger"
              />
              <span class="min-w-0 flex-1 truncate">
                {diagnostics().runtimeError?.split("\n")[0]}
              </span>
              <Button variant="ghost" size="xs" onClick={() => openNote(true)}>
                Fix
              </Button>
            </div>
          </Show>

          <For each={ready()}>
            {(current) => (
              <SandboxFrame
                noteId={id}
                code={current.code}
                css={current.css}
                components={current.components}
                title={note() ? noteTitle(note()!) : undefined}
                properties={properties}
              />
            )}
          </For>
        </Show>
      </div>
    </div>
  );
}

/**
 * Mounts an interactive note inside a DOM host (used by Excalidraw's
 * `renderEmbeddable` inside the React island). Returns a dispose function.
 */
export function mountInteractiveEmbed(
  host: HTMLElement,
  services: CoreServices,
  noteId: string,
) {
  return render(
    () => (
      <ServicesContext value={services}>
        <PreviewContext value={previewAppOf(services)}>
          <InteractiveEmbed noteId={noteId} />
        </PreviewContext>
      </ServicesContext>
    ),
    host,
  );
}

/**
 * Inserts an Excalidraw embeddable element pointing to an interactive note.
 * Single undo step; places beside existing content or centered in the view.
 */
export function insertInteractiveEmbed(
  api: ExcalidrawImperativeAPI,
  interactiveNoteId: string,
  options?: { x?: number; y?: number; width?: number; height?: number },
) {
  const width = options?.width ?? 480;
  const height = options?.height ?? 360;
  const appState = api.getAppState();
  const live = api.getSceneElements();
  let x = options?.x;
  let y = options?.y;
  if (x === undefined || y === undefined) {
    if (live.length) {
      const [, minY, maxX] = getCommonBounds(live);
      if (x === undefined) x = Math.round(maxX + 80);
      if (y === undefined) y = Math.round(minY);
    } else {
      const zoom = appState.zoom.value || 1;
      const centerX = -appState.scrollX + appState.width / (2 * zoom);
      const centerY = -appState.scrollY + appState.height / (2 * zoom);
      if (x === undefined) x = Math.round(centerX - width / 2);
      if (y === undefined) y = Math.round(centerY - height / 2);
    }
  }
  const [created] = restoreElements(
    [
      newEmbeddableElement({
        type: "embeddable",
        x,
        y,
        width,
        height,
        link: interactiveEmbedLink(interactiveNoteId),
        strokeColor: "#868e96",
        strokeWidth: 1,
        roughness: 0,
        roundness: { type: 3 },
      }),
    ],
    null,
    { refreshDimensions: false },
  );
  if (!created) throw new Error("Failed to create embeddable element.");
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), created],
    appState: {
      selectedElementIds: { [created.id]: true },
    },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  api.scrollToContent([created], { animate: true });
  return created;
}
