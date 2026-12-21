/** @jsxImportSource @solidjs/web */
import { createMemo, createSignal, For, Show } from "solid-js";
import { ChevronRight, FileText, Link2 } from "lucide";
import { useApp } from "@itonox/core/context";
import { noteTitle, type Note } from "@itonox/core/notes";
import { readPreference, writePreference } from "@itonox/core/preferences";
import { Icon } from "@itonox/ui/Icon";
import { cn } from "@itonox/ui/cn";
import { backlinksOf } from "../links";

const openKey = "graph.backlinksOpen";
// Shared by every open note, so the panel stays the way you left it.
const [open, setOpenSignal] = createSignal(readPreference(openKey) !== false);
const setOpen = (value: boolean) => {
  setOpenSignal(value);
  writePreference(openKey, value);
};

/** The notes that link to this one with `[[Title]]`, shown below the note. */
export function Backlinks(props: { note: Note }) {
  const app = useApp();
  const backlinks = createMemo(() => backlinksOf(app.notes(), props.note.id));
  const count = () => backlinks().length;

  return (
    <section
      class="flex max-h-[40%] flex-none flex-col border-t border-border text-surface-fg"
      aria-label="Backlinks"
    >
      <button
        type="button"
        class="flex h-9 flex-none cursor-default items-center gap-1.5 px-5 text-left text-[12.5px] font-medium text-fg-muted hover:text-surface-fg"
        aria-expanded={open() ? "true" : "false"}
        onClick={() => setOpen(!open())}
      >
        <Icon
          icon={ChevronRight}
          size={13}
          class={cn("transition-transform duration-120", open() && "rotate-90")}
        />
        <Icon icon={Link2} size={13} />
        <span>Backlinks</span>
        <span class="rounded-full bg-field px-1.5 text-[11px] tabular-nums">{count()}</span>
      </button>
      <Show when={open()}>
        <div class="rail-scroll min-h-0 overflow-y-auto px-5 pb-3">
          <Show
            when={count() > 0}
            fallback={
              <p class="m-0 py-1 text-[12.5px] text-fg-faint">
                No notes link here yet. Link to this note from another one with [[
                {noteTitle(props.note) || "its title"}]].
              </p>
            }
          >
            <ul class="m-0 flex list-none flex-col gap-1 p-0">
              <For each={backlinks()}>
                {(backlink) => (
                  <li class="rounded-md">
                    <button
                      type="button"
                      class="flex w-full cursor-default items-center gap-1.5 rounded-md px-2 py-1 text-left text-[13px] font-medium hover:bg-hover"
                      onClick={() => app.open(backlink.source.id)}
                    >
                      <Icon icon={FileText} size={13} class="flex-none text-fg-muted" />
                      <span class="truncate">{noteTitle(backlink.source) || "Untitled"}</span>
                      <Show when={backlink.mentions.length > 1}>
                        <span class="ml-auto flex-none text-[11px] text-fg-faint tabular-nums">
                          {backlink.mentions.length}
                        </span>
                      </Show>
                    </button>
                    <For each={backlink.mentions}>
                      {(mention) => (
                        <button
                          type="button"
                          class="block w-full cursor-default truncate rounded-md py-0.5 pr-2 pl-[26px] text-left text-[12.5px] leading-[1.5] text-fg-muted hover:bg-hover"
                          title={`Line ${mention.line}`}
                          onClick={() => app.open(backlink.source.id)}
                        >
                          {mention.before}
                          <span class="rounded-[3px] bg-accent-soft px-0.5 text-accent">
                            {mention.label}
                          </span>
                          {mention.after}
                        </button>
                      )}
                    </For>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </div>
      </Show>
    </section>
  );
}
