/** @jsxImportSource @solidjs/web */
import type { JSX } from "@solidjs/web";
import { Input } from "@ui-sdk/solid/input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@ui-sdk/solid/tooltip";
import {
  FileText,
  LayoutGrid,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
  X,
} from "lucide";
import { createMemo, createSignal, For, onSettled, Show, untrack } from "solid-js";
import { pickSyncProvider, points, useServices } from "@nox/core/extensions";
import { isCardBodyClick } from "./cardClick";
import { createCardLoader } from "./cardLoader";
import { isKind, kindLabel, noteTitle } from "@nox/core/notes";
import { Button } from "@nox/ui/Button";
import { Icon } from "@nox/ui/Icon";
import { titleWithKey } from "@nox/core/commands";
import { DrawingPreview } from "@nox/canvas/DrawingPreview";
import { entryReuse } from "@nox/properties/entryReuse";
import { CardMetadata } from "./CardMetadata";
import "./views.css";

function IconTip(props: { label: string; children: (p: Record<string, unknown>) => JSX.Element }) {
  return (
    <Tooltip>
      <TooltipTrigger render={(part) => props.children(part)} />
      <TooltipContent>{props.label}</TooltipContent>
    </Tooltip>
  );
}

/** Cards mounted at once; the rest wait until they near the viewport or the browser is idle. */
const EAGER_CARDS = 16;

/** All notes: a calm grid of note cards with filter, tags and times. */
export function Overview() {
  const services = useServices();
  let scroller!: HTMLElement;
  const loader = createCardLoader(() => scroller);
  const reuse = entryReuse<ReturnType<typeof services.overview.results>[number]>();
  const results = createMemo(() => reuse(services.overview.results()));
  const hidden = createMemo(() => new Set(services.tags.hiddenOverviewTags()));
  // The library's sync (the sync footer's choice with no note open).
  const sync = createMemo(() => pickSyncProvider(points.syncProviders.items(), undefined));
  const syncLabel = () => {
    const provider = sync();
    if (!provider) return "";
    const status = provider.status();
    return `Sync with ${provider.label} · ${status.label}`;
  };
  const toggleFilter = (query: string) =>
    services.overview.setFilter(services.overview.filter() === query ? "" : query);

  return (
    <section ref={scroller} class="overview rail-scroll h-full overflow-y-auto px-8 pt-9 pb-12">
      <div class="mx-auto flex max-w-[1180px] flex-col gap-5">
        <header class="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 class="text-[26px] font-[650] tracking-[-0.02em]">All notes</h1>
            <p class="mt-0.5 text-[13px] text-surface-muted">
              {services.notes.all().length} {services.notes.all().length === 1 ? "note" : "notes"}
            </p>
          </div>
          <div class="overview-actions flex items-center gap-1.5">
            <Show when={sync()}>
              {(provider) => (
                <IconTip label={syncLabel()}>
                  {(part) => (
                    <Button
                      {...part}
                      variant="ghost"
                      size="icon"
                      class="sync-button"
                      data-pending={provider().status().dot === "warning" ? "" : undefined}
                      data-failed={provider().status().dot === "danger" ? "" : undefined}
                      aria-label={syncLabel()}
                      disabled={!services.library.ready() || services.library.busy() || provider().status().busy}
                      onClick={() => void provider().sync()}
                    >
                      <Icon
                        icon={RefreshCw}
                        size={15}
                        class={services.library.busy() || provider().status().busy ? "spin" : undefined}
                      />
                    </Button>
                  )}
                </IconTip>
              )}
            </Show>
            <IconTip label={titleWithKey("Import file", services.commands.keyLabel("workbench.import"))}>
              {(part) => (
                <Button
                  {...part}
                  variant="ghost"
                  size="icon"
                  aria-label="Import file"
                  onClick={() => services.canvas.openImport()}
                >
                  <Icon icon={Upload} size={15} />
                </Button>
              )}
            </IconTip>
            <Button
              variant="secondary"
              size="md"
              disabled={!services.library.ready()}
              onClick={() => services.notes.createAndOpen("markdown")}
            >
              <Icon icon={FileText} size={14} /> Markdown
            </Button>
            <Button
              variant="primary"
              size="md"
              disabled={!services.library.ready()}
              onClick={() => services.notes.createAndOpen("canvas")}
            >
              <Icon icon={Plus} size={15} /> New canvas
            </Button>
          </div>
        </header>

        <Show when={services.aiIndex.indexProgress()}>
          {(progress) => (
            <button
              type="button"
              class="inline-flex cursor-default items-center gap-1.5 self-start rounded-full bg-accent-soft px-[11px] py-[5px] text-[12px] font-medium text-accent hover:bg-accent/24"
              role="status"
              onClick={() => services.aiIndex.showActivity()}
            >
              <Icon icon={Sparkles} size={13} /> {progress()}
            </button>
          )}
        </Show>

        <label class="sticky top-3 z-3 flex h-[42px] items-center gap-2.5 rounded-md bg-surface-2/82 px-3.5 text-surface-muted shadow-[inset_0_0_0_1px_var(--border),0_10px_24px_-18px_oklch(0_0_0/35%)] backdrop-blur-[16px] backdrop-saturate-150 transition-[box-shadow,background-color] duration-140 focus-within:bg-surface focus-within:shadow-[inset_0_0_0_1px_var(--accent),0_0_0_4px_var(--accent-soft)]">
          <Icon icon={Search} size={16} />
          <Input
            class="h-full min-w-0 flex-1 bg-transparent text-[14px] text-surface-fg shadow-none outline-none placeholder:text-surface-muted/80"
            value={services.overview.filter()}
            onValueChange={(value: string) => services.overview.setFilter(value)}
            aria-label="Filter notes"
            placeholder="Search notes, #tags or properties like status:done"
          />
          <Show when={services.overview.filter()}>
            <button
              type="button"
              class="inline-flex cursor-default rounded-full bg-field p-1 hover:bg-field-hover"
              aria-label="Clear filter"
              onClick={() => services.overview.setFilter("")}
            >
              <Icon icon={X} size={13} />
            </button>
          </Show>
        </label>

        <Show when={!results().length}>
          <div class="bg-dots flex flex-col items-center gap-1.5 rounded-lg px-6 py-14 text-center text-surface-muted shadow-[inset_0_0_0_1px_var(--border)]">
            <span class="mb-1.5 grid size-11 place-items-center rounded-[14px] bg-surface shadow-[0_0_0_1px_var(--border),0_8px_20px_-10px_oklch(0_0_0/25%)]">
              <Icon icon={LayoutGrid} size={20} />
            </span>
            <h2 class="text-[15px] font-semibold text-surface-fg">
              {!services.library.ready()
                ? "Opening notes…"
                : services.overview.filter()
                  ? "No matching notes"
                  : "Your notes will appear here"}
            </h2>
            <Show when={services.library.ready() && !services.overview.filter()}>
              <p>Create a canvas, start a Markdown note, or import a file.</p>
            </Show>
          </div>
        </Show>

        <div class="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] items-start gap-4">
          <For each={results()} keyed={(result) => result.note.id}>
            {(result, index) => {
              const note = () => result().note;
              const open = () =>
                services.spaces.open(
                  { type: "note", id: note().id },
                  { focus: services.overview.filter() ? result().match?.ref : undefined },
                );
              const [mounted, setMounted] = createSignal(untrack(index) < EAGER_CARDS);
              let card!: HTMLElement;
              onSettled(() => {
                if (mounted()) return;
                loader.watch(card, () => setMounted(true));
                return () => loader.unwatch(card);
              });
              return (
                <article
                  ref={card}
                  style={mounted() ? undefined : "min-height:280px"}
                  class="flex min-w-0 cursor-default flex-col overflow-hidden rounded-lg bg-surface shadow-[inset_0_0_0_1px_var(--border)] transition-[translate,box-shadow] duration-200 ease-out [contain-intrinsic-size:auto_280px] [content-visibility:auto] hover:-translate-y-0.5 hover:shadow-[inset_0_0_0_1px_color-mix(in_oklch,var(--accent)_30%,var(--border)),0_10px_28px_-12px_oklch(0_0_0/28%)]"
                  onClick={(event) => {
                    if (isCardBodyClick(event)) open();
                  }}
                >
                  <Show when={mounted()}>
                    <Show
                      when={(() => {
                        const n = note();
                        return isKind(n, "canvas") ? n : undefined;
                      })()}
                    >
                      {(canvas) => (
                        <div class="bg-dots border-b border-border text-surface-muted">
                          <DrawingPreview
                            elements={canvas().elements}
                            files={canvas().files}
                            dark={services.ui.appearance() === "dark"}
                          />
                        </div>
                      )}
                    </Show>
                    <div class="flex flex-col gap-2 px-3.5 pt-3 pb-3.5">
                      <div class="flex min-w-0 items-center gap-2">
                        <button
                          type="button"
                          class="min-w-0 flex-1 cursor-default truncate text-left text-[14px] font-semibold tracking-[-0.005em] text-surface-fg hover:text-accent"
                          aria-label={`Open ${noteTitle(note())}`}
                          onClick={open}
                        >
                          {noteTitle(note()) || "Untitled"}
                        </button>
                        <span class="note-badge note-kind">
                          {kindLabel(String(note().properties.kind ?? ""))}
                        </span>
                      </div>
                      <CardMetadata
                        note={note()}
                        hiddenTags={hidden()}
                        isActive={(term) => services.overview.filter() === term}
                        onFilter={toggleFilter}
                      />
                    </div>
                  </Show>
                </article>
              );
            }}
          </For>
        </div>
      </div>
    </section>
  );
}
