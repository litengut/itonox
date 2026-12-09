/** @jsxImportSource @solidjs/web */
import { Input } from "@ui-sdk/solid/input";
import { Switch, SwitchThumb } from "@ui-sdk/solid/switch";
import { ChevronRight, PenLine, Plus, Tags, Trash2 } from "lucide";
import { createMemo, createSignal, For, Show } from "solid-js";
import { useApp } from "../app/context";
import { rankSearchItems, searchTerms } from "../fuzzySearch";
import {
  tagColorClass,
  tagForeground,
  tagIcons,
  type Category,
} from "../sidebarModel";
import { normalizeTag, noteTags } from "../tagQuery";
import { Button } from "../ui/Button";
import { cn } from "../ui/cn";
import { Icon } from "../ui/Icon";
import { fieldInput, switchRoot, switchThumb, tagIcon } from "../ui/styles";
import { TagEditor } from "./TagEditor";

const badge =
  "rounded-full bg-field-hover px-[7px] py-px text-[11px] whitespace-nowrap text-surface-muted";

const folderLabel = { true: "Always a folder", false: "Never a folder" };

/**
 * The Tags card in Settings: every tag with its note count, and an inline
 * editor for its color, icon, folder setting, visibility and name.
 */
export function TagSettings() {
  const app = useApp();
  const [query, setQuery] = createSignal("");
  const [open, setOpen] = createSignal<string | null>(null);

  const counts = createMemo(() => {
    const counts = new Map<string, number>();
    for (const note of app.notes())
      for (const tag of new Set(noteTags(note).map(normalizeTag)))
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
    return counts;
  });
  const hidden = createMemo(() => new Set(app.hiddenOverviewTags()));
  const shown = createMemo(() => {
    const terms = searchTerms(query());
    const list = app.categories();
    return terms.length ? rankSearchItems(list, terms, (item) => item.tag) : list;
  });

  const count = (tag: Category) => counts().get(normalizeTag(tag.tag)) ?? 0;
  const isHidden = (tag: Category) => hidden().has(normalizeTag(tag.tag));
  function setHidden(tag: Category, on: boolean) {
    const key = normalizeTag(tag.tag);
    const rest = app.hiddenOverviewTags().filter((item) => item !== key);
    app.setHiddenOverviewTags(on ? [...rest, key] : rest);
  }

  return (
    <section class="overflow-hidden rounded-lg bg-surface-2 inset-ring inset-ring-border">
      <div class="flex flex-wrap items-center justify-between gap-3 px-[18px] py-3.5">
        <div class="flex items-center gap-3">
          <div class="grid size-[34px] flex-none place-items-center rounded-md bg-field-hover text-surface-muted">
            <Icon icon={Tags} size={17} />
          </div>
          <div>
            <h2 class="text-[13.5px] font-semibold">Tags</h2>
            <p class="m-0 text-xs text-surface-muted">
              Edit the color, icon, name and folder behavior of each tag.
            </p>
          </div>
        </div>
        <Button size="sm" variant="outline" onClick={() => app.addCategory()}>
          <Icon icon={Plus} size={13} />
          Add tag
        </Button>
      </div>
      <div class="px-[18px] pb-2.5">
        <Input
          class={fieldInput}
          type="search"
          value={query()}
          onValueChange={setQuery}
          placeholder={`Filter ${app.categories().length} tags…`}
          aria-label="Filter tags"
        />
      </div>
      <ul class="m-0 list-none px-2 pb-2" aria-label="Tags">
        <For each={shown()} keyed={(item) => item.tag}>
          {(tag) => {
            const expanded = () => open() === tag().tag;
            return (
              <li class="rounded-sm data-open:bg-field" data-open={expanded() ? "" : undefined}>
                <button
                  type="button"
                  class="group/row flex w-full cursor-default items-center gap-2.5 rounded-sm bg-transparent px-2.5 py-[7px] text-start hover:bg-field-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                  aria-expanded={expanded() ? "true" : "false"}
                  onClick={() => setOpen(expanded() ? null : tag().tag)}
                >
                  <span
                    class={cn(
                      tagIcon,
                      tagColorClass(tag().color),
                      tagForeground(tag().color),
                    )}
                  >
                    <Icon icon={tagIcons[tag().icon]} size={12} />
                  </span>
                  <span class="min-w-0 truncate text-[13px]">{tag().tag}</span>
                  <span class="me-auto flex flex-wrap gap-1">
                    <Show when={tag().automatic}>
                      <span class={badge}>Automatic</span>
                    </Show>
                    <Show when={tag().folder !== undefined}>
                      <span class={badge}>
                        {folderLabel[String(tag().folder) as "true" | "false"]}
                      </span>
                    </Show>
                    <Show when={isHidden(tag())}>
                      <span class={badge}>Hidden on cards</span>
                    </Show>
                  </span>
                  <span class="flex-none text-xs text-surface-muted tabular-nums">
                    {count(tag())} {count(tag()) === 1 ? "note" : "notes"}
                  </span>
                  <Icon icon={ChevronRight} size={14} class="flex-none text-surface-muted transition-[rotate] duration-160 ease-out group-aria-expanded/row:rotate-90" />
                </button>
                <Show when={expanded()}>
                  <div class="flex flex-col gap-3 px-2.5 pt-1.5 pb-3">
                    <TagEditor tag={tag()} />
                    <label class="flex items-center justify-between gap-3 rounded-sm px-3 py-2.5 inset-ring inset-ring-border">
                      <span>
                        <span class="m-0 text-[13px] font-medium">Hide on note cards</span>
                        <span class="mt-0.5 mb-0 block text-xs text-surface-muted">
                          Leave this tag's badge off cards in the All notes view.
                        </span>
                      </span>
                      <Switch
                        class={switchRoot}
                        checked={isHidden(tag())}
                        onCheckedChange={(on) => setHidden(tag(), on)}
                      >
                        <SwitchThumb class={switchThumb} />
                      </Switch>
                    </label>
                    <Show when={!tag().automatic}>
                      <div class="flex flex-wrap gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => app.renameTag(tag().tag, setOpen)}
                        >
                          <Icon icon={PenLine} size={13} />
                          Rename…
                        </Button>
                        <Show when={count(tag()) > 0}>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => app.removeCategory(tag().tag)}
                            title="Go back to the default color, icon and folder setting"
                          >
                            Reset appearance
                          </Button>
                        </Show>
                        <Button
                          size="sm"
                          variant="ghost"
                          class="ms-auto text-danger"
                          onClick={() => app.deleteTag(tag().tag)}
                        >
                          <Icon icon={Trash2} size={13} />
                          Delete…
                        </Button>
                      </div>
                    </Show>
                  </div>
                </Show>
              </li>
            );
          }}
        </For>
        <Show when={!shown().length}>
          <li class="m-0 px-2.5 py-2 text-xs text-surface-muted">
            {app.categories().length ? "No matching tags." : "No tags yet."}
          </li>
        </Show>
      </ul>
    </section>
  );
}
