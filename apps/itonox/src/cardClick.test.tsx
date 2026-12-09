import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { BadgeButton } from "./components/ui/badge";
import { isCardBodyClick } from "./cardClick";
import { TagContextMenu } from "./TagMenu";

const popover = HTMLElement.prototype.showPopover;
beforeEach(() => {
  Element.prototype.checkVisibility ??= () => true;
  Element.prototype.getAnimations ??= () => [];
  Object.assign(document.fonts, {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  // Like Electron: with a top layer, menus render inside the card's DOM.
  HTMLElement.prototype.showPopover = function () {};
  HTMLElement.prototype.hidePopover ??= function () {};
});
afterEach(() => {
  HTMLElement.prototype.showPopover = popover;
});

test("clicks in a tag's context menu never open the card's note", () => {
  const openNote = vi.fn();
  render(
    <div
      data-testid="card"
      onClick={(event) => {
        if (isCardBodyClick(event)) openNote();
      }}
    >
      <p>Card body</p>
      <TagContextMenu
        label="work"
        trigger={<BadgeButton type="button" />}
        tag={{ tag: "work", color: "sky-500", icon: "Tag" }}
        copiedTag={null}
        onCopyTag={vi.fn()}
        onSetAppearance={vi.fn()}
        onEditTag={vi.fn()}
      />
    </div>,
  );
  const card = screen.getByTestId("card");
  fireEvent.contextMenu(screen.getByRole("button", { name: "work" }));
  const changeColor = screen.getByRole("menuitem", { name: /Change color/ });
  expect(card.contains(changeColor)).toBe(true);
  fireEvent.click(changeColor);
  fireEvent.click(screen.getByRole("button", { name: "Red 500" }));
  fireEvent.contextMenu(screen.getByRole("button", { name: "work" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Customize tag…" }));
  expect(openNote).not.toHaveBeenCalled();

  fireEvent.click(screen.getByText("Card body"));
  expect(openNote).toHaveBeenCalledOnce();
});
