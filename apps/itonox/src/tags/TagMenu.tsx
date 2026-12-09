/** @jsxImportSource @solidjs/web */
import {
  createMenuController,
  Menu,
  MenuContent,
  MenuContextTrigger,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
} from "@ui-sdk/solid/menu";
import {
  Check,
  ChevronRight,
  ClipboardPaste,
  Copy,
  SlidersHorizontal,
  Trash2,
} from "lucide";
import { For, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useApp } from "../app/context";
import {
  tagColorClass,
  tagColorName,
  tagForeground,
  tagHues,
  tagPalette,
  tagShades,
  type Category,
  type TagColor,
} from "../sidebarModel";
import { Icon } from "../ui/Icon";
import { MenuIcon } from "../ui/MenuIcon";
import "./tags.css";

const gridKeys = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
  "Enter",
  " ",
]);

/**
 * Every Tailwind color as a hue × shade grid, like tailwindcss.com/docs/colors.
 * Arrow keys move between swatches; Enter, Space or a click picks one.
 */
export function TagColorPicker(props: {
  value: TagColor;
  onPick: (color: TagColor) => void;
  autoFocus?: boolean;
}) {
  let grid!: HTMLDivElement;

  onSettled(() => {
    if (props.autoFocus)
      grid
        .querySelector<HTMLElement>(`[data-color="${props.value}"]`)
        ?.focus();
    // Handled natively: a menu around the grid listens for arrow keys on its
    // own element, so stop them here before it does.
    const onKeyDown = (event: KeyboardEvent) => {
      if (!gridKeys.has(event.key)) return;
      event.stopPropagation();
      const color = (event.target as HTMLElement).dataset.color;
      const index = tagPalette.indexOf(color as TagColor);
      if (index < 0) return;
      const columns = tagShades.length;
      const rowStart = index - (index % columns);
      const next = {
        ArrowLeft: index % columns ? index - 1 : index,
        ArrowRight: (index + 1) % columns ? index + 1 : index,
        ArrowUp: index >= columns ? index - columns : index,
        ArrowDown: index + columns < tagPalette.length ? index + columns : index,
        Home: rowStart,
        End: rowStart + columns - 1,
      }[event.key];
      if (next === undefined) return; // Enter and Space click the swatch.
      event.preventDefault();
      grid
        .querySelector<HTMLElement>(`[data-color="${tagPalette[next]}"]`)
        ?.focus();
    };
    grid.addEventListener("keydown", onKeyDown);
    return () => grid.removeEventListener("keydown", onKeyDown);
  });

  return (
    <div
      ref={grid}
      class="tag-color-grid"
      role="group"
      aria-label="Tag colors"
      onClick={(event) => {
        const swatch = (event.target as Element).closest<HTMLElement>(
          "[data-color]",
        );
        if (swatch) props.onPick(swatch.dataset.color as TagColor);
      }}
    >
      <span class="tag-color-shade" aria-hidden="true" />
      <For each={tagShades}>
        {(shade) => (
          <span class="tag-color-shade" aria-hidden="true">
            {shade}
          </span>
        )}
      </For>
      <For each={tagHues}>
        {(hue) => (
          <>
            <span class="tag-color-hue" aria-hidden="true">
              {hue}
            </span>
            <For each={tagShades}>
              {(shade) => {
                const color: TagColor = `${hue}-${shade}`;
                return (
                  <button
                    type="button"
                    data-color={color}
                    class={`tag-swatch ${tagColorClass(color)} ${tagForeground(color)}`}
                    aria-label={tagColorName(color)}
                    title={tagColorName(color)}
                    aria-pressed={color === props.value ? "true" : "false"}
                    tabindex={color === props.value ? 0 : -1}
                  >
                    <Show when={color === props.value}>
                      <Icon icon={Check} size={11} strokeWidth={3} />
                    </Show>
                  </button>
                );
              }}
            </For>
          </>
        )}
      </For>
    </div>
  );
}

/**
 * The tag actions shared by every tag context menu: copy, paste appearance,
 * change color, customize and delete. Render inside a `MenuContent`;
 * `onDone` closes the menu after a color is picked from the grid.
 */
export function TagMenuItems(props: { tag: Category; onDone: () => void }) {
  const app = useApp();
  return (
    <>
      <MenuItem
        value="copy-tag"
        onSelect={() => {
          app.setCopiedTag(props.tag);
          void navigator.clipboard?.writeText(props.tag.tag).catch(() => {});
        }}
      >
        <MenuIcon icon={Copy} />
        Copy tag
      </MenuItem>
      <MenuItem
        value="paste-tag-style"
        disabled={
          !app.copiedTag() ||
          (app.copiedTag()!.color === props.tag.color &&
            app.copiedTag()!.icon === props.tag.icon)
        }
        onSelect={() => {
          const copied = app.copiedTag();
          if (!copied) return;
          app.setTagAppearance(props.tag.tag, {
            color: copied.color,
            icon: copied.icon,
          });
        }}
      >
        <MenuIcon icon={ClipboardPaste} />
        Paste color and icon
      </MenuItem>
      <MenuSeparator />
      <MenuSub>
        <MenuSubTrigger>
          <MenuIcon>
            <span class={`tag-dot ${tagColorClass(props.tag.color)}`} />
          </MenuIcon>
          Change color
          <Icon icon={ChevronRight} size={14} class="menu-chevron" />
        </MenuSubTrigger>
        <MenuSubContent class="tag-color-menu">
          <TagColorPicker
            value={props.tag.color}
            autoFocus
            onPick={(color) => {
              app.setTagAppearance(props.tag.tag, { color });
              props.onDone();
            }}
          />
        </MenuSubContent>
      </MenuSub>
      <MenuItem
        value="customize-tag"
        onSelect={() => app.setEditingTag(props.tag.tag)}
      >
        <MenuIcon icon={SlidersHorizontal} />
        Customize tag…
      </MenuItem>
      <Show when={!props.tag.automatic}>
        <MenuItem
          value="delete-tag"
          destructive
          onSelect={() => app.deleteTag(props.tag.tag)}
        >
          <MenuIcon icon={Trash2} />
          Delete tag…
        </MenuItem>
      </Show>
    </>
  );
}

/**
 * A tag element with its own right-click menu: `items` first, then the tag
 * actions. `trigger` renders the element; spread the props it receives onto
 * it so the context menu stays connected:
 *
 *   <TagContextMenu tag={tag} trigger={(p) => <button {...p}>#{tag.tag}</button>} />
 */
export function TagContextMenu(props: {
  tag: Category;
  trigger: (props: Record<string, unknown>) => JSX.Element;
  items?: JSX.Element;
}) {
  const menu = createMenuController();
  return (
    <Menu controller={menu}>
      <MenuContextTrigger render={(part) => props.trigger(part)} />
      <MenuContent>
        {props.items}
        <TagMenuItems tag={props.tag} onDone={() => menu.close()} />
      </MenuContent>
    </Menu>
  );
}
