/** @jsxImportSource @solidjs/web */
import { oneNoteSyncVersion } from "./OneNoteUI";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import {
  oneNoteMapping,
  type MappingRow,
  type MappingStatus,
} from "@nox/ext-onenote/mappingDebug";
import { activeNoteOf } from "@nox/core/extensions";
import { isKind, noteTitle } from "@nox/core/notes";
import { prop } from "@nox/core/properties";
import type { OneNoteServices } from "../actions";
import { Button } from "@nox/ui/Button";
import { cn } from "@nox/ui/cn";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@nox/ui/Dialog";

const [open, setOpen] = createSignal(false);
/** Whether the mapping debug dialog is open. */
export const oneNoteMappingOpen = open;

/** Opens the OneNote mapping debug dialog for the open note. */
export const openOneNoteMappingDebug = () => setOpen(true);

const statusLabel: Record<MappingStatus, string> = {
  synced: "Synced",
  pending: "Uploads next sync",
  unsupported: "Can't upload",
  orphan: "Orphan image",
  missing: "Deleted locally",
};

const statusColor: Record<MappingStatus, string> = {
  synced: "bg-success",
  pending: "bg-warning",
  unsupported: "bg-danger",
  orphan: "bg-danger",
  missing: "bg-fg-faint",
};

const kindLabel: Record<MappingRow["kind"], string> = {
  text: "Text",
  drawing: "Drawing → PNG",
  image: "OneNote image",
  onenote: "OneNote ink",
  header: "Page title",
  new: "Local only",
};

const shortId = (id: string) => id.replace(/[{}]/g, "").slice(0, 10);

type Scene = { elements: readonly ExcalidrawElement[]; files: BinaryFiles };

/** Image of a row: the PNG itself for images, a rendering for drawings. */
function RowPreview(props: {
  row: MappingRow;
  scene: Scene;
  onEnlarge: (src: string) => void;
}) {
  const [src, setSrc] = createSignal<string>();
  const [failed, setFailed] = createSignal(false);
  const ids = new Set(props.row.elementIds);
  const elements = props.scene.elements.filter((el) => ids.has(el.id) && !el.isDeleted);

  if (props.row.kind === "image") {
    const image = elements[0];
    const fileId = image && "fileId" in image ? image.fileId : null;
    const file = fileId ? props.scene.files[fileId] : undefined;
    if (file?.dataURL) setSrc(file.dataURL);
    else setFailed(true);
  } else if (props.row.kind === "drawing" || (props.row.kind === "new" && elements.some((el) => el.type !== "text"))) {
    onSettled(() => {
      let url: string | undefined;
      import("@excalidraw/excalidraw")
        .then(({ exportToSvg }) =>
          exportToSvg({
            elements,
            files: props.scene.files,
            appState: { exportBackground: false },
            exportPadding: 4,
          }),
        )
        .then((svg) => {
          url = URL.createObjectURL(
            new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" }),
          );
          setSrc(url);
        })
        .catch(() => setFailed(true));
      return () => {
        if (url) URL.revokeObjectURL(url);
      };
    });
  }

  return (
    <Show
      when={src()}
      fallback={<span class="text-fg-muted">{failed() ? "No image data" : "—"}</span>}
    >
      {(url) => (
        <button
          type="button"
          class="block cursor-zoom-in rounded-sm border border-separator bg-white p-0.5"
          title="Show full size"
          onClick={(event) => {
            event.stopPropagation();
            props.onEnlarge(url());
          }}
        >
          <img src={url()} alt="" class="block max-h-[72px] max-w-[120px] object-contain" />
        </button>
      )}
    </Show>
  );
}

/**
 * Debug view: every element of the open OneNote-linked canvas, the OneNote
 * object it maps to, and whether the next sync would upload it.
 */
export function OneNoteMappingDialog(props: { services: OneNoteServices }) {
  const { services } = props;
  const note = () => {
    const active = activeNoteOf(services);
    return active && isKind(active, "canvas") && prop(active, "onenote:link")
      ? active
      : undefined;
  };
  // Read the live scene, so edits not yet saved to the note show up too.
  const scene = createMemo<Scene>(() => {
    if (!open() || !note()) return { elements: [], files: {} };
    oneNoteSyncVersion();
    const { elements, files } = services.canvas.activeScene();
    return { elements, files };
  });
  const rows = createMemo(() => {
    const current = note();
    if (!open() || !current) return [];
    return oneNoteMapping(current, scene().elements);
  });
  const [enlarged, setEnlarged] = createSignal<string | null>(null);
  const [filter, setFilter] = createSignal<MappingStatus | "all">("all");
  const counts = createMemo(() => {
    const result: Partial<Record<MappingStatus, number>> = {};
    for (const row of rows()) result[row.status] = (result[row.status] ?? 0) + 1;
    return result;
  });
  const shown = () =>
    filter() === "all" ? rows() : rows().filter((row) => row.status === filter());

  return (
    <Dialog
      open={open()}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setEnlarged(null);
      }}
    >
      <DialogContent class="w-[min(860px,calc(100vw-32px))]">
        <DialogHeader>
          <DialogTitle>OneNote mapping</DialogTitle>
          <DialogDescription>
            <Show when={note()} fallback="Open a canvas that is linked to a OneNote page.">
              {(current) => {
                const link = () => prop(current(), "onenote:link")!;
                return (
                  <>
                    {noteTitle(current())} · {link().notebookName} ›{" "}
                    {link().sectionName} · page {shortId(link().pageId)}
                  </>
                );
              }}
            </Show>
          </DialogDescription>
        </DialogHeader>

        <Show when={note()}>
          <div class="flex flex-wrap gap-1">
            <Button
              size="xs"
              variant={filter() === "all" ? "primary" : "outline"}
              onClick={() => setFilter("all")}
            >
              All {rows().length}
            </Button>
            <For each={Object.keys(statusLabel) as MappingStatus[]}>
              {(status) => (
                <Show when={counts()[status]}>
                  <Button
                    size="xs"
                    variant={filter() === status ? "primary" : "outline"}
                    onClick={() => setFilter(status)}
                  >
                    <span class={cn("size-1.5 rounded-full", statusColor[status])} />
                    {statusLabel[status]} {counts()[status]}
                  </Button>
                </Show>
              )}
            </For>
          </div>

          <div class="max-h-[60vh] overflow-auto rounded-sm border border-separator">
            <table class="w-full border-collapse text-left text-[11.5px]">
              <thead class="sticky top-0 bg-surface text-[11px] text-fg-muted">
                <tr>
                  <th class="px-2 py-1.5 font-medium">Status</th>
                  <th class="px-2 py-1.5 font-medium">Kind</th>
                  <th class="px-2 py-1.5 font-medium">Preview</th>
                  <th class="px-2 py-1.5 font-medium">Excalidraw</th>
                  <th class="px-2 py-1.5 font-medium">OneNote object</th>
                  <th class="px-2 py-1.5 font-medium">Details</th>
                </tr>
              </thead>
              <tbody>
                <For each={shown()}>
                  {(row) => (
                    <tr
                      class={cn(
                        "border-t border-separator align-top",
                        row.elementIds.length && "cursor-pointer hover:bg-hover",
                      )}
                      title={
                        row.elementIds.length
                          ? "Select on the canvas"
                          : undefined
                      }
                      onClick={() => {
                        const first = row.elementIds[0];
                        const current = note();
                        if (!first || !current) return;
                        setOpen(false);
                        services.spaces.open({ type: "note", id: current.id }, { focus: first });
                      }}
                    >
                      <td class="px-2 py-1.5 whitespace-nowrap">
                        <span class="inline-flex items-center gap-1.5">
                          <span
                            class={cn("size-1.5 flex-none rounded-full", statusColor[row.status])}
                          />
                          {statusLabel[row.status]}
                        </span>
                      </td>
                      <td class="px-2 py-1.5 whitespace-nowrap">{kindLabel[row.kind]}</td>
                      <td class="px-2 py-1.5">
                        <RowPreview row={row} scene={scene()} onEnlarge={setEnlarged} />
                      </td>
                      <td class="px-2 py-1.5 font-mono text-[11px]">
                        <Show when={row.elementIds.length} fallback={<span class="text-fg-muted">—</span>}>
                          <div class="text-fg-muted">{row.elementType}</div>
                          <For each={row.elementIds}>{(id) => <div>{id.slice(0, 10)}</div>}</For>
                        </Show>
                      </td>
                      <td class="px-2 py-1.5 font-mono text-[11px]">
                        <Show when={row.objectIds.length} fallback={<span class="text-fg-muted">—</span>}>
                          <For each={row.objectIds}>{(id) => <div title={id}>{shortId(id)}</div>}</For>
                        </Show>
                        <Show when={row.key}>
                          <div class="text-fg-muted" title="Drawing key in the image's source path">
                            key {row.key}
                          </div>
                        </Show>
                      </td>
                      <td class="px-2 py-1.5 wrap-anywhere">{row.detail}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>

        <Show when={enlarged()}>
          {(url) => (
            <button
              type="button"
              class="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-backdrop p-8 backdrop-blur-[3px]"
              title="Close"
              onClick={() => setEnlarged(null)}
            >
              <img
                src={url()}
                alt=""
                class="max-h-full max-w-full rounded-sm bg-white object-contain shadow-popover"
              />
            </button>
          )}
        </Show>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
