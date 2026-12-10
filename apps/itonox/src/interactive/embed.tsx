/** @jsxImportSource @solidjs/web */
import { CaptureUpdateAction, getCommonBounds } from "@excalidraw/element";
import { restoreElements } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { Dynamic, render } from "@solidjs/web";
import { Blocks, ExternalLink, Loader, RotateCw, ShieldAlert } from "lucide";
import {
  createEffect,
  createMemo,
  createSignal,
  Errored,
  For,
  onSettled,
  Show,
} from "solid-js";
import { AppContext, useApp } from "../app/context";
import type { AppStore } from "../app/types";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import {
  buildNote,
  clearRuntimeError,
  readDiagnostics,
  reportRuntimeError,
  type Build,
} from "./runtime";
import { isTrusted } from "./trust";

export const interactiveEmbedPrefix = "itonox://interactive/";

export function interactiveEmbedLink(noteId: string) {
  return `${interactiveEmbedPrefix}${encodeURIComponent(noteId)}`;
}

export function parseInteractiveEmbedLink(link: string | null | undefined) {
  if (!link || !link.startsWith(interactiveEmbedPrefix)) return null;
  const rest = link.slice(interactiveEmbedPrefix.length).split(/[?#]/)[0];
  if (!rest) return null;
  try {
    return decodeURIComponent(rest);
  } catch {
    return rest;
  }
}

type Mounted = Extract<Build, { component: unknown }>;

function Mount(props: { build: Mounted }) {
  onSettled(() => clearRuntimeError(props.build.noteId));
  return <Dynamic component={props.build.component} />;
}

function InteractiveEmbed(props: { noteId: string }) {
  const app = useApp();
  const id = props.noteId;
  const note = () => app.notesById().get(id);
  const exists = () => note()?.kind === "interactive";
  const source = createMemo(() => note()?.interactive?.source ?? "");
  const trusted = createMemo(() => isTrusted(id, source()));
  const [reload, setReload] = createSignal(0);
  const [build, setBuild] = createSignal<Build | null>(null);
  const [building, setBuilding] = createSignal(false);
  const diagnostics = () => readDiagnostics(id);

  let token = 0;
  createEffect(
    () => ({
      exists: exists(),
      source: source(),
      trusted: trusted(),
      reload: reload(),
    }),
    ({ exists, source, trusted }) => {
      const mine = ++token;
      if (!exists || !trusted) {
        setBuild(null);
        return;
      }
      setBuilding(true);
      buildNote(app, id, source)
        .then(
          (next) => mine === token && setBuild(next),
          (error) => mine === token && setBuild({ error: String(error) }),
        )
        .finally(() => mine === token && setBuilding(false));
    },
  );

  const mounted = () => {
    const current = build();
    return current && "component" in current ? [current] : [];
  };
  const compileError = () => {
    const current = build();
    return current && "error" in current ? current : null;
  };

  function openNote(openClaude = false) {
    app.open(id, undefined, true);
    if (openClaude) app.setShowClaude(true);
  }

  return (
    <div class="interactive-embed" data-interactive-embed={id}>
      <div class="interactive-embed-bar">
        <Icon icon={Blocks} size={13} class="flex-none text-fg-muted" />
        <span class="min-w-0 flex-1 truncate font-medium">
          {exists() ? note()?.title || "Untitled" : "Missing interactive note"}
        </span>
        <Show when={building()}>
          <Icon icon={Loader} size={12} class="spin flex-none text-fg-faint" />
        </Show>
        <Show when={exists()}>
          <button
            type="button"
            class="interactive-embed-btn"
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
            class="interactive-embed-btn"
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

      <div class="interactive-embed-stage scroll-on-move">
        <Show
          when={exists()}
          fallback={
            <div class="interactive-embed-empty">
              <Icon icon={ShieldAlert} size={18} class="text-fg-muted" />
              <span>This interactive note was deleted or not found.</span>
            </div>
          }
        >
          <Show when={!trusted()}>
            <div class="interactive-embed-empty">
              <Icon icon={ShieldAlert} size={18} class="text-warning" />
              <span>Review this note's code before running it.</span>
              <Button variant="primary" size="xs" onClick={() => openNote()}>
                Open note
              </Button>
            </div>
          </Show>

          <Show when={compileError()}>
            {(error) => (
              <div class="interactive-embed-empty">
                <Icon icon={ShieldAlert} size={16} class="text-danger" />
                <span class="line-clamp-3 font-mono text-[11px]">
                  {error().error}
                </span>
                <Button variant="primary" size="xs" onClick={() => openNote(true)}>
                  Open &amp; fix
                </Button>
              </div>
            )}
          </Show>

          <Show when={diagnostics().runtimeError && mounted().length}>
            <div class="interactive-runtime-error" role="alert">
              <Icon icon={ShieldAlert} size={13} class="flex-none text-danger" />
              <span class="min-w-0 flex-1 truncate">
                {diagnostics().runtimeError?.split("\n")[0]}
              </span>
              <Button variant="ghost" size="xs" onClick={() => openNote(true)}>
                Fix
              </Button>
            </div>
          </Show>

          <For each={mounted()}>
            {(current) => (
              <>
                <style>{current.css}</style>
                <Errored
                  fallback={(error, reset) => {
                    const message = () => {
                      const value = error();
                      return value instanceof Error
                        ? `${value.name}: ${value.message}`
                        : String(value);
                    };
                    queueMicrotask(() => reportRuntimeError(id, error()));
                    return (
                      <div class="interactive-embed-empty">
                        <Icon icon={ShieldAlert} size={16} class="text-danger" />
                        <span class="line-clamp-3 font-mono text-[11px]">
                          {readDiagnostics(id).runtimeError ?? message()}
                        </span>
                        <div class="flex gap-1.5">
                          <Button
                            variant="primary"
                            size="xs"
                            onClick={() => openNote(true)}
                          >
                            Open &amp; fix
                          </Button>
                          <Button
                            variant="secondary"
                            size="xs"
                            onClick={() => {
                              reset();
                              setReload((value) => value + 1);
                            }}
                          >
                            Reload
                          </Button>
                        </div>
                      </div>
                    );
                  }}
                >
                  <Mount build={current} />
                </Errored>
              </>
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
  app: AppStore,
  noteId: string,
) {
  return render(
    () => (
      <AppContext value={app}>
        <InteractiveEmbed noteId={noteId} />
      </AppContext>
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
      {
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
      },
    ] as unknown as Parameters<typeof restoreElements>[0],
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
