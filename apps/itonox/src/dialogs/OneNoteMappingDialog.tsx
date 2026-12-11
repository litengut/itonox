/** @jsxImportSource @solidjs/web */
import { createMemo, createSignal, For, Show } from "solid-js";
import {
  oneNoteMapping,
  type MappingRow,
  type MappingStatus,
} from "../../onenote/mappingDebug";
import { useApp } from "../app/context";
import { Button } from "../ui/Button";
import { cn } from "../ui/cn";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/Dialog";

const [open, setOpen] = createSignal(false);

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

/**
 * Debug view: every element of the open OneNote-linked canvas, the OneNote
 * object it maps to, and whether the next sync would upload it.
 */
export function OneNoteMappingDialog() {
  const app = useApp();
  const note = () => {
    const active = app.activeNote();
    return active?.kind === "canvas" && active.oneNote ? active : undefined;
  };
  // Read the live scene, so edits not yet saved to the note show up too.
  const rows = createMemo(() => {
    if (!open()) return [];
    const current = note();
    if (!current) return [];
    app.oneNoteSyncVersion();
    return oneNoteMapping(current, app.getActiveScene().elements);
  });
  const [filter, setFilter] = createSignal<MappingStatus | "all">("all");
  const counts = createMemo(() => {
    const result: Partial<Record<MappingStatus, number>> = {};
    for (const row of rows()) result[row.status] = (result[row.status] ?? 0) + 1;
    return result;
  });
  const shown = () =>
    filter() === "all" ? rows() : rows().filter((row) => row.status === filter());

  return (
    <Dialog open={open()} onOpenChange={(next) => setOpen(next)}>
      <DialogContent class="w-[min(860px,calc(100vw-32px))]">
        <DialogHeader>
          <DialogTitle>OneNote mapping</DialogTitle>
          <DialogDescription>
            <Show when={note()} fallback="Open a canvas that is linked to a OneNote page.">
              {(current) => (
                <>
                  {current().title} · {current().oneNote!.notebookName} ›{" "}
                  {current().oneNote!.sectionName} · page {shortId(current().oneNote!.pageId)}
                </>
              )}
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
                        app.open(current.id, first);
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

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
