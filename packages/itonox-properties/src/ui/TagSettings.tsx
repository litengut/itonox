/** @jsxImportSource @solidjs/web */
import { Switch, SwitchThumb } from "@ui-sdk/solid/switch";
import { ChevronRight, PenLine, Plus, Search, Trash2 } from "lucide";
import { createMemo, createSignal, For, Show, type Accessor } from "solid-js";
import { useApp } from "@itonox/core/context";
import { rankSearchItems, searchTerms } from "@itonox/properties/fuzzySearch";
import type { SidebarTag } from "@itonox/properties/sidebarModel";
import { normalizeTag } from "@itonox/properties/tagQuery";
import { Button } from "@itonox/ui/Button";
import { Icon } from "@itonox/ui/Icon";
import { switchRoot, switchThumb } from "@itonox/ui/styles";
import {
  badge,
  chevron,
  OptionSwatch,
  optionRow,
  rowButton,
  rowHint,
  rowTitle,
  UsageCount,
  useShowNotes,
} from "../OptionControls";
import { tagFilter, tagUsageCounts } from "../optionUsage";
import { MenuItem, MenuSeparator } from "@itonox/ui/Menu";
import { MenuIcon } from "@itonox/ui/MenuIcon";
import { resetTagLook } from "../tagOptions";
import { TagEditor } from "./TagEditor";
import { TagContextMenu } from "./TagMenu";

/**
 * The tag manager inside the built-in Tags property: every tag with its note
 * count and an inline editor for appearance and card visibility. `query` comes from the surrounding search box. Shares its
 * swatches, usage counts and Show notes action with select options.
 */
export function TagSettings(props: {
  query?: string;
  /**
   * Shows notes with the tag. Defaults to filtering All notes by it and
   * closing the open note; pass one to also close the Library.
   */
  onShowNotes?: (filter: string) => void;
}) {
  const app = useApp();
  const query = () => props.query ?? "";
  const [open, setOpen] = createSignal<string | null>(null);
  const filterNotes = useShowNotes(() => props.onShowNotes);
  const showNotes = (tag: string) => filterNotes(tagFilter(tag));

  const counts = createMemo(() => tagUsageCounts(app.notes()));
  const hidden = createMemo(() => new Set(app.hiddenOverviewTags()));
  const tags = createMemo(() => {
    const terms = searchTerms(query());
    const list = app.tagOptions();
    return terms.length ? rankSearchItems(list, terms, (item) => item.name) : list;
  });

  const toggle = (id: string) => setOpen(open() === id ? null : id);

  return (
    <section class="flex flex-col gap-1">
      <div class="flex flex-wrap items-center justify-end gap-1.5 px-1">
        <Button size="sm" variant="outline" onClick={() => app.promptAddTag()}>
          <Icon icon={Plus} size={13} />
          Add tag
        </Button>
      </div>
      <ul class="m-0 flex list-none flex-col gap-1 p-0">
        <For each={tags()} keyed={(tag) => tag.name}>
          {(tag) => (
            <TagRow
              tag={tag}
              count={counts().get(normalizeTag(tag().name)) ?? 0}
              hidden={hidden()}
              expanded={open() === tag().name}
              onToggle={() => toggle(tag().name)}
              onRenamed={(name) => setOpen(name)}
              onShowNotes={showNotes}
            />
          )}
        </For>
      </ul>
      <Show when={!tags().length}>
        <p class="m-0 px-2.5 py-2 text-xs text-surface-muted">
          {app.tagOptions().length ? "No matching tags." : "No tags yet."}
        </p>
      </Show>
    </section>
  );
}

/** One tag: a summary row that opens its editor. */
function TagRow(props: {
  tag: Accessor<SidebarTag>;
  count: number;
  hidden: ReadonlySet<string>;
  expanded: boolean;
  onToggle: () => void;
  onRenamed: (tag: string) => void;
  onShowNotes: (tag: string) => void;
}) {
  const app = useApp();
  const tag = () => props.tag();
  const isHidden = () => props.hidden.has(normalizeTag(tag().name));
  function setHidden(on: boolean) {
    const key = normalizeTag(tag().name);
    const rest = app.hiddenOverviewTags().filter((item) => item !== key);
    app.setHiddenOverviewTags(on ? [...rest, key] : rest);
  }
  return (
    <li class="rounded-sm data-open:bg-field" data-open={props.expanded ? "" : undefined}>
      <TagContextMenu
        tag={tag()}
        inSettings
        trigger={(part) => (
          <button
            {...part}
            type="button"
            class={rowButton}
            aria-expanded={props.expanded ? "true" : "false"}
            onClick={() => props.onToggle()}
          >
            <OptionSwatch color={tag().color} icon={tag().icon} />
            <span class="min-w-0 truncate text-[13px]">{tag().name}</span>
            <span class="me-auto flex flex-wrap gap-1">
                <Show when={isHidden()}>
                <span class={badge}>Hidden on cards</span>
              </Show>
            </span>
            <UsageCount count={props.count} />
            <Icon icon={ChevronRight} size={14} class={chevron} />
          </button>
        )}
        items={
          <>
            <Show when={props.count > 0}>
              <MenuItem value="show-notes" onSelect={() => props.onShowNotes(tag().name)}>
                <MenuIcon icon={Search} />
                Show notes
              </MenuItem>
            </Show>
            <MenuItem
              value="rename-tag"
              onSelect={() => app.renameTag(tag().name, props.onRenamed)}
            >
              <MenuIcon icon={PenLine} />
              Rename…
            </MenuItem>
            <MenuSeparator />
          </>
        }
      />
      <Show when={props.expanded}>
        <div class="flex flex-col gap-3 px-2.5 pt-1.5 pb-3">
          <TagEditor tag={tag()} />
          <label class={optionRow}>
            <span>
              <span class={rowTitle}>Hide on note cards</span>
              <span class={rowHint}>
                Leave this tag's badge off cards in the All notes view.
              </span>
            </span>
            <Switch class={switchRoot} checked={isHidden()} onCheckedChange={setHidden}>
              <SwitchThumb class={switchThumb} />
            </Switch>
          </label>
          <div class="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              variant="outline"
              disabled={!props.count}
              title={props.count ? undefined : "No notes use this tag yet"}
              onClick={() => props.onShowNotes(tag().name)}
            >
              <Icon icon={Search} size={13} />
              Show notes
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => app.renameTag(tag().name, props.onRenamed)}
            >
              <Icon icon={PenLine} size={13} />
              Rename…
            </Button>
            <Show when={props.count > 0}>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => resetTagLook(app, tag().name)}
                title="Go back to the default color and icon"
              >
                Reset appearance
              </Button>
            </Show>
            <Button
              size="sm"
              variant="ghost"
              class="ms-auto text-danger"
              onClick={() => app.deleteTag(tag().name)}
            >
              <Icon icon={Trash2} size={13} />
              Delete…
            </Button>
          </div>
        </div>
      </Show>
    </li>
  );
}
