import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import { FileText, PenLine } from "lucide-react";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { CommandPalette, type LayoutCommand } from "./CommandPalette";
import type { Note } from "./notes";

afterEach(() => vi.unstubAllGlobals());

test("searches commands and note content, and activates the highlighted result", async () => {
  Element.prototype.checkVisibility ??= () => true;
  Element.prototype.getAnimations ??= () => [];
  Element.prototype.scrollIntoView ??= () => {};
  vi.stubGlobal("CSS", { ...globalThis.CSS, supports: () => false });
  const agent = createAgent();
  const openNote = vi.fn();
  const createCanvas = vi.fn();
  const onOpenChange = vi.fn();
  const commands: LayoutCommand[] = [
    {
      group: "Quick actions",
      label: "New canvas",
      icon: PenLine,
      run: createCanvas,
    },
    {
      group: "Quick actions",
      label: "All notes",
      icon: FileText,
      run: vi.fn(),
    },
  ];
  const notes: Note[] = [
    {
      id: "launch",
      title: "April planning",
      kind: "markdown",
      markdown: "Get the launch checklist ready.",
      tags: ["work/launch"],
      updated: 1,
      elements: [],
      files: {},
    },
  ];

  function Palette() {
    const [query, setQuery] = useState("");
    return (
      <CommandPalette
        open
        query={query}
        onQueryChange={setQuery}
        onOpenChange={onOpenChange}
        commands={commands}
        notes={notes}
        categories={[{ tag: "work/launch", icon: "Flag", color: "slate-500" }]}
        onOpenNote={openNote}
        shortcutLabel={(shortcut) => shortcut}
      />
    );
  }

  render(<Palette />);
  const input = screen.getByRole("combobox", {
    name: "Search notes and commands",
  });
  expect(
    agent.snapshot().some(({ label }) => label === "Search notes and commands"),
  ).toBe(true);
  await waitFor(() => expect(input).toHaveFocus());
  expect(screen.queryByText("No matches")).toBeNull();

  fireEvent.input(input, { target: { value: "cheklist #launch" } });
  const highlight = screen.getByText("#launch", { selector: "mark" });
  expect(highlight.parentElement).toHaveAttribute("aria-hidden", "true");
  expect(highlight.querySelector("svg")).toHaveAttribute(
    "data-tag-icon",
    "Flag",
  );
  const tagColor = highlight.style.getPropertyValue("--palette-tag-color");
  expect(tagColor).toMatch(/^var\(--color-[a-z]+-500\)$/);
  expect(input).toHaveValue("cheklist #launch");
  expect(screen.getByRole("option", { name: "April planning" })).toBeVisible();

  fireEvent.input(input, { target: { value: "LAUNCH" } });
  const bareTag = screen.getByText("LAUNCH", { selector: "mark" });
  expect(bareTag).toBeVisible();
  expect(bareTag.style.getPropertyValue("--palette-tag-color")).toBe(tagColor);

  fireEvent.input(input, { target: { value: "launc" } });
  expect(screen.queryByText("launc", { selector: "mark" })).toBeNull();

  fireEvent.input(input, { target: { value: "checklist" } });
  expect(screen.getByRole("option", { name: "April planning" })).toBeVisible();
  expect(screen.queryByRole("option", { name: "New canvas" })).toBeNull();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(openNote).toHaveBeenCalledWith("launch", undefined);

  fireEvent.input(input, { target: { value: "new canavs" } });
  fireEvent.click(await screen.findByRole("button", { name: "Select" }));
  expect(createCanvas).toHaveBeenCalledOnce();
  expect(onOpenChange).toHaveBeenCalledWith(false);

  fireEvent.input(input, { target: { value: "unmatched" } });
  expect(screen.getByText("No matches")).toBeVisible();
  expect(screen.getByRole("button", { name: "Select" })).toBeDisabled();
  onOpenChange.mockClear();
  fireEvent.click(
    screen.getByRole("button", { name: "Close command palette" }),
  );
  expect(onOpenChange).toHaveBeenCalledWith(
    false,
    expect.objectContaining({ reason: "close-press" }),
  );
});

test("tag choices appear only after completing Customize tag", async () => {
  Element.prototype.checkVisibility ??= () => true;
  Element.prototype.getAnimations ??= () => [];
  Element.prototype.scrollIntoView ??= () => {};
  vi.stubGlobal("CSS", { ...globalThis.CSS, supports: () => false });
  const customize = vi.fn();
  const onOpenChange = vi.fn();
  const commands: LayoutCommand[] = [
    {
      group: "Tags",
      label: "Customize tag",
      icon: PenLine,
      run: vi.fn(),
      options: ["work", "personal"].map((tag) => ({
        group: "Tags" as const,
        label: tag,
        icon: FileText,
        color: "sky-500" as const,
        run: () => customize(tag),
      })),
    },
  ];

  function Palette() {
    const [query, setQuery] = useState("");
    return (
      <CommandPalette
        open
        query={query}
        onQueryChange={setQuery}
        onOpenChange={onOpenChange}
        commands={commands}
        notes={[]}
        categories={[]}
        onOpenNote={vi.fn()}
        shortcutLabel={(shortcut) => shortcut}
      />
    );
  }

  render(<Palette />);
  const input = screen.getByRole("combobox", {
    name: "Search notes and commands",
  });
  await waitFor(() => expect(input).toHaveFocus());

  fireEvent.input(input, { target: { value: "custo" } });
  expect(screen.getByRole("option", { name: "Customize tag" })).toBeVisible();
  expect(screen.queryByRole("option", { name: "work" })).toBeNull();

  fireEvent.keyDown(input, { key: "Tab" });
  expect(input).toHaveValue("Customize tag: ");
  expect(screen.getByRole("option", { name: "work" })).toBeVisible();
  expect(screen.getByRole("option", { name: "personal" })).toBeVisible();
  expect(onOpenChange).not.toHaveBeenCalled();

  fireEvent.input(input, { target: { value: "customize tag pers" } });
  expect(screen.queryByRole("option", { name: "work" })).toBeNull();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(customize).toHaveBeenCalledWith("personal");
  expect(onOpenChange).toHaveBeenCalledWith(false);

  fireEvent.input(input, { target: { value: "Customize" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(input).toHaveValue("Customize tag: ");
});
