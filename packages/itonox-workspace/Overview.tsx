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
import { createMemo, For, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import { pickSyncProvider, points } from "@itonox/core/extensions";
import { isCardBodyClick } from "./cardClick";
import { isKind, kindLabel, noteTitle } from "@itonox/core/notes";
import { Button } from "@itonox/ui/Button";
import { Icon } from "@itonox/ui/Icon";
import { titleWithKey } from "@itonox/core/commands";
import { DrawingPreview } from "@itonox/canvas/DrawingPreview";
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

/** All notes: a calm grid of note cards with filter, tags and times. */
export function Overview() {
  const app = useApp();
  const hidden = createMemo(() => new Set(app.hiddenOverviewTags()));
  // The library's sync (the sync footer's choice with no note open).
  const sync = createMemo(() => pickSyncProvider(points.syncProviders.items(), undefined));
  const syncLabel = () => {
    const provider = sync();
    if (!provider) return "";
    const status = provider.status();
    return `Sync with ${provider.label} · ${status.label}`;
  };
  const toggleFilter = (query: string) =>
    app.setFilter(app.filter() === query ? "" : query);

  return (
    <section class="overview rail-scroll">
      <div class="overview-inner">
        <header class="overview-head">
          <div class="overview-title">
            <h1>All notes</h1>
            <p>
              {app.notes().length} {app.notes().length === 1 ? "note" : "notes"}
            </p>
          </div>
          <div class="overview-actions">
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
                      disabled={!app.ready() || app.syncing() || provider().status().busy}
                      onClick={() => void provider().sync()}
                    >
                      <Icon
                        icon={RefreshCw}
                        size={15}
                        class={app.syncing() || provider().status().busy ? "spin" : undefined}
                      />
                    </Button>
                  )}
                </IconTip>
              )}
            </Show>
            <IconTip label={titleWithKey("Import file", app.commands.keyLabel("workbench.import"))}>
              {(part) => (
                <Button
                  {...part}
                  variant="ghost"
                  size="icon"
                  aria-label="Import file"
                  onClick={() => app.openImport()}
                >
                  <Icon icon={Upload} size={15} />
                </Button>
              )}
            </IconTip>
            <Button
              variant="secondary"
              size="md"
              disabled={!app.ready()}
              onClick={() => app.create("markdown")}
            >
              <Icon icon={FileText} size={14} /> Markdown
            </Button>
            <Button
              variant="primary"
              size="md"
              disabled={!app.ready()}
              onClick={() => app.create("canvas")}
            >
              <Icon icon={Plus} size={15} /> New canvas
            </Button>
          </div>
        </header>

        <Show when={app.indexProgress()}>
          {(progress) => (
            <button
              type="button"
              class="index-progress"
              role="status"
              onClick={() => app.showActivity()}
            >
              <Icon icon={Sparkles} size={13} /> {progress()}
            </button>
          )}
        </Show>

        <label class="overview-search">
          <Icon icon={Search} size={16} />
          <Input
            class="overview-search-input"
            value={app.filter()}
            onValueChange={(value: string) => app.setFilter(value)}
            aria-label="Filter notes"
            placeholder="Search notes, #tags or properties like status:done"
          />
          <Show when={app.filter()}>
            <button
              type="button"
              class="overview-search-clear"
              aria-label="Clear filter"
              onClick={() => app.setFilter("")}
            >
              <Icon icon={X} size={13} />
            </button>
          </Show>
        </label>

        <Show when={!app.overviewResults().length}>
          <div class="overview-empty bg-dots">
            <span class="overview-empty-icon">
              <Icon icon={LayoutGrid} size={20} />
            </span>
            <h2>
              {!app.ready()
                ? "Opening notes…"
                : app.filter()
                  ? "No matching notes"
                  : "Your notes will appear here"}
            </h2>
            <Show when={app.ready() && !app.filter()}>
              <p>Create a canvas, start a Markdown note, or import a file.</p>
            </Show>
          </div>
        </Show>

        <div class="note-grid">
          <For each={app.overviewResults()} keyed={(result) => result.note.id}>
            {(result) => {
              const note = () => result().note;
              const open = () =>
                app.open(
                  note().id,
                  app.filter() ? result().match?.id : undefined,
                );
              return (
                <article
                  class="note-card"
                  onClick={(event) => {
                    if (isCardBodyClick(event)) open();
                  }}
                >
                  <Show
                    when={(() => {
                      const n = note();
                      return isKind(n, "canvas") ? n : undefined;
                    })()}
                  >
                    {(canvas) => (
                      <div class="note-card-preview bg-dots">
                        <DrawingPreview
                          elements={canvas().elements}
                          files={canvas().files}
                          dark={app.appearance() === "dark"}
                        />
                      </div>
                    )}
                  </Show>
                  <div class="note-card-body">
                    <div class="note-card-head">
                      <button
                        type="button"
                        class="note-card-title"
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
                      isActive={(term) => app.filter() === term}
                      onFilter={toggleFilter}
                    />
                  </div>
                </article>
              );
            }}
          </For>
        </div>
      </div>
    </section>
  );
}
