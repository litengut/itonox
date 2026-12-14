/** @jsxImportSource @solidjs/web */
import { Input } from "@ui-sdk/solid/input";
import { Switch, SwitchThumb } from "@ui-sdk/solid/switch";
import {
  ArrowDown,
  ArrowUp,
  Braces,
  ChevronRight,
  Folder,
  FolderPlus,
  NotebookTabs,
  PenLine,
  Plus,
  Search,
  Tags,
  Trash2,
} from "lucide";
import { createMemo, createSignal, For, Show, type Accessor } from "solid-js";
import { useApp } from "../app/context";
import { rankSearchItems, searchTerms } from "../fuzzySearch";
import { tagColorClass, tagForeground, tagIcons, type Category } from "../sidebarModel";
import { normalizeTag, noteTags } from "../tagQuery";
import { Button } from "../ui/Button";
import { cn } from "../ui/cn";
import { Icon } from "../ui/Icon";
import { fieldInput, switchRoot, switchThumb, tagIcon } from "../ui/styles";
import { splitDataTag, type DataTagDisplay } from "./dataTags";
import { ChoiceRow, showAsChoices, TagEditor } from "./TagEditor";
import {
  oneNoteGroupId,
  oneNoteGroupName,
  oneNoteGroupTags,
  tagEntryId,
  tagGroupOf,
} from "./tagGroups";
import { TagText } from "./TagText";
import { TagContextMenu } from "./TagMenu";
import { MenuItem, MenuSeparator } from "../ui/Menu";
import { MenuIcon } from "../ui/MenuIcon";
import { PropertySettings } from "../properties/PropertySettings";

const badge =
  "rounded-full bg-field-hover px-[7px] py-px text-[11px] whitespace-nowrap text-surface-muted";
const rowButton =
  "group/row flex w-full cursor-default items-center gap-2.5 rounded-sm bg-transparent px-2.5 py-[7px] text-start hover:bg-field-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent";
const chevron =
  "flex-none text-surface-muted transition-[rotate] duration-160 ease-out group-aria-expanded/row:rotate-90";
const optionRow =
  "flex items-center justify-between gap-3 rounded-sm px-3 py-2.5 inset-ring inset-ring-border";

const showAsLabel = { true: "Folder", false: "Tag" };
const displayLabel: Record<DataTagDisplay, string> = {
  full: "name:value",
  value: "Value only",
  pair: "Name + value",
};
/** Values of a data tag listed before "Show all". */
const valuePreview = 6;

type Section = {
  /** A group id, or "" for tags in no group. */
  id: string;
  name: string;
  entries: Entry[];
};

type Entry =
  | { kind: "tag"; id: string; tag: Category }
  | {
      kind: "data";
      id: string;
      key: string;
      values: Category[];
      automatic: boolean;
    };

type TagSettingsProps = {
  /**
   * Inside the Library drawer or the Tags property: no card or heading, and
   * the surrounding search box filters through `query`.
   */
  embedded?: boolean;
  query?: string;
  /** Adds a Show notes button that filters All notes by the tag. */
  onShowNotes?: (tag: string) => void;
};

/**
 * Settings → Properties. On its own (the Settings page) this is the whole
 * Properties card, with this tag manager inside the built-in Tags property;
 * embedded, it is just the tag manager.
 */
export function TagSettings(props: TagSettingsProps) {
  if (props.embedded) return <TagManager {...props} />;
  return <PropertySettings tags={({ query }) => <TagManager embedded query={query} />} />;
}

/**
 * Every tag with its note count and an inline editor. Data tags
 * (`name:value`) are grouped under their name, with display and folder
 * settings that apply to every value — unless a select property owns the
 * name, which then holds those settings.
 */
function TagManager(props: TagSettingsProps) {
  const app = useApp();
  const [localQuery, setQuery] = createSignal("");
  const query = () => props.query ?? localQuery();
  const [open, setOpen] = createSignal<string | null>(null);

  const counts = createMemo(() => {
    const counts = new Map<string, number>();
    const add = (key: string) => counts.set(key, (counts.get(key) ?? 0) + 1);
    for (const note of app.notes()) {
      const tags = new Set(noteTags(note).map(normalizeTag));
      const keys = new Set<string>();
      for (const tag of tags) {
        add(tag);
        const key = splitDataTag(tag)?.key;
        if (key) keys.add(key);
      }
      for (const key of keys) add(`data:${key}`);
    }
    return counts;
  });
  const hidden = createMemo(() => new Set(app.hiddenOverviewTags()));
  const filtering = () => searchTerms(query()).length > 0;
  const entries = createMemo<Entry[]>(() => {
    const terms = searchTerms(query());
    const list = app.categories();
    const matched = terms.length ? rankSearchItems(list, terms, (item) => item.tag) : list;
    const entries: Entry[] = [];
    const groups = new Map<string, Extract<Entry, { kind: "data" }>>();
    for (const tag of matched) {
      const key = splitDataTag(tag.tag)?.key;
      if (!key) {
        entries.push({ kind: "tag", id: tag.tag, tag });
        continue;
      }
      let group = groups.get(key);
      if (!group) {
        group = {
          kind: "data",
          id: `data:${key}`,
          key,
          values: [],
          automatic: true,
        };
        groups.set(key, group);
        entries.push(group);
      }
      group.values.push(tag);
      if (!tag.automatic) group.automatic = false;
    }
    return entries;
  });

  const toggle = (id: string) => setOpen(open() === id ? null : id);

  const oneNoteTags = createMemo(() => oneNoteGroupTags(app.notes()));
  const groupOf = (entry: Entry) =>
    tagGroupOf(
      entry.kind === "tag" ? tagEntryId(entry.tag.tag) : entry.id,
      app.tagGroups(),
      oneNoteTags(),
    ) ?? "";
  const sections = createMemo<Section[]>(() => {
    const byGroup = new Map<string, Entry[]>();
    for (const entry of entries()) {
      const id = groupOf(entry);
      byGroup.set(id, [...(byGroup.get(id) ?? []), entry]);
    }
    const all: Section[] = [
      ...app.tagGroups().map(({ id, name }) => ({ id, name, entries: byGroup.get(id) ?? [] })),
      {
        id: oneNoteGroupId,
        name: oneNoteGroupName,
        entries: byGroup.get(oneNoteGroupId) ?? [],
      },
      { id: "", name: "Other tags", entries: byGroup.get("") ?? [] },
    ];
    // Empty user groups stay visible (so new ones can be filled) unless filtering.
    return all.filter(
      (section) =>
        section.entries.length ||
        (!filtering() && section.id !== oneNoteGroupId && section.id !== ""),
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
    <section
      class={
        props.embedded
          ? "flex flex-col gap-1"
          : "overflow-hidden rounded-lg bg-surface-2 inset-ring inset-ring-border"
      }
    >
      <div
        class={cn(
          "flex flex-wrap items-center gap-3",
          props.embedded ? "justify-end px-1" : "justify-between px-[18px] py-3.5",
        )}
      >
        <Show when={!props.embedded}>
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
        </Show>
        <div class="flex gap-1.5">
          <Button size="sm" variant="ghost" onClick={() => app.addTagGroup()}>
            <Icon icon={FolderPlus} size={13} />
            New group
          </Button>
          <Button size="sm" variant="outline" onClick={() => app.addCategory()}>
            <Icon icon={Plus} size={13} />
            Add tag
          </Button>
        </div>
      </div>
      <Show when={props.query === undefined}>
        <div class="px-[18px] pb-2.5">
          <Input
            class={fieldInput}
            type="search"
            value={query()}
            onValueChange={setQuery}
            placeholder="Filter tags…"
            aria-label="Filter tags"
          />
        </div>
      </Show>
      <div class={cn("flex flex-col gap-1", !props.embedded && "px-2 pb-2")}>
        <For each={sections()} keyed={(section) => section.id}>
          {(section) => {
            const id = section().id;
            const userGroup = id !== "" && id !== oneNoteGroupId;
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
                      <Icon icon={id === oneNoteGroupId ? NotebookTabs : Folder} size={13} />
                      <span class="truncate">{section().name}</span>
                      <span class="font-normal tabular-nums">{section().entries.length}</span>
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
                    <For each={section().entries} keyed={(entry) => entry.id}>
                      {(entry) => {
                        const current = entry();
                        return current.kind === "tag" ? (
                          <TagRow
                            tag={() => (entry() as typeof current).tag}
                            count={counts().get(normalizeTag(current.tag.tag)) ?? 0}
                            hidden={hidden()}
                            oneNote={oneNoteTags().has(tagEntryId(current.tag.tag))}
                            expanded={open() === current.id}
                            onToggle={() => toggle(current.id)}
                            onRenamed={(name) => setOpen(name)}
                            onShowNotes={props.onShowNotes}
                          />
                        ) : (
                          <DataTagRow
                            group={() => entry() as typeof current}
                            count={counts().get(current.id) ?? 0}
                            counts={counts()}
                            hidden={hidden()}
                            filtering={filtering()}
                            onShowNotes={props.onShowNotes}
                            expanded={open() === current.id}
                            onToggle={() => toggle(current.id)}
                          />
                        );
                      }}
                    </For>
                    <Show when={!section().entries.length}>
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
        <Show when={!entries().length}>
          <p class="m-0 px-2.5 py-2 text-xs text-surface-muted">
            {app.categories().length ? "No matching tags." : "No tags yet."}
          </p>
        </Show>
      </div>
    </section>
  );
}

/** Which group a tag (or a whole data tag name) is listed under. */
function GroupPicker(props: { entryId: string; oneNote: boolean }) {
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
        <option value="">{props.oneNote ? oneNoteGroupName : "No group"}</option>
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
  /** Shown instead of the tag, e.g. just the value inside a data tag group. */
  label?: string;
  count: number;
  hidden: ReadonlySet<string>;
  /** Synced from OneNote: listed in the OneNote group unless moved. */
  oneNote?: boolean;
  /** Inside a data tag group, which picks the group for every value. */
  grouped?: boolean;
  /** An option of a property: renamed and deleted under Properties. */
  managed?: boolean;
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
            <span class="min-w-0 truncate text-[13px]">{props.label ?? tag().tag}</span>
            <span class="me-auto flex flex-wrap gap-1">
              <Show when={tag().automatic && !props.label}>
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
            <Show when={!tag().automatic && !props.managed}>
              <MenuItem
                value="rename-tag"
                onSelect={() => app.renameTag(tag().tag, props.onRenamed)}
              >
                <MenuIcon icon={PenLine} />
                Rename…
              </MenuItem>
            </Show>
            <Show when={props.onShowNotes || (!tag().automatic && !props.managed)}>
              <MenuSeparator />
            </Show>
          </>
        }
      />
      <Show when={props.expanded}>
        <div class="flex flex-col gap-3 px-2.5 pt-1.5 pb-3">
          <TagEditor tag={tag()} />
          <Show when={!props.grouped}>
            <GroupPicker entryId={tagEntryId(tag().tag)} oneNote={!!props.oneNote} />
          </Show>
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
            <Show when={!tag().automatic && !props.managed}>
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

/**
 * A data tag name (`project` for `project:alpha`, `project:beta`, …): one row
 * with the name's display and Show as settings, and its values inside.
 */
function DataTagRow(props: {
  group: Accessor<Extract<Entry, { kind: "data" }>>;
  count: number;
  counts: ReadonlyMap<string, number>;
  hidden: ReadonlySet<string>;
  filtering: boolean;
  expanded: boolean;
  onToggle: () => void;
  onShowNotes?: (tag: string) => void;
}) {
  const app = useApp();
  const [openValue, setOpenValue] = createSignal<string | null>(null);
  const [showAll, setShowAll] = createSignal(false);
  const group = () => props.group();
  /** A custom select property whose options project as these tags. */
  const property = () =>
    app.propertyDefinitions().find((def) => !def.builtIn && def.key === group().key);
  const setting = () => app.dataTagSettingsByKey().get(group().key);
  const display = () => property()?.display ?? setting()?.display ?? "full";
  const sample = () => group().values[0]!;
  const values = () =>
    showAll() || props.filtering ? group().values : group().values.slice(0, valuePreview);
  const valueCount = () =>
    `${group().values.length} ${group().values.length === 1 ? "value" : "values"}`;

  return (
    <li class="rounded-sm data-open:bg-field" data-open={props.expanded ? "" : undefined}>
      <button
        type="button"
        class={rowButton}
        aria-expanded={props.expanded ? "true" : "false"}
        onClick={() => props.onToggle()}
      >
        <span class={cn(tagIcon, "bg-field-hover text-surface-muted")}>
          <Icon icon={Braces} size={11} />
        </span>
        <span class="min-w-0 truncate text-[13px]">
          {group().key}
          <span class="text-surface-muted">:</span>
        </span>
        <span class="me-auto flex flex-wrap gap-1">
          <span class={badge}>{valueCount()}</span>
          <Show when={property()}>
            {(def) => <span class={badge}>Property: {def().name}</span>}
          </Show>
          <Show when={group().automatic}>
            <span class={badge}>Automatic</span>
          </Show>
          <Show when={display() !== "full"}>
            <span class={badge}>{displayLabel[display()]}</span>
          </Show>
          <Show when={setting()?.folder !== undefined}>
            <span class={badge}>
              Values shown as {showAsLabel[String(setting()!.folder) as "true" | "false"]}
            </span>
          </Show>
        </span>
        <span class="flex-none text-xs text-surface-muted tabular-nums">
          {noteCount(props.count)}
        </span>
        <Icon icon={ChevronRight} size={14} class={chevron} />
      </button>
      <Show when={props.expanded}>
        <div class="flex flex-col gap-3 px-2.5 pt-1.5 pb-3">
          <Show when={property()}>
            {(def) => (
              <p class="m-0 rounded-sm bg-field-hover px-3 py-2 text-xs text-surface-muted">
                These values are the options of the {def().name} property. Its display,
                folder and option names are set under Properties; colors, icons and
                parent tags of each value stay here.
              </p>
            )}
          </Show>
          <Show when={!property()}>
          <ChoiceRow
            label="Display"
            hint={`How ${group().key}:… tags read on note cards and in the sidebar.`}
            choices={(["full", "value", "pair"] as const).map((value) => ({
              label: displayLabel[value],
              value,
            }))}
            value={display()}
            onPick={(value) =>
              app.setDataTagSetting(group().key, {
                display: value === "full" ? undefined : value,
              })
            }
          />
          <div class="flex items-center gap-2 px-3 text-xs text-surface-muted">
            Preview
            <span
              class={cn(
                "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium",
                tagColorClass(sample().color),
                tagForeground(sample().color),
              )}
            >
              <Icon icon={tagIcons[sample().icon]} size={11} />
              <TagText tag={sample().tag} display={display()} />
            </span>
          </div>
          <Show when={!group().automatic}>
            <ChoiceRow
              label="Show values as"
              hint={`Whether each ${
                group().key
              } value groups its notes into a folder. A value's own Show as setting wins.`}
              choices={showAsChoices}
              value={setting()?.folder}
              onPick={(folder) => app.setDataTagSetting(group().key, { folder })}
            />
          </Show>
          </Show>
          <GroupPicker entryId={group().id} oneNote={false} />
          <div>
            <p class="m-0 px-1 pb-1 text-xs font-medium text-surface-muted">Values</p>
            <ul class="m-0 list-none p-0" aria-label={`${group().key} values`}>
              <For each={values()} keyed={(item) => item.tag}>
                {(value) => (
                  <TagRow
                    tag={value}
                    label={splitDataTag(value().tag)?.value}
                    grouped
                    managed={!!property()}
                    count={props.counts.get(normalizeTag(value().tag)) ?? 0}
                    hidden={props.hidden}
                    expanded={openValue() === value().tag}
                    onToggle={() => setOpenValue(openValue() === value().tag ? null : value().tag)}
                    onRenamed={setOpenValue}
                    onShowNotes={props.onShowNotes}
                  />
                )}
              </For>
            </ul>
            <Show when={!props.filtering && group().values.length > valuePreview}>
              <Button size="sm" variant="ghost" class="mt-1" onClick={() => setShowAll(!showAll())}>
                {showAll() ? "Show fewer values" : `Show all ${group().values.length} values`}
              </Button>
            </Show>
          </div>
        </div>
      </Show>
    </li>
  );
}
