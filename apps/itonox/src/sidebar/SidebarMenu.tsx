/** @jsxImportSource @solidjs/web */
import {
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
} from "@ui-sdk/solid/menu";
import {
  Ampersand,
  AppWindow,
  ArrowRightLeft,
  ArrowUpRight,
  BookOpen,
  BookmarkPlus,
  BookmarkX,
  Check,
  ChevronRight,
  ClipboardPaste,
  Group,
  LayoutGrid,
  List,
  ListTree,
  Palette,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  PanelTop,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Split,
  SquarePen,
  SquarePlus,
  Star,
  StarOff,
  Tag,
  Tags,
  TextCursorInput,
  Trash2,
  X,
} from "lucide";
import { For, Show } from "solid-js";
import { useApp } from "../app/context";
import {
  spaceIcons,
  spaceThemeNames,
  spaceThemes,
} from "../app/spaces";
import { pageTarget } from "../../onenote/links";
import { activityTabId } from "../notes";
import { propertyDefinitions } from "../properties/model";
import { normalizeTag } from "../tagQuery";
import { TagMenuItems } from "../tags/TagMenu";
import { Icon } from "../ui/Icon";
import { ctrlAltLabel, Kbd, shortcutLabel } from "../ui/Kbd";
import { MenuIcon } from "../ui/MenuIcon";
import { hasTag, spaceIconNodes } from "./model";
import { tabNote, useSidebar } from "./state";
import { spaceTint } from "./tint";

/** The sidebar's context menu: what's offered depends on the row under the pointer. */
export function SidebarMenu(props: {
  controller: { close: () => boolean };
}) {
  const app = useApp();
  const state = useSidebar();
  const ctx = state.context;

  const query = () =>
    ctx().expression
      ? app.savedQueries().find(({ expression }) => expression === ctx().expression)
      : undefined;
  const note = () => {
    const id = ctx().noteId;
    return id ? tabNote(app.notesById(), id) : undefined;
  };
  const tag = () => {
    const name = ctx().tag;
    return name
      ? app
          .categories()
          .find((item) => normalizeTag(item.tag) === normalizeTag(name))
      : undefined;
  };
  const branch = () =>
    ctx().treeBranch && ctx().treeQuery
      ? state.branchNode(ctx().treeQuery!, ctx().treeBranch!)
      : undefined;
  const space = () =>
    ctx().spaceId
      ? app.spaces().find(({ id }) => id === ctx().spaceId)
      : undefined;
  const hasTarget = () => !!(query() || note() || tag() || branch() || space());
  const realNote = () => (note()?.id === activityTabId ? undefined : note());
  const inTabs = () => app.tabs().some(({ id }) => id === note()?.id);
  const pinned = () => app.pinnedTabs().some(({ id }) => id === note()?.id);
  const essential = () => app.essentials().some(({ id }) => id === note()?.id);
  const otherSpaces = () =>
    app.spaces().filter(({ id }) => id !== app.activeSpace().id);
  const activeNote = () => app.activeNote();

  return (
    <MenuContent class="sidebar-menu">
      <Show when={space()}>
        {(current) => (
          <>
            <MenuItem
              value="rename-space"
              onSelect={() => state.setRenamingSpace(current().id)}
            >
              <MenuIcon icon={Pencil} />
              Rename space
            </MenuItem>
            <MenuSub>
              <MenuSubTrigger>
                <MenuIcon icon={spaceIconNodes[current().icon]} />
                Change icon
                <Icon icon={ChevronRight} size={14} class="menu-chevron" />
              </MenuSubTrigger>
              <MenuSubContent class="icon-menu">
                <For each={spaceIcons}>
                  {(name) => (
                    <MenuItem
                      value={`icon-${name}`}
                      class="icon-menu-item"
                      aria-label={name}
                      title={name}
                      data-selected={current().icon === name ? "" : undefined}
                      onSelect={() => app.editSpace(current().id, { icon: name })}
                    >
                      <Icon icon={spaceIconNodes[name]} size={16} />
                    </MenuItem>
                  )}
                </For>
              </MenuSubContent>
            </MenuSub>
            <MenuItem
              value="edit-space-theme"
              onSelect={() => app.openThemeEditor(current().id)}
            >
              <MenuIcon icon={Palette} />
              Edit theme…
            </MenuItem>
            <MenuSub>
              <MenuSubTrigger>
                <MenuIcon>
                  <span
                    class="theme-swatch"
                    style={`--sw-h:${spaceTint(current()).h};--sw-c:${spaceTint(current()).c}`}
                  />
                </MenuIcon>
                Change color
                <Icon icon={ChevronRight} size={14} class="menu-chevron" />
              </MenuSubTrigger>
              <MenuSubContent>
                <For each={spaceThemeNames}>
                  {(name) => (
                    <MenuItem
                      value={`theme-${name}`}
                      onSelect={() =>
                        app.editSpace(current().id, {
                          theme: name,
                          customTheme: undefined,
                        })
                      }
                    >
                      <MenuIcon>
                        <span
                          class="theme-swatch"
                          style={`--sw-h:${spaceThemes[name].h};--sw-c:${spaceThemes[name].c}`}
                        />
                      </MenuIcon>
                      {spaceThemes[name].label}
                      <Show when={!current().customTheme && current().theme === name}>
                        <Icon icon={Check} size={13} class="menu-chevron" />
                      </Show>
                    </MenuItem>
                  )}
                </For>
              </MenuSubContent>
            </MenuSub>
            <MenuItem
              value="delete-space"
              destructive
              disabled={app.spaces().length < 2}
              onSelect={() => app.deleteSpace(current().id)}
            >
              <MenuIcon icon={Trash2} />
              Delete space…
            </MenuItem>
          </>
        )}
      </Show>

      <Show when={query()}>
        {(current) => (
          <>
            <MenuItem
              value="rename-query"
              onSelect={() => {
                const expression = current().expression;
                app.ask({
                  title: "Rename query",
                  label: "Query name",
                  value: current().name,
                  confirm: (value) => {
                    const name = value.trim();
                    if (!name) throw new Error("Enter a query name.");
                    app.setSavedQueries((items) =>
                      items.map((item) =>
                        item.expression === expression ? { ...item, name } : item,
                      ),
                    );
                  },
                });
              }}
            >
              <MenuIcon icon={Pencil} />
              Rename query…
            </MenuItem>
            <MenuItem
              value="edit-query"
              onSelect={() => state.updateQuery(current().expression)}
            >
              <MenuIcon icon={TextCursorInput} />
              Load into search
            </MenuItem>
            <MenuItem
              value="toggle-query-tree"
              onSelect={() => {
                const expression = current().expression;
                app.setSavedQueries((items) =>
                  items.map((item) =>
                    item.expression === expression
                      ? { ...item, groupBy: undefined, tree: item.groupBy ? false : !item.tree }
                      : item,
                  ),
                );
              }}
            >
              <MenuIcon icon={current().groupBy || current().tree ? List : ListTree} />
              {current().groupBy || current().tree ? "Show as list" : "Show as tree"}
            </MenuItem>
            <MenuSub>
              <MenuSubTrigger>
                <MenuIcon icon={Group} />
                Group by
                <Icon icon={ChevronRight} size={14} class="menu-chevron" />
              </MenuSubTrigger>
              <MenuSubContent>
                <MenuItem
                  value="group-by-none"
                  onSelect={() => state.setGroupBy(current().expression, undefined)}
                >
                  No grouping
                  <Show when={!state.groupedBy(current().expression)}>
                    <Icon icon={Check} size={13} class="menu-chevron" />
                  </Show>
                </MenuItem>
                <MenuSeparator />
                <For each={propertyDefinitions()}>
                  {(def) => (
                    <MenuItem
                      value={`group-by-${def.id}`}
                      onSelect={() => state.setGroupBy(current().expression, def.id)}
                    >
                      {def.name}
                      <Show when={state.groupedBy(current().expression)?.id === def.id}>
                        <Icon icon={Check} size={13} class="menu-chevron" />
                      </Show>
                    </MenuItem>
                  )}
                </For>
              </MenuSubContent>
            </MenuSub>
            <MenuItem
              value="combine-and"
              disabled={!state.draft() || !state.parsed().match}
              onSelect={() => state.combineSaved(current().expression, "&")}
            >
              <MenuIcon icon={Ampersand} />
              Combine with AND
            </MenuItem>
            <MenuItem
              value="combine-or"
              disabled={!state.draft() || !state.parsed().match}
              onSelect={() => state.combineSaved(current().expression, "|")}
            >
              <MenuIcon icon={Split} />
              Combine with OR
            </MenuItem>
            <MenuItem
              value="remove-query"
              onSelect={() => {
                const expression = current().expression;
                app.setSavedQueries((items) =>
                  items.filter((item) => item.expression !== expression),
                );
                state.expandQuery(expression, false);
              }}
            >
              <MenuIcon icon={BookmarkX} />
              Remove saved query
            </MenuItem>
          </>
        )}
      </Show>

      <Show when={note()}>
        {(current) => (
          <>
            <MenuItem value="open-note" onSelect={() => app.open(current().id)}>
              <MenuIcon icon={ArrowUpRight} />
              Open note
            </MenuItem>
            <MenuItem
              value="keep-note"
              onSelect={() => app.open(current().id, undefined, true)}
            >
              <MenuIcon icon={AppWindow} />
              Keep note open
            </MenuItem>
            <Show when={current().oneNote}>
              {(link) => (
                <MenuItem
                  value="open-in-onenote"
                  onSelect={() =>
                    void app.openInOneNote(pageTarget(link(), current().title))
                  }
                >
                  <MenuIcon icon={BookOpen} />
                  Open in OneNote
                </MenuItem>
              )}
            </Show>
            <Show when={realNote()}>
              <MenuItem
                value="pin-note"
                onSelect={() => app.togglePin(current().id)}
              >
                <MenuIcon icon={pinned() ? PinOff : Pin} />
                {pinned() ? "Unpin from space" : "Pin in space"}
              </MenuItem>
              <MenuItem
                value="essential-note"
                onSelect={() => app.toggleEssential(current().id)}
              >
                <MenuIcon icon={essential() ? StarOff : Star} />
                {essential() ? "Remove from Essentials" : "Add to Essentials"}
              </MenuItem>
              <Show when={otherSpaces().length > 0 && (inTabs() || pinned())}>
                <MenuSub>
                  <MenuSubTrigger>
                    <MenuIcon icon={ArrowRightLeft} />
                    Move to space
                    <Icon icon={ChevronRight} size={14} class="menu-chevron" />
                  </MenuSubTrigger>
                  <MenuSubContent>
                    <For each={otherSpaces()} keyed={(target) => target.id}>
                      {(target) => (
                        <MenuItem
                          value={`move-${target().id}`}
                          onSelect={() => app.moveTabToSpace(current().id, target().id)}
                        >
                          <MenuIcon icon={spaceIconNodes[target().icon]} />
                          {target().name}
                        </MenuItem>
                      )}
                    </For>
                  </MenuSubContent>
                </MenuSub>
              </Show>
            </Show>
            <Show when={inTabs()}>
              <MenuItem value="close-note" onSelect={() => app.closeTab(current().id)}>
                <MenuIcon icon={X} />
                Close tab
              </MenuItem>
            </Show>
            <Show when={app.copiedTag()}>
              {(copied) => (
                <Show when={realNote() && !copied().automatic}>
                  <MenuItem
                    value="paste-tag-on-note"
                    disabled={!app.ready() || hasTag(current(), copied().tag)}
                    onSelect={() => app.tagNote(current().id, copied().tag)}
                  >
                    <MenuIcon icon={ClipboardPaste} />
                    Paste tag “{copied().tag}”
                  </MenuItem>
                </Show>
              )}
            </Show>
            <Show when={realNote()}>
              <MenuItem
                value="delete-note"
                destructive
                onSelect={() => app.deleteNote(current().id)}
              >
                <MenuIcon icon={Trash2} />
                Delete note…
              </MenuItem>
            </Show>
          </>
        )}
      </Show>

      <Show when={branch()}>
        {(current) => {
          const look = () => state.branchLook(ctx().treeQuery!, current());
          return (
            <>
              <MenuItem
                value="new-branch-note"
                onSelect={() => state.newNoteIn(ctx().treeQuery!, current())}
              >
                <MenuIcon icon={Plus} />
                New note in {look().label}
              </MenuItem>
              <Show when={look().oneNote}>
                {(target) => (
                  <MenuItem
                    value="open-branch-in-onenote"
                    onSelect={() => void app.openInOneNote(target())}
                  >
                    <MenuIcon icon={BookOpen} />
                    Open in OneNote
                  </MenuItem>
                )}
              </Show>
            </>
          );
        }}
      </Show>

      <Show when={tag()}>
        {(current) => (
          <>
            <MenuItem
              value="use-tag"
              disabled={
                !state.partial() && !state.expectsOperand() && !state.parsed().match
              }
              onSelect={() => state.insertTag(current().tag)}
            >
              <MenuIcon icon={Search} />
              Use tag in query
            </MenuItem>
            <Show when={!current().automatic && activeNote()}>
              {(open) => (
                <MenuItem
                  value="toggle-tag"
                  disabled={!app.ready()}
                  onSelect={() => app.toggleTag(open().id, current().tag)}
                >
                  <MenuIcon icon={hasTag(open(), current().tag) ? X : Tag} />
                  {hasTag(open(), current().tag)
                    ? "Remove tag from open note"
                    : "Add tag to open note"}
                </MenuItem>
              )}
            </Show>
            <MenuSeparator />
            <TagMenuItems tag={current()} onDone={() => props.controller.close()} />
          </>
        )}
      </Show>

      {/* The general actions belong to the sidebar itself: a row's menu only
          offers what applies to that row. */}
      <Show when={!hasTarget()}>
        <MenuItem
          value="new-note"
          disabled={!app.ready()}
          onSelect={() => app.create("canvas")}
        >
          <MenuIcon icon={SquarePen} />
          New note
          <Kbd class="menu-kbd">{shortcutLabel("T")}</Kbd>
        </MenuItem>
        <MenuItem value="all-notes" onSelect={() => app.open(null)}>
          <MenuIcon icon={LayoutGrid} />
          All notes
          <Kbd class="menu-kbd">{shortcutLabel("O")}</Kbd>
        </MenuItem>
        <MenuItem value="search-tags" onSelect={() => state.focusSearch()}>
          <MenuIcon icon={Search} />
          Search
          <Kbd class="menu-kbd">{shortcutLabel("K")}</Kbd>
        </MenuItem>
        <MenuItem
          value="collapse-sidebar"
          onSelect={() => app.toggleSidebarCollapsed()}
        >
          <MenuIcon icon={app.sidebarCollapsed() ? PanelLeftOpen : PanelLeftClose} />
          {app.sidebarCollapsed() ? "Expand sidebar" : "Collapse sidebar"}
          <Kbd class="menu-kbd">{shortcutLabel("Shift+E")}</Kbd>
        </MenuItem>
        <MenuItem value="toggle-sidebar" onSelect={() => app.toggleSidebar()}>
          <MenuIcon icon={PanelLeft} />
          {app.sidebarMode() === "compact"
            ? "Disable compact mode"
            : "Enable compact mode"}
          <Kbd class="menu-kbd">{ctrlAltLabel("C")}</Kbd>
        </MenuItem>
        <MenuItem value="toggle-tab-layout" onSelect={() => app.toggleTabLayout()}>
          <MenuIcon icon={PanelTop} />
          {app.tabLayout() === "horizontal"
            ? "Show tabs in sidebar"
            : "Show tabs on top"}
          <Kbd class="menu-kbd">{shortcutLabel("Shift+H")}</Kbd>
        </MenuItem>
        <Show when={state.canSave()}>
          <MenuItem value="save-query" onSelect={() => state.saveQuery()}>
            <MenuIcon icon={BookmarkPlus} />
            Save current query
          </MenuItem>
        </Show>
        <MenuItem value="add-tag" onSelect={() => app.addCategory()}>
          <MenuIcon icon={Tags} />
          Add tag…
        </MenuItem>
        <MenuItem
          value="edit-theme"
          onSelect={() => app.openThemeEditor()}
        >
          <MenuIcon icon={Palette} />
          Edit theme…
        </MenuItem>
        <MenuItem value="new-space" onSelect={() => app.addSpace()}>
          <MenuIcon icon={SquarePlus} />
          New space
        </MenuItem>
      </Show>
    </MenuContent>
  );
}
