/** @jsxImportSource @solidjs/web */
import {
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
} from "@ui-sdk/solid/menu";
import { Check, ChevronRight } from "lucide";
import { For, Show } from "solid-js";
import { useApp } from "../app/context";
import {
  spaceIcons,
  spaceThemeNames,
  spaceThemes,
} from "../app/spaces";
import { activityTabId } from "../notes";
import { normalizeTag } from "../tagQuery";
import { TagMenuItems } from "../tags/TagMenu";
import { Icon } from "../ui/Icon";
import { Kbd, shortcutLabel } from "../ui/Kbd";
import { hasTag, spaceIconNodes } from "./model";
import { tabNote, useSidebar } from "./state";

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
  const section = () =>
    ctx().treeBranch ? state.oneNoteSections().get(ctx().treeBranch!) : undefined;
  const space = () =>
    ctx().spaceId
      ? app.spaces().find(({ id }) => id === ctx().spaceId)
      : undefined;
  const hasTarget = () => !!(query() || note() || tag() || section() || space());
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
              Rename space
            </MenuItem>
            <MenuSub>
              <MenuSubTrigger>
                <Icon icon={spaceIconNodes[current().icon]} size={14} />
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
            <MenuSub>
              <MenuSubTrigger>
                <span
                  class="theme-swatch"
                  style={`--sw-h:${spaceThemes[current().theme].h};--sw-c:${spaceThemes[current().theme].c}`}
                />
                Change color
                <Icon icon={ChevronRight} size={14} class="menu-chevron" />
              </MenuSubTrigger>
              <MenuSubContent>
                <For each={spaceThemeNames}>
                  {(name) => (
                    <MenuItem
                      value={`theme-${name}`}
                      onSelect={() => app.editSpace(current().id, { theme: name })}
                    >
                      <span
                        class="theme-swatch"
                        style={`--sw-h:${spaceThemes[name].h};--sw-c:${spaceThemes[name].c}`}
                      />
                      {spaceThemes[name].label}
                      <Show when={current().theme === name}>
                        <Icon icon={Check} size={13} class="menu-chevron" />
                      </Show>
                    </MenuItem>
                  )}
                </For>
              </MenuSubContent>
            </MenuSub>
            <MenuItem
              value="toggle-onenote"
              onSelect={() =>
                app.editSpace(current().id, { showOneNote: !current().showOneNote })
              }
            >
              {current().showOneNote
                ? "Hide OneNote notebooks"
                : "Show OneNote notebooks"}
            </MenuItem>
            <MenuItem
              value="delete-space"
              destructive
              disabled={app.spaces().length < 2}
              onSelect={() => app.deleteSpace(current().id)}
            >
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
              Rename query…
            </MenuItem>
            <MenuItem
              value="edit-query"
              onSelect={() => state.updateQuery(current().expression)}
            >
              Load into search
            </MenuItem>
            <MenuItem
              value="toggle-query-tree"
              onSelect={() => {
                const expression = current().expression;
                app.setSavedQueries((items) =>
                  items.map((item) =>
                    item.expression === expression
                      ? { ...item, tree: !item.tree }
                      : item,
                  ),
                );
              }}
            >
              {current().tree ? "Show as list" : "Show as tree"}
            </MenuItem>
            <MenuItem
              value="combine-and"
              disabled={!state.draft() || !state.parsed().match}
              onSelect={() => state.combineSaved(current().expression, "&")}
            >
              Combine with AND
            </MenuItem>
            <MenuItem
              value="combine-or"
              disabled={!state.draft() || !state.parsed().match}
              onSelect={() => state.combineSaved(current().expression, "|")}
            >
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
              Remove saved query
            </MenuItem>
          </>
        )}
      </Show>

      <Show when={note()}>
        {(current) => (
          <>
            <MenuItem value="open-note" onSelect={() => app.open(current().id)}>
              Open note
            </MenuItem>
            <MenuItem
              value="keep-note"
              onSelect={() => app.open(current().id, undefined, true)}
            >
              Keep note open
            </MenuItem>
            <Show when={realNote()}>
              <MenuItem
                value="pin-note"
                onSelect={() => app.togglePin(current().id)}
              >
                {pinned() ? "Unpin from space" : "Pin in space"}
              </MenuItem>
              <MenuItem
                value="essential-note"
                onSelect={() => app.toggleEssential(current().id)}
              >
                {essential() ? "Remove from Essentials" : "Add to Essentials"}
              </MenuItem>
              <Show when={otherSpaces().length > 0 && (inTabs() || pinned())}>
                <MenuSub>
                  <MenuSubTrigger>
                    Move to space
                    <Icon icon={ChevronRight} size={14} class="menu-chevron" />
                  </MenuSubTrigger>
                  <MenuSubContent>
                    <For each={otherSpaces()}>
                      {(target) => (
                        <MenuItem
                          value={`move-${target.id}`}
                          onSelect={() => app.moveTabToSpace(current().id, target.id)}
                        >
                          <Icon icon={spaceIconNodes[target.icon]} size={14} />
                          {target.name}
                        </MenuItem>
                      )}
                    </For>
                  </MenuSubContent>
                </MenuSub>
              </Show>
            </Show>
            <Show when={inTabs()}>
              <MenuItem value="close-note" onSelect={() => app.closeTab(current().id)}>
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
                Delete note…
              </MenuItem>
            </Show>
          </>
        )}
      </Show>

      <Show when={section()}>
        {(current) => (
          <MenuItem
            value="new-onenote-note"
            onSelect={() => app.createInOneNote(current())}
          >
            New note in {current().sectionName}
          </MenuItem>
        )}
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
              Use tag in query
            </MenuItem>
            <Show when={!current().automatic && activeNote()}>
              {(open) => (
                <MenuItem
                  value="toggle-tag"
                  disabled={!app.ready()}
                  onSelect={() => app.toggleTag(open().id, current().tag)}
                >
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

      <Show when={hasTarget()}>
        <MenuSeparator />
      </Show>
      <MenuItem
        value="new-note"
        disabled={!app.ready()}
        onSelect={() => app.create("canvas")}
      >
        New note
        <Kbd class="menu-kbd">{shortcutLabel("T")}</Kbd>
      </MenuItem>
      <MenuItem value="all-notes" onSelect={() => app.open(null)}>
        All notes
      </MenuItem>
      <MenuItem value="search-tags" onSelect={() => state.focusSearch()}>
        Search
      </MenuItem>
      <MenuItem
        value="collapse-sidebar"
        onSelect={() => app.toggleSidebarCollapsed()}
      >
        {app.sidebarCollapsed() ? "Expand sidebar" : "Collapse sidebar"}
        <Kbd class="menu-kbd">Ctrl+Alt+Z</Kbd>
      </MenuItem>
      <MenuItem value="toggle-sidebar" onSelect={() => app.toggleSidebar()}>
        {app.sidebarMode() === "compact"
          ? "Disable compact mode"
          : "Enable compact mode"}
        <Kbd class="menu-kbd">Ctrl+Alt+C</Kbd>
      </MenuItem>
      <Show when={state.canSave()}>
        <MenuItem value="save-query" onSelect={() => state.saveQuery()}>
          Save current query
        </MenuItem>
      </Show>
      <MenuItem value="add-tag" onSelect={() => app.addCategory()}>
        Add tag…
      </MenuItem>
      <MenuItem value="new-space" onSelect={() => app.addSpace()}>
        New space
      </MenuItem>
    </MenuContent>
  );
}
