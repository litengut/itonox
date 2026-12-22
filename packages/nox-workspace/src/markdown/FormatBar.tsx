/** @jsxImportSource @solidjs/web */
import { redo, undo } from "@codemirror/commands";
import { openSearchPanel } from "@codemirror/search";
import type { Command } from "@codemirror/view";
import { Select } from "@nox/ui/Select";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@nox/ui/Menu";
import { MenuIcon } from "@nox/ui/MenuIcon";
import { Icon, type IconNode } from "@nox/ui/Icon";
import { shortcutLabel } from "@nox/ui/Kbd";
import {
  Bold,
  Braces,
  Code,
  Component,
  Ellipsis,
  Highlighter,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Search,
  Brackets,
  Strikethrough,
  Table2,
  Undo2,
} from "lucide";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { insertSolidBlockCommand } from "./blocks";
import type { ToolbarState } from "./editor";
import { block, formats, shortcuts } from "./format";
import { useServices } from "@nox/core/extensions";

const commands = {
  ...formats,
  undo,
  redo,
  find: openSearchPanel,
  solid: insertSolidBlockCommand,
};
type Action = keyof typeof commands;
const keys: Partial<Record<Action, string>> = {
  ...shortcuts,
  undo: "Z",
  redo: "Shift+Z",
  find: "F",
};
const groups: [Action, IconNode, string][][] = [
  [
    ["bold", Bold, "Bold"],
    ["italic", Italic, "Italic"],
    ["strike", Strikethrough, "Strikethrough"],
    ["highlight", Highlighter, "Highlight"],
    ["code", Code, "Inline code"],
  ],
  [
    ["link", Link2, "Link"],
    ["wiki", Brackets, "Link to note"],
  ],
  [
    ["bullet", List, "Bullet list"],
    ["number", ListOrdered, "Numbered list"],
    ["task", ListChecks, "Task list"],
    ["quote", Quote, "Quote"],
  ],
  [
    ["fence", Braces, "Code block"],
    ["solid", Component, "Solid block"],
    ["table", Table2, "Insert table"],
    ["rule", Minus, "Divider"],
  ],
  [
    ["undo", Undo2, "Undo"],
    ["redo", Redo2, "Redo"],
    ["find", Search, "Find and replace"],
  ],
];

const actions = groups.flatMap((group) =>
  group.map(([name, icon, label], index) => ({
    name,
    icon,
    label,
    start: index === 0,
    title: keys[name] ? `${label}  ${shortcutLabel(keys[name]!)}` : label,
  })),
);

export function FormatBar(props: {
  state?: ToolbarState;
  run: (command: Command) => void;
}) {
  const { library } = useServices();
  let bar!: HTMLDivElement;
  const [width, setWidth] = createSignal(0);
  onSettled(() => {
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    observer.observe(bar);
    return () => observer.disconnect();
  });

  // Fit a single row between the title and mode switch, reserving one
  // button for overflow only when the full set doesn't fit.
  const layout = createMemo(() => {
    const space = width();
    const heading = space < 558 ? 56 : 88;
    const size = space >= 665 ? 30 : 25;
    let used = heading;
    let count = 0;
    for (const action of actions) {
      used += size + (action.start ? 9 : 0);
      if (used + (count === actions.length - 1 ? 0 : size) > space) break;
      count++;
    }
    return { heading, size, count };
  });
  const disabled = (name: Action) =>
    (name === "undo" || name === "redo") && !props.state?.[name];
  let pickedHeading = false;
  const level = () =>
    Array.from(props.state?.active ?? []).find((value) =>
      /^h\d$/.test(value),
    ) ?? "paragraph";

  return (
    <div
      ref={bar}
      class="md-format"
      role="group"
      aria-label="Format Markdown"
      inert={library.busy()}
      style={{ "--tool-size": `${layout().size}px` }}
    >
      <div class="md-heading" style={{ width: `${layout().heading}px` }}>
        <Select
          label="Heading level"
          // After a pick, hand focus back to the text; Escape leaves it on the trigger.
          onClosed={() => {
            if (!pickedHeading) return;
            pickedHeading = false;
            props.run(() => true);
          }}
          class="h-[29px] w-full bg-transparent px-2 text-xs font-medium hover:bg-hover"
          value={level()}
          options={[
            { value: "paragraph", label: "Text" },
            ...[1, 2, 3, 4, 5, 6].map((n) => ({
              value: `h${n}`,
              label: layout().heading === 56 ? `H${n}` : `Heading ${n}`,
            })),
          ]}
          onChange={(value) => {
            pickedHeading = true;
            props.run(block(value));
          }}
        />
      </div>
      <For each={actions.slice(0, layout().count)}>
        {({ name, icon, label, title, start }) => (
          <>
            <Show when={start}>
              <span class="md-divider" />
            </Show>
            <button
              type="button"
              aria-label={label}
              title={title}
              aria-pressed={
                name in formats
                  ? props.state?.active.has(name)
                    ? "true"
                    : "false"
                  : undefined
              }
              disabled={disabled(name)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => props.run(commands[name])}
            >
              <Icon icon={icon} size={16} strokeWidth={1.85} />
            </button>
          </>
        )}
      </For>
      <Show when={layout().count < actions.length}>
        <Menu>
          <MenuTrigger
            aria-label="More Markdown tools"
            title="More Markdown tools"
          >
            <Icon icon={Ellipsis} size={17} />
          </MenuTrigger>
          <MenuContent align="end" sideOffset={7}>
            <For each={actions.slice(layout().count)}>
              {({ name, icon, label }) => (
                <MenuItem
                  value={name}
                  disabled={disabled(name)}
                  onSelect={() => props.run(commands[name])}
                >
                  <MenuIcon icon={icon} />
                  {label}
                </MenuItem>
              )}
            </For>
          </MenuContent>
        </Menu>
      </Show>
    </div>
  );
}
