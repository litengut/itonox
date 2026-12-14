/** @jsxImportSource @solidjs/web */
import { Switch, SwitchThumb } from "@ui-sdk/solid/switch";
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Folder,
  FolderPlus,
  PenLine,
  Plus,
  Search,
  Trash2,
} from "lucide";
import { createMemo, createSignal, For, Show, type Accessor } from "solid-js";
import { useApp } from "@itonox/core/context";
import { rankSearchItems, searchTerms } from "@itonox/tags/fuzzySearch";
import { tagColorClass, tagForeground, tagIcons, type Category } from "@itonox/tags/sidebarModel";
import { readTags } from "@itonox/tags/properties/model";
import { normalizeTag } from "@itonox/tags/tagQuery";
import { Button } from "@itonox/ui/Button";
import { cn } from "@itonox/ui/cn";
import { Icon } from "@itonox/ui/Icon";
import { fieldInput, switchRoot, switchThumb, tagIcon } from "@itonox/ui/styles";
import { optionRow } from "@itonox/tags/properties/PropertySettingsEditor";
import { TagEditor } from "./TagEditor";
import {
  managedTags,
  managingGroup,
  tagEntryId,
  tagGroupOf,
} from "../tagGroups";
import { TagContextMenu } from "./TagMenu";
import { MenuItem, MenuSeparator } from "@itonox/ui/Menu";
import { MenuIcon } from "@itonox/ui/MenuIcon";

const badge =
  "rounded-full bg-field-hover px-[7px] py-px text-[11px] whitespace-nowrap text-surface-muted";
const rowButton =
  "group/row flex w-full cursor-default items-center gap-2.5 rounded-sm bg-transparent px-2.5 py-[7px] text-start hover:bg-field-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent";
const chevron =
  "flex-none text-surface-muted transition-[rotate] duration-160 ease-out group-aria-expanded/row:rotate-90";

const showAsLabel = { true: "Folder", false: "Tag" };

type Section = {
  /** A group id, or "" for tags in no group. */
  id: string;
  name: string;
  tags: Category[];
};

/**
 * The tag manager inside the built-in Tags property: every tag with its note
 * count and an inline editor for appearance, group, parents and card
 * visibility. `query` comes from the surrounding search box.
 */
export function TagSettings(props: {
  query?: string;
  /** Adds a Show notes button that filters All notes by the tag. */
  onShowNotes?: (tag: string) => void;
}) {
  const app = useApp();
  const query = () => props.query ?? "";
  const [open, setOpen] = createSignal<string | null>(null);

  const counts = createMemo(() => {
    const counts = new Map<string, number>();
    for (const note of app.notes())
      for (const tag of new Set(readTags(note).map(normalizeTag)))
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
    return counts;
  });
  const hidden = createMemo(() => new Set(app.hiddenOverviewTags()));
  const filtering = () => searchTerms(query()).length > 0;
  const tags = createMemo(() => {
    const terms = searchTerms(query());
    const list = app.categories();
    return terms.length ? rankSearchItems(list, terms, (item) => item.tag) : list;
  });

  const toggle = (id: string) => setOpen(open() === id ? null : id);

  const managed = createMemo(() => managedTags(app.notes()));
  const managedIds = createMemo(() => new Set(managed().groups.map(group => group.id)));
  const sections = createMemo<Section[]>(() => {
    const byGroup = new Map<string, Category[]>();
    for (const tag of tags()) {
      const id = tagGroupOf(tagEntryId(tag.tag), app.tagGroups(), managed()) ?? "";
      byGroup.set(id, [...(byGroup.get(id) ?? []), tag]);
    }
    const all: Section[] = [
      ...app.tagGroups().map(({ id, name }) => ({ id, name, tags: byGroup.get(id) ?? [] })),
      ...managed().groups.map(({ id, name }) => ({ id, name, tags: byGroup.get(id) ?? [] })),
      { id: "", name: "Other tags", tags: byGroup.get("") ?? [] },
    ];
    // Empty user groups stay visible (so new ones can be filled) unless filtering.
    return all.filter(
      (section) =>
        section.tags.length ||
        (!filtering() && !managedIds().has(section.id) && section.id !== ""),
    );
  });
  const [collapsed, setCollapsed] = createSignal<ReadonlySet<string>>(new Set());
  const toggleSection = (id: string) =>
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <section class="flex flex-col gap-1">
      <div class="flex flex-wrap items-center justify-end gap-1.5 px-1">
        <Button size="sm" variant="ghost" onClick={() => app.addTagGroup()}>
          <Icon icon={FolderPlus} size={13} />
          New group
        </Button>
        <Button size="sm" variant="outline" onClick={() => app.addCategory()}>
          <Icon icon={Plus} size={13} />
          Add tag
        </Button>
      </div>
      <div class="flex flex-col gap-1">
        <For each={sections()} keyed={(section) => section.id}>
          {(section) => {
            const id = section().id;
            const userGroup = id !== "" && !managedIds().has(id);
            const icon = () =>
              managed().groups.find((group) => group.id === id)?.icon ?? Folder;
            const isOpen = () => filtering() || !collapsed().has(id);
            const index = () => app.tagGroups().findIndex((item) => item.id === id);
            // "Other tags" needs no heading when it is the only section.
            const headed = () => sections().length > 1 || id !== "";
            return (
              <div role="group" aria-label={section().name}>
                <Show when={headed()}>
                  <div class="group/head flex items-center gap-1 pe-1">
                    <button
                      type="button"
                      class="group/row flex min-w-0 flex-1 cursor-default items-center gap-2 rounded-sm bg-transparent px-2.5 py-1.5 text-start text-xs font-semibold text-surface-muted hover:bg-field-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                      aria-expanded={isOpen() ? "true" : "false"}
                      onClick={() => toggleSection(id)}
                    >
                      <Icon icon={ChevronRight} size={13} class={chevron} />
                      <Icon icon={icon()} size={13} />
                      <span class="truncate">{section().name}</span>
                      <span class="font-normal tabular-nums">{section().tags.length}</span>
                    </button>
                    <Show when={userGroup}>
                      <div class="flex gap-0.5 opacity-0 group-focus-within/head:opacity-100 group-hover/head:opacity-100">
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          aria-label={`Move ${section().name} up`}
                          title="Move up"
                          disabled={index() <= 0}
                          onClick={() => app.moveTagGroup(id, -1)}
                        >
                          <Icon icon={ArrowUp} size={12} />
                        </Button>
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          aria-label={`Move ${section().name} down`}
                          title="Move down"
                          disabled={index() >= app.tagGroups().length - 1}
                          onClick={() => app.moveTagGroup(id, 1)}
                        >
                          <Icon icon={ArrowDown} size={12} />
                        </Button>
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          aria-label={`Rename ${section().name}`}
                          title="Rename group"
                          onClick={() => app.renameTagGroup(id)}
                        >
                          <Icon icon={PenLine} size={12} />
                        </Button>
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          aria-label={`Delete ${section().name}`}
                          title="Delete group (its tags become ungrouped)"
                          onClick={() => app.deleteTagGroup(id)}
                        >
                          <Icon icon={Trash2} size={12} />
                        </Button>
                      </div>
                    </Show>
                  </div>
                </Show>
                <Show when={isOpen()}>
                  <ul class={cn("m-0 list-none p-0", headed() && "ps-3")}>
                    <For each={section().tags} keyed={(tag) => tag.tag}>
                      {(tag) => (
                        <TagRow
                          tag={tag}
                          count={counts().get(normalizeTag(tag().tag)) ?? 0}
                          hidden={hidden()}
                          managedBy={managingGroup(tag().tag, managed())?.name}
                          expanded={open() === tag().tag}
                          onToggle={() => toggle(tag().tag)}
                          onRenamed={(name) => setOpen(name)}
                          onShowNotes={props.onShowNotes}
                        />
                      )}
                    </For>
                    <Show when={!section().tags.length}>
                      <li class="m-0 px-2.5 py-1.5 text-xs text-surface-muted">
                        No tags yet. Open a tag and pick this group under Group.
                      </li>
                    </Show>
                  </ul>
                </Show>
              </div>
            );
          }}
        </For>
        <Show when={!tags().length}>
          <p class="m-0 px-2.5 py-2 text-xs text-surface-muted">
            {app.categories().length ? "No matching tags." : "No tags yet."}
          </p>
        </Show>
      </div>
    </section>
  );
}

/** Which group a tag is listed under. */
function GroupPicker(props: { entryId: string; managedBy?: string }) {
  const app = useApp();
  const current = () =>
    app.tagGroups().find(({ members }) => members.includes(props.entryId))?.id ?? "";
  return (
    <label class={optionRow}>
      <span>
        <span class="m-0 text-[13px] font-medium">Group</span>
        <span class="mt-0.5 mb-0 block text-xs text-surface-muted">
          Where this tag is listed in Tags settings.
        </span>
      </span>
      <select
        class={cn(fieldInput, "w-auto max-w-48 flex-none")}
        value={current()}
        onChange={(event) => {
          const value = event.currentTarget.value;
          if (value === "+") {
            event.currentTarget.value = current();
            app.addTagGroup([props.entryId]);
          } else app.setTagGroup(props.entryId, value || null);
        }}
      >
        <option value="">{props.managedBy ?? "No group"}</option>
        <For each={app.tagGroups()}>
          {(group) => <option value={group.id}>{group.name}</option>}
        </For>
        <option value="+">New group…</option>
      </select>
    </label>
  );
}

function noteCount(count: number) {
  return `${count} ${count === 1 ? "note" : "notes"}`;
}

/** One tag: a summary row that opens its editor. */
function TagRow(props: {
  tag: Accessor<Category>;
  count: number;
  hidden: ReadonlySet<string>;
  /** Synced from OneNote: listed in the OneNote group unless moved. */
  managedBy?: string;
  expanded: boolean;
  onToggle: () => void;
  onRenamed: (tag: string) => void;
  onShowNotes?: (tag: string) => void;
}) {
  const app = useApp();
  const tag = () => props.tag();
  const isHidden = () => props.hidden.has(normalizeTag(tag().tag));
  function setHidden(on: boolean) {
    const key = normalizeTag(tag().tag);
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
            <span class={cn(tagIcon, tagColorClass(tag().color), tagForeground(tag().color))}>
              <Icon icon={tagIcons[tag().icon]} size={12} />
            </span>
            <span class="min-w-0 truncate text-[13px]">{tag().tag}</span>
            <span class="me-auto flex flex-wrap gap-1">
              <Show when={tag().automatic}>
                <span class={badge}>Automatic</span>
              </Show>
              <Show when={tag().folder !== undefined}>
                <span class={badge}>
                  Shown as {showAsLabel[String(tag().folder) as "true" | "false"]}
                </span>
              </Show>
              <Show when={isHidden()}>
                <span class={badge}>Hidden on cards</span>
              </Show>
            </span>
            <span class="flex-none text-xs text-surface-muted tabular-nums">
              {noteCount(props.count)}
            </span>
            <Icon icon={ChevronRight} size={14} class={chevron} />
          </button>
        )}
        items={
          <>
            <Show when={props.onShowNotes}>
              {(show) => (
                <MenuItem value="show-notes" onSelect={() => show()(tag().tag)}>
                  <MenuIcon icon={Search} />
                  Show notes
                </MenuItem>
              )}
            </Show>
            <Show when={!tag().automatic}>
              <MenuItem
                value="rename-tag"
                onSelect={() => app.renameTag(tag().tag, props.onRenamed)}
              >
                <MenuIcon icon={PenLine} />
                Rename…
              </MenuItem>
            </Show>
            <Show when={props.onShowNotes || (!tag().automatic)}>
              <MenuSeparator />
            </Show>
          </>
        }
      />
      <Show when={props.expanded}>
        <div class="flex flex-col gap-3 px-2.5 pt-1.5 pb-3">
          <TagEditor tag={tag()} />
          <GroupPicker entryId={tagEntryId(tag().tag)} managedBy={props.managedBy} />
          <label class={optionRow}>
            <span>
              <span class="m-0 text-[13px] font-medium">Hide on note cards</span>
              <span class="mt-0.5 mb-0 block text-xs text-surface-muted">
                Leave this tag's badge off cards in the All notes view.
              </span>
            </span>
            <Switch class={switchRoot} checked={isHidden()} onCheckedChange={setHidden}>
              <SwitchThumb class={switchThumb} />
            </Switch>
          </label>
          <div class="flex flex-wrap gap-1.5">
            <Show when={props.onShowNotes}>
              {(show) => (
                <Button size="sm" variant="outline" onClick={() => show()(tag().tag)}>
                  <Icon icon={Search} size={13} />
                  Show notes
                </Button>
              )}
            </Show>
            <Show when={!tag().automatic}>
              <Button
                size="sm"
                variant="outline"
                onClick={() => app.renameTag(tag().tag, props.onRenamed)}
              >
                <Icon icon={PenLine} size={13} />
                Rename…
              </Button>
              <Show when={props.count > 0}>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => app.removeCategory(tag().tag)}
                  title="Go back to the default color, icon and Show as setting"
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
            </Show>
          </div>
        </div>
      </Show>
    </li>
  );
}
