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
  AppWindow,
  ArrowRightLeft,
  ArrowUpRight,
  BookmarkX,
  Check,
  ChevronRight,
  ClipboardPaste,
  Group,
  LayoutGrid,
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
import { customQuery } from "@nox/query/savedQueries";
import {
  customThemeFromLook,
  spaceIcons,
  spaceThemeNames,
  spaceThemes,
  withLookTheme,
} from "../themes";
import { queryPoints } from "@nox/query/points";
import { hasTag } from "@nox/query/tags";
import { normalizeTag } from "@nox/query/tagQuery";
import { TagMenuItems } from "@nox/properties/ui/TagMenu";
import { Icon } from "@nox/ui/Icon";
import { Kbd, shortcutLabel } from "@nox/ui/Kbd";
import { MenuIcon } from "@nox/ui/MenuIcon";
import { spaceIconNode, spaceIconNodes } from "../model";
import { useSidebar } from "../state";
import { spaceTint } from "../tint";
import { useServices } from "@nox/core/extensions";

/** The sidebar's context menu: what's offered depends on the row under the pointer. */
export function SidebarMenu(props: {
  controller: { close: () => boolean };
}) {
  const services = useServices();
  const state = useSidebar();
  const ctx = state.context;

  const query = () =>
    ctx().expression
      ? services.savedQueries.all().find(({ expression }) => expression === ctx().expression)
      : undefined;
  const tab = () => {
    const key = ctx().noteId;
    return key ? services.spaces.tabOf(key) : undefined;
  };
  const tag = () => {
    const name = ctx().tag;
    return name
      ? services.tags
          .tagOptions()
          .find((item) => normalizeTag(item.name) === normalizeTag(name))
      : undefined;
  };
  const branch = () =>
    ctx().treeBranch && ctx().treeQuery
      ? state.branchNode(ctx().treeQuery!, ctx().treeBranch!)
      : undefined;
  const space = () =>
    ctx().spaceId
      ? services.spaces.state().spaces.find(({ id }) => id === ctx().spaceId)
      : undefined;
  const hasTarget = () => !!(query() || tab() || tag() || branch() || space());
  const realNote = () => {
    const current = tab();
    return current?.ref.type === "note" ? services.notes.byId().get(current.ref.id) : undefined;
  };
  const inTabs = () => services.spaces.tabs().some(({ key }) => key === tab()?.key);
  const pinned = () => services.spaces.pinned().some(({ key }) => key === tab()?.key);
  const essential = () => services.spaces.essentials().some(({ key }) => key === tab()?.key);
  const otherSpaces = () =>
    services.spaces.state().spaces.filter(({ id }) => id !== services.spaces.active().id);
  const activeNote = () => services.spaces.activeNote();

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
                <MenuIcon icon={spaceIconNode(current().icon)} />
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
                      onSelect={() => services.spaces.edit(current().id, (space) => ({ ...space, icon: name }))}
                    >
                      <Icon icon={spaceIconNodes[name]} size={16} />
                    </MenuItem>
                  )}
                </For>
              </MenuSubContent>
            </MenuSub>
            <MenuItem
              value="edit-space-theme"
              onSelect={() => services.sidebar.openThemeEditor(current().id)}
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
                        services.spaces.edit(current().id, (space) => ({
                          ...space,
                          look: withLookTheme(current().look, name),
                        }))
                      }
                    >
                      <MenuIcon>
                        <span
                          class="theme-swatch"
                          style={`--sw-h:${spaceThemes[name].h};--sw-c:${spaceThemes[name].c}`}
                        />
                      </MenuIcon>
                      {spaceThemes[name].label}
                      <Show
                        when={
                          !customThemeFromLook(current().look) &&
                          current().look.theme === name
                        }
                      >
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
              disabled={services.spaces.state().spaces.length < 2}
              onSelect={() => services.spaces.remove(current().id)}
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
                services.ui.ask({
                  title: "Rename query",
                  label: "Query name",
                  value: current().name,
                  confirm: (value) => {
                    const name = value.trim();
                    if (!name) throw new Error("Enter a query name.");
                    services.savedQueries.update((items) =>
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
            <For each={customQuery(current().expression)?.actions?.() ?? []}>
              {(action) => (
                <MenuItem value={action.id} onSelect={action.run}>
                  <MenuIcon icon={action.icon} />
                  {action.label}
                </MenuItem>
              )}
            </For>
            <Show when={!customQuery(current().expression)}>
            <MenuItem
              value="edit-query"
              onSelect={() => state.loadSavedQuery(current().expression)}
            >
              <MenuIcon icon={TextCursorInput} />
              Open in search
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
                <For each={services.properties.visible().map((entry) => entry.property)}>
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
            </Show>
            <MenuItem
              value="remove-query"
              onSelect={() => {
                const expression = current().expression;
                services.savedQueries.update((items) =>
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

      <Show when={tab()}>
        {(current) => (
          <>
            <MenuItem value="open-note" onSelect={() => services.spaces.open(current().ref)}>
              <MenuIcon icon={ArrowUpRight} />
              {realNote() ? "Open note" : "Open"}
            </MenuItem>
            <MenuItem
              value="keep-note"
              onSelect={() => services.spaces.open(current().ref, { keep: true })}
            >
              <MenuIcon icon={AppWindow} />
              Keep tab open
            </MenuItem>
            <For
              each={(() => {
                const real = realNote();
                if (!real) return [];
                const owner = customQuery(ctx().treeQuery ?? "");
                return owner ? owner.noteActions?.(real) ?? [] :
                  queryPoints.treeDecorators.items().flatMap((item) => item.noteActions?.(real) ?? []);
              })()}
            >
              {(action) => (
                <MenuItem value={`note-action-${action.id}`} onSelect={action.run}>
                  <MenuIcon icon={action.icon} />
                  {action.label}
                  <Show when={action.shortcut}>
                    {(key) => <Kbd class="menu-kbd">{shortcutLabel(key().toUpperCase())}</Kbd>}
                  </Show>
                </MenuItem>
              )}
            </For>
              <MenuItem
                value="pin-note"
                onSelect={() => services.spaces.togglePin(current().key)}
              >
                <MenuIcon icon={pinned() ? PinOff : Pin} />
                {pinned() ? "Unpin from space" : "Pin in space"}
              </MenuItem>
              <MenuItem
                value="essential-note"
                onSelect={() => services.spaces.toggleEssential(current().key)}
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
                          onSelect={() => services.spaces.moveToSpace(current().key, target().id)}
                        >
                          <MenuIcon icon={spaceIconNode(target().icon)} />
                          {target().name}
                        </MenuItem>
                      )}
                    </For>
                  </MenuSubContent>
                </MenuSub>
              </Show>
            <Show when={inTabs()}>
              <MenuItem value="close-note" onSelect={() => services.spaces.close(current().key)}>
                <MenuIcon icon={X} />
                Close tab
              </MenuItem>
            </Show>
            <Show when={services.tags.copiedTag()}>
              {(copied) => (
                <Show when={realNote()}>
                  {(real) => (
                    <MenuItem
                      value="paste-tag-on-note"
                      disabled={!services.library.ready() || hasTag(real(), copied().name)}
                      onSelect={() => services.tags.tagNote(real().id, copied().name)}
                    >
                      <MenuIcon icon={ClipboardPaste} />
                      Paste tag “{copied().name}”
                    </MenuItem>
                  )}
                </Show>
              )}
            </Show>
            <Show when={realNote()}>
              {(real) => (
                <MenuItem
                  value="delete-note"
                  destructive
                  onSelect={() => services.notes.remove(real().id, { ask: true })}
                >
                  <MenuIcon icon={Trash2} />
                  Delete note…
                </MenuItem>
              )}
            </Show>
          </>
        )}
      </Show>

      <Show when={branch()}>
        {(current) => {
          const look = () => state.branchLook(ctx().treeQuery!, current());
          return (
            <>
              <Show when={look().create || !customQuery(ctx().treeQuery!)}>
              <MenuItem
                value="new-branch-note"
                onSelect={() => state.newNoteIn(ctx().treeQuery!, current())}
              >
                <MenuIcon icon={Plus} />
                New note in {look().label}
              </MenuItem>
              </Show>
              <For each={look().actions ?? []}>
                {(action) => (
                  <MenuItem value={`branch-action-${action.id}`} onSelect={action.run}>
                    <MenuIcon icon={action.icon} />
                    {action.label}
                    <Show when={action.shortcut}>
                      {(key) => <Kbd class="menu-kbd">{shortcutLabel(key().toUpperCase())}</Kbd>}
                    </Show>
                  </MenuItem>
                )}
              </For>
            </>
          );
        }}
      </Show>

      <Show when={tag()}>
        {(current) => (
          <>
            <MenuItem
              value="use-tag"
              onSelect={() => state.insertTag(current().name)}
            >
              <MenuIcon icon={Search} />
              Use tag in query
            </MenuItem>
            <Show when={activeNote()}>
              {(open) => (
                <MenuItem
                  value="toggle-tag"
                  disabled={!services.library.ready()}
                  onSelect={() => services.tags.toggleTag(open().id, current().name)}
                >
                  <MenuIcon icon={hasTag(open(), current().name) ? X : Tag} />
                  {hasTag(open(), current().name)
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
          disabled={!services.library.ready()}
          onSelect={() => services.notes.createAndOpen("canvas")}
        >
          <MenuIcon icon={SquarePen} />
          New note
          <Kbd class="menu-kbd">{services.commands.keyLabel("notes.newCanvas")}</Kbd>
        </MenuItem>
        <MenuItem value="all-notes" onSelect={() => services.spaces.open(null)}>
          <MenuIcon icon={LayoutGrid} />
          All notes
          <Kbd class="menu-kbd">{services.commands.keyLabel("workbench.allNotes")}</Kbd>
        </MenuItem>
        <MenuItem value="search-tags" onSelect={() => state.focusSearch()}>
          <MenuIcon icon={Search} />
          Search
          <Kbd class="menu-kbd">{services.commands.keyLabel("workbench.palette")}</Kbd>
        </MenuItem>
        <MenuItem
          value="collapse-sidebar"
          onSelect={() => services.sidebar.toggleCollapsed()}
        >
          <MenuIcon icon={services.sidebar.collapsed() ? PanelLeftOpen : PanelLeftClose} />
          {services.sidebar.collapsed() ? "Expand sidebar" : "Collapse sidebar"}
          <Kbd class="menu-kbd">{services.commands.keyLabel("sidebar.toggleCollapsed")}</Kbd>
        </MenuItem>
        <MenuItem value="toggle-sidebar" onSelect={() => services.sidebar.toggleCompact()}>
          <MenuIcon icon={PanelLeft} />
          {services.sidebar.mode() === "compact"
            ? "Disable compact mode"
            : "Enable compact mode"}
          <Kbd class="menu-kbd">{services.commands.keyLabel("sidebar.toggleCompact")}</Kbd>
        </MenuItem>
        <MenuItem value="toggle-tab-layout" onSelect={() => services.sidebar.toggleTabLayout()}>
          <MenuIcon icon={PanelTop} />
          {services.sidebar.tabLayout() === "horizontal"
            ? "Show tabs in sidebar"
            : "Show tabs on top"}
          <Kbd class="menu-kbd">{shortcutLabel("Shift+H")}</Kbd>
        </MenuItem>
        <MenuItem value="add-tag" onSelect={() => services.tags.promptAddTag()}>
          <MenuIcon icon={Tags} />
          Add tag…
        </MenuItem>
        <MenuItem
          value="edit-theme"
          onSelect={() => services.sidebar.openThemeEditor()}
        >
          <MenuIcon icon={Palette} />
          Edit theme…
        </MenuItem>
        <MenuItem value="new-space" onSelect={() => services.spaces.create()}>
          <MenuIcon icon={SquarePlus} />
          New space
        </MenuItem>
      </Show>
    </MenuContent>
  );
}
