import {
  Fragment,
  memo,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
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
} from "@ui-sdk/react/menu";
import { Check, ChevronRight } from "lucide-react";
import {
  tagColorClass,
  tagColorName,
  tagForeground,
  tagHues,
  tagPalette,
  tagShades,
  type Category,
  type TagColor,
} from "./sidebarModel";

export type TagAppearance = Partial<Pick<Category, "color" | "icon">>;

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
 * The 286 swatches. Memoized on the selected color alone and free of
 * per-swatch handlers, so they render once per selection, not on every
 * parent render.
 */
const Swatches = memo(function Swatches({ value }: { value: TagColor }) {
  return (
    <>
      <span className="note-tag-color-shade" aria-hidden="true" />
      {tagShades.map((shade) => (
        <span key={shade} className="note-tag-color-shade" aria-hidden="true">
          {shade}
        </span>
      ))}
      {tagHues.map((hue) => (
        <Fragment key={hue}>
          <span className="note-tag-color-hue" aria-hidden="true">
            {hue}
          </span>
          {tagShades.map((shade) => {
            const color: TagColor = `${hue}-${shade}`;
            const name = tagColorName(color);
            const selected = color === value;
            return (
              <button
                key={color}
                type="button"
                data-color={color}
                className={`note-tag-swatch ${tagColorClass(color)} ${tagForeground(color)}`}
                aria-label={name}
                title={name}
                aria-pressed={selected}
                tabIndex={selected ? 0 : -1}
              >
                {selected && <Check aria-hidden="true" />}
              </button>
            );
          })}
        </Fragment>
      ))}
    </>
  );
});

/**
 * Every Tailwind color as a hue × shade grid, like tailwindcss.com/docs/colors.
 * Arrow keys move between swatches; Enter, Space or a click picks one.
 */
export function TagColorPicker({
  value,
  onPick,
  autoFocus,
}: {
  value: TagColor;
  onPick: (color: TagColor) => void;
  autoFocus?: boolean;
}) {
  const grid = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = grid.current;
    if (!element) return;
    if (autoFocus)
      element.querySelector<HTMLElement>(`[data-color="${value}"]`)?.focus();
    // Handled natively: a menu around the grid listens for arrow keys on
    // its own element, which runs before React's root listener would.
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
        ArrowDown:
          index + columns < tagPalette.length ? index + columns : index,
        Home: rowStart,
        End: rowStart + columns - 1,
      }[event.key];
      if (next === undefined) return; // Enter and Space click the swatch.
      event.preventDefault();
      element
        .querySelector<HTMLElement>(`[data-color="${tagPalette[next]}"]`)
        ?.focus();
    };
    element.addEventListener("keydown", onKeyDown);
    return () => element.removeEventListener("keydown", onKeyDown);
    // Focus only when the grid first appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      ref={grid}
      className="note-tag-color-grid"
      role="group"
      aria-label="Tag colors"
      onClick={(event) => {
        const swatch = (event.target as Element).closest<HTMLElement>(
          "[data-color]",
        );
        if (swatch) onPick(swatch.dataset.color as TagColor);
      }}
    >
      <Swatches value={value} />
    </div>
  );
}

/**
 * The tag actions shared by every tag context menu: copy, paste appearance,
 * change color, customize and delete. Render inside a `MenuContent`;
 * `onDone` closes the menu after a color is picked from the grid.
 */
export function TagMenuItems({
  tag,
  copiedTag,
  onCopyTag,
  onSetAppearance,
  onEditTag,
  onDeleteTag,
  onDone,
}: {
  tag: Category;
  copiedTag: Category | null;
  onCopyTag: (tag: Category) => void;
  onSetAppearance: (tag: string, appearance: TagAppearance) => void;
  onEditTag: (tag: string) => void;
  onDeleteTag?: (tag: string) => void;
  onDone: () => void;
}) {
  return (
    <>
      <MenuItem
        value="copy-tag"
        className="note-tag-menu-item"
        onSelect={() => {
          onCopyTag(tag);
          void navigator.clipboard?.writeText(tag.tag).catch(() => {});
        }}
      >
        Copy tag
      </MenuItem>
      <MenuItem
        value="paste-tag-style"
        className="note-tag-menu-item"
        disabled={
          !copiedTag ||
          (copiedTag.color === tag.color && copiedTag.icon === tag.icon)
        }
        onSelect={() => {
          if (!copiedTag) return;
          onSetAppearance(tag.tag, {
            color: copiedTag.color,
            icon: copiedTag.icon,
          });
        }}
      >
        Paste color and icon
      </MenuItem>
      <MenuSeparator className="note-context-separator" />
      <MenuSub>
        <MenuSubTrigger className="note-tag-menu-item">
          <span className={`note-tag-dot ${tagColorClass(tag.color)}`} />
          Change color
          <ChevronRight className="ms-auto" size={14} aria-hidden="true" />
        </MenuSubTrigger>
        <MenuSubContent className="note-tag-menu note-tag-color-menu">
          <TagColorPicker
            value={tag.color}
            autoFocus
            onPick={(color) => {
              onSetAppearance(tag.tag, { color });
              onDone();
            }}
          />
        </MenuSubContent>
      </MenuSub>
      <MenuItem
        value="customize-tag"
        className="note-tag-menu-item"
        onSelect={() => onEditTag(tag.tag)}
      >
        Customize tag…
      </MenuItem>
      {!tag.automatic && onDeleteTag && (
        <MenuItem
          value="delete-tag"
          className="note-tag-menu-item text-destructive"
          onSelect={() => onDeleteTag(tag.tag)}
        >
          Delete tag…
        </MenuItem>
      )}
    </>
  );
}

/** A tag element with its own right-click menu: `children` first, then the tag actions. */
export function TagContextMenu({
  trigger,
  label,
  children,
  ...items
}: Omit<Parameters<typeof TagMenuItems>[0], "onDone"> & {
  trigger: ReactElement;
  label: ReactNode;
  children?: ReactNode;
}) {
  const [menu] = useState(() => createMenuController());
  return (
    <Menu controller={menu}>
      <MenuContextTrigger render={trigger}>{label}</MenuContextTrigger>
      <MenuContent className="note-tag-menu">
        {children}
        <TagMenuItems {...items} onDone={() => menu.close()} />
      </MenuContent>
    </Menu>
  );
}
