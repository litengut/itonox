import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, expect, test, vi } from "vitest";
import { BadgeButton } from "./components/ui/badge";
import { TagColorPicker, TagContextMenu } from "./TagMenu";
import type { TagColor } from "./sidebarModel";

beforeEach(() => {
  Element.prototype.checkVisibility ??= () => true;
  Element.prototype.getAnimations ??= () => [];
  Object.assign(document.fonts, {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
});

test("a tag badge keeps its click and opens tag actions on right-click", () => {
  const click = vi.fn();
  const onSetAppearance = vi.fn();
  const onDeleteTag = vi.fn();
  const onCopyTag = vi.fn();
  const tag = { tag: "work", color: "sky-500", icon: "Tag" } as const;
  render(
    <TagContextMenu
      label="work"
      trigger={<BadgeButton type="button" onClick={click} />}
      tag={tag}
      copiedTag={{ tag: "home", color: "lime-300", icon: "Heart" }}
      onCopyTag={onCopyTag}
      onSetAppearance={onSetAppearance}
      onEditTag={vi.fn()}
      onDeleteTag={onDeleteTag}
    />,
  );
  const badge = screen.getByRole("button", { name: "work" });
  fireEvent.click(badge);
  expect(click).toHaveBeenCalledOnce();

  fireEvent.contextMenu(badge);
  fireEvent.click(screen.getByRole("menuitem", { name: "Copy tag" }));
  expect(onCopyTag).toHaveBeenCalledWith(tag);

  fireEvent.contextMenu(badge);
  fireEvent.click(
    screen.getByRole("menuitem", { name: "Paste color and icon" }),
  );
  expect(onSetAppearance).toHaveBeenCalledWith("work", {
    color: "lime-300",
    icon: "Heart",
  });

  fireEvent.contextMenu(badge);
  fireEvent.click(screen.getByRole("menuitem", { name: /Change color/ }));
  const current = screen.getByRole("button", { name: "Sky 500" });
  expect(current).toHaveAttribute("aria-pressed", "true");
  expect(current).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "Rose 200" }));
  expect(onSetAppearance).toHaveBeenCalledWith("work", { color: "rose-200" });
  expect(screen.queryByRole("menu")).toBeNull();

  fireEvent.contextMenu(badge);
  fireEvent.click(screen.getByRole("menuitem", { name: "Delete tag…" }));
  expect(onDeleteTag).toHaveBeenCalledWith("work");
});

test("the color grid moves by arrow keys and renders swatches once per pick", () => {
  const picked = vi.fn();
  function Picker() {
    const [color, setColor] = useState<TagColor>("sky-500");
    const [, setTick] = useState(0);
    return (
      <>
        <button type="button" onClick={() => setTick((n) => n + 1)}>
          rerender
        </button>
        <TagColorPicker
          value={color}
          onPick={(next) => {
            picked(next);
            setColor(next);
          }}
        />
      </>
    );
  }
  render(<Picker />);
  const sky = screen.getByRole("button", { name: "Sky 500" });
  sky.focus();
  fireEvent.keyDown(sky, { key: "ArrowRight" });
  expect(screen.getByRole("button", { name: "Sky 600" })).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
  expect(screen.getByRole("button", { name: "Blue 600" })).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: "Home" });
  expect(screen.getByRole("button", { name: "Blue 50" })).toHaveFocus();

  // Parent re-renders leave the 286 swatches alone.
  const swatch = screen.getByRole("button", { name: "Red 50" });
  fireEvent.click(screen.getByRole("button", { name: "rerender" }));
  expect(screen.getByRole("button", { name: "Red 50" })).toBe(swatch);

  fireEvent.click(screen.getByRole("button", { name: "Blue 50" }));
  expect(picked).toHaveBeenCalledWith("blue-50");
  expect(screen.getByRole("button", { name: "Blue 50" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});
