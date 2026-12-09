import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { AddTagInput } from "./AddTagInput";
import type { Category } from "./sidebarModel";

beforeEach(() => {
  Element.prototype.checkVisibility ??= () => true;
  Element.prototype.getAnimations ??= () => [];
  Element.prototype.scrollIntoView ??= () => {};
  Object.assign(document.fonts, {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
});

const categories: Category[] = [
  { tag: "work", color: "sky-500", icon: "Tag" },
  { tag: "Personal", color: "rose-500", icon: "Heart" },
  { tag: "planning", color: "lime-500", icon: "Tag" },
  { tag: "date:2026-12-09", color: "slate-500", icon: "Calendar", automatic: true },
];

function setup() {
  const onAdd = vi.fn();
  render(
    <AddTagInput categories={categories} noteTags={["work"]} onAdd={onAdd} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Add tag" }));
  const input = screen.getByRole("combobox", { name: "New tag" });
  return { onAdd, input };
}

test("the plus badge opens a blank tag that suggests other existing tags", () => {
  const { onAdd, input } = setup();
  expect(input).toHaveFocus();
  fireEvent.input(input, { target: { value: "p" } });
  expect(screen.getByRole("option", { name: "Personal" })).toBeTruthy();
  expect(screen.getByRole("option", { name: "planning" })).toBeTruthy();
  expect(screen.queryByRole("option", { name: "work" })).toBeNull();
  expect(screen.queryByRole("option", { name: /date:/ })).toBeNull();

  fireEvent.input(input, { target: { value: "pers" } });
  fireEvent.keyDown(input, { key: "Tab" });
  expect(input).toHaveValue("Personal");
  fireEvent.keyDown(input, { key: "Enter" });
  expect(onAdd).toHaveBeenCalledWith("Personal");
  expect(screen.getByRole("button", { name: "Add tag" })).toBeTruthy();
});

test("a name that matches nothing creates a new tag", () => {
  const { onAdd, input } = setup();
  fireEvent.input(input, { target: { value: "Road Map" } });
  expect(
    screen.getByRole("option", { name: "Create tag “road-map”" }),
  ).toBeTruthy();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(onAdd).toHaveBeenCalledWith("road-map");
});

test("Escape leaves without adding", () => {
  const { onAdd, input } = setup();
  fireEvent.keyDown(input, { key: "Escape" });
  fireEvent.keyDown(input, { key: "Escape" });
  expect(onAdd).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Add tag" })).toBeTruthy();
});

test("clicking a suggestion adds it", () => {
  const { onAdd, input } = setup();
  fireEvent.input(input, { target: { value: "plan" } });
  fireEvent.click(screen.getByRole("option", { name: "planning" }));
  expect(onAdd).toHaveBeenCalledWith("planning");
});

test("Enter adds the best suggestion for a partial name", () => {
  const { onAdd, input } = setup();
  fireEvent.input(input, { target: { value: "pla" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(onAdd).toHaveBeenCalledWith("planning");
});
