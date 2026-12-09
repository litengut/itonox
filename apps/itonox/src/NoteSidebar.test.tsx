import { fireEvent, render, screen, within } from "@testing-library/react";
import { createAgent } from "@ui-sdk/react/agent";
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { NoteSidebar } from "./NoteSidebar";
import { buildOneNoteTree, sidebarTags, type Category } from "./sidebarModel";
import { noteCreationDate, type Note } from "./notes";

const fixtures = [
  ["Budget sketch", ["Work", "work/budget"]],
  ["Archived budget", ["work", "archived"]],
  ["Personal ideas", ["personal"]],
] as const;

const notes: Note[] = fixtures.map(([title, tags], index) => ({
  id: String(index),
  title,
  tags: [...tags],
  kind: "canvas",
  updated: index,
  markdown: "",
  elements: [],
  files: {},
}));

function sidebarProps() {
  return {
    collapsed: false,
    onReveal: vi.fn(),
    onCollapse: vi.fn(),
    onRenameQuery: vi.fn((_name: string, rename: (name: string) => void) =>
      rename("Planning"),
    ),
    tabs: [notes[0]],
    previewTabId: null,
    shortcutLabel: (key: string) => key,
    onMoveTab: vi.fn(),
    onTagNote: vi.fn(),
    notes,
    categories: sidebarTags(notes, []),
    editingTag: null,
    ready: true,
    onOpen: vi.fn(),
    onEditTag: vi.fn(),
    onKeepOpen: vi.fn(),
    onClose: vi.fn(),
    onGrid: vi.fn(),
    onCreate: vi.fn(),
    onAddCategory: vi.fn(),
    onRemoveCategory: vi.fn(),
    onSetAppearance: vi.fn(),
    onToggleTag: vi.fn(),
    copiedTag: null as Category | null,
    onCopyTag: vi.fn(),
  };
}

beforeEach(() => {
  Element.prototype.checkVisibility ??= () => true;
  Element.prototype.getAnimations ??= () => [];
  Object.assign(document.fonts, {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
});

afterEach(() => vi.unstubAllGlobals());

test("flat tag suggestions compose a live query and results open notes", () => {
  const props = sidebarProps();
  const agent = createAgent();
  render(<NoteSidebar {...props} />);

  const search = screen.getByLabelText("Search");
  expect(agent.snapshot().some(({ label }) => label === "Search")).toBe(true);
  fireEvent.input(search, { target: { value: "bud" } });
  expect(screen.queryByRole("button", { name: "Use tag personal" })).toBeNull();
  fireEvent.input(search, { target: { value: "bugdet" } });
  fireEvent.click(screen.getByRole("button", { name: "Use tag work/budget" }));
  expect(search).toHaveValue("work/budget");

  const results = within(screen.getByRole("region", { name: "Query results" }));
  expect(results.getAllByRole("button")).toHaveLength(1);
  fireEvent.click(results.getByRole("button", { name: "Budget sketch" }));
  expect(props.onOpen).toHaveBeenCalledWith(notes[0].id);

  fireEvent.input(search, {
    target: { value: "work & !archived | personal" },
  });
  expect(results.getAllByRole("button")).toHaveLength(2);
  expect(results.queryByText("Archived budget")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Query results for/ }));
  expect(screen.queryByRole("region", { name: "Query results" })).toBeNull();
  fireEvent.input(search, { target: { value: "work &" } });
  expect(search).toHaveAttribute("aria-invalid", "true");
  expect(screen.queryByRole("region", { name: "Query results" })).toBeNull();
});

test("saved queries survive remounting and can be combined", () => {
  const props = sidebarProps();
  const { unmount } = render(<NoteSidebar {...props} />);
  fireEvent.input(screen.getByLabelText("Search"), {
    target: { value: "work | personal" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save query" }));
  expect(screen.queryByRole("button", { name: "Save query" })).toBeNull();
  unmount();

  const restored = render(<NoteSidebar {...props} />);
  const search = screen.getByLabelText("Search");
  const saved = screen.getByRole("button", { name: "work | personal" });
  expect(saved).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(saved);
  expect(
    within(
      screen.getByRole("region", { name: "Results for work | personal" }),
    ).getAllByRole("button"),
  ).toHaveLength(3);

  fireEvent.contextMenu(saved);
  fireEvent.click(screen.getByRole("menuitem", { name: "Rename query…" }));
  expect(props.onRenameQuery).toHaveBeenCalledWith(
    "work | personal",
    expect.any(Function),
  );
  const renamed = screen.getByRole("button", { name: "Planning" });
  expect(renamed).toHaveAttribute("aria-expanded", "true");
  fireEvent.input(search, { target: { value: "!archived" } });
  fireEvent.contextMenu(renamed);
  fireEvent.click(screen.getByRole("menuitem", { name: "Combine with AND" }));
  expect(search).toHaveValue("(!archived) & (work | personal)");

  const results = within(screen.getByRole("region", { name: "Query results" }));
  expect(results.getAllByRole("button")).toHaveLength(2);
  expect(results.queryByText("Archived budget")).toBeNull();

  restored.unmount();
  render(<NoteSidebar {...props} />);
  expect(screen.getByRole("button", { name: "Planning" })).toHaveAttribute(
    "title",
    "work | personal",
  );
});

test("Search stays simple alongside Open notes", () => {
  const props = sidebarProps();
  const { rerender } = render(<NoteSidebar {...props} />);
  const search = screen.getByRole("searchbox", { name: "Search" });
  expect(search).toHaveAttribute("placeholder", "Search");
  expect(
    within(screen.getByRole("navigation", { name: "Open notes" })).getByRole(
      "button",
      { name: "Budget sketch" },
    ),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "All notes" })).toBeVisible();
  expect(
    screen.queryByRole("heading", { name: "Tags", exact: true }),
  ).toBeNull();
  expect(screen.queryByRole("heading", { name: "Tags with data" })).toBeNull();

  rerender(<NoteSidebar {...props} collapsed />);
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  expect(props.onReveal).toHaveBeenCalledOnce();
});

test("right-clicking the sidebar or a note shows appropriate actions", () => {
  const props = sidebarProps();
  render(<NoteSidebar {...props} />);

  fireEvent.contextMenu(
    screen.getByRole("complementary", { name: "Note sidebar" }),
  );
  fireEvent.click(screen.getByRole("menuitem", { name: "New note" }));
  expect(props.onCreate).toHaveBeenCalledOnce();

  fireEvent.input(screen.getByLabelText("Search"), {
    target: { value: "work" },
  });
  const openNotes = within(
    screen.getByRole("navigation", { name: "Open notes" }),
  );
  fireEvent.contextMenu(
    openNotes.getByRole("button", { name: "Budget sketch" }),
  );
  fireEvent.click(screen.getByRole("menuitem", { name: "Close note tab" }));
  expect(props.onClose).toHaveBeenCalledWith(notes[0].id);
});

test("opening and closing tabs preserves the scroll position below Open notes", () => {
  const height = vi
    .spyOn(HTMLElement.prototype, "offsetHeight", "get")
    .mockImplementation(function (this: HTMLElement) {
      return 40 * this.querySelectorAll(".note-tab").length;
    });
  try {
    const props = sidebarProps();
    const { rerender } = render(<NoteSidebar {...props} />);
    const body = screen.getByRole("region", { name: "Open notes" })
      .parentElement!;
    body.scrollTop = 100;
    rerender(<NoteSidebar {...props} tabs={notes.slice(0, 2)} />);
    expect(body.scrollTop).toBe(140);
    rerender(<NoteSidebar {...props} />);
    expect(body.scrollTop).toBe(100);
  } finally {
    height.mockRestore();
  }
});

test("plain tags remain searchable alongside tags with data", () => {
  const fixtures = [
    {
      ...notes[0],
      tags: ["Work", "project:alpha"],
      creationDate: "2025-03-08",
    },
    notes[1],
  ];
  render(
    <NoteSidebar
      {...sidebarProps()}
      notes={fixtures}
      categories={sidebarTags(fixtures, [])}
    />,
  );

  expect(
    screen.queryByRole("button", { name: "Use tag project:alpha" }),
  ).toBeNull();
  const date = noteCreationDate(fixtures[0]);
  const search = screen.getByRole("searchbox", { name: "Search" });
  fireEvent.input(search, { target: { value: "date:" } });
  fireEvent.click(screen.getByRole("button", { name: `Use tag date:${date}` }));
  expect(search).toHaveValue(`date:${date}`);
  const results = within(screen.getByRole("region", { name: "Query results" }));
  expect(results.getAllByRole("button")).toHaveLength(1);
  fireEvent.input(search, {
    target: { value: `/Dates/${date} & project:alpha` },
  });
  expect(results.getByRole("button", { name: "Budget sketch" })).toBeVisible();
  expect(results.getAllByRole("button")).toHaveLength(1);
});

test("displays synced OneNote notes in a nested Notebook -> Group -> Section -> Page tree", () => {
  const onOpen = vi.fn();
  const syncedNotes = [
    {
      ...notes[0],
      id: "on-1",
      title: "Dynamics",
      oneNote: {
        siteUrl: "https://school.sharepoint.com/sites/MUN",
        notebookId: "nb-1",
        notebookName: "MUN-AG-Notizbuch",
        sectionPath: "/sites/MUN/SiteAssets/MUN-AG-Notizbuch/Physics/Kinematics.one",
        sectionName: "Kinematics",
        groupPath: ["Physics"],
        pageId: "p-1",
        revision: "r-1",
        baselineText: {},
      },
    },
    notes[1],
  ];

  const tree = buildOneNoteTree(syncedNotes);
  expect(tree).toHaveLength(1);
  expect(tree[0]!.name).toBe("MUN-AG-Notizbuch");
  expect(tree[0]!.children[0]!.name).toBe("Physics");
  expect(tree[0]!.children[0]!.children[0]!.name).toBe("Kinematics");
  expect(tree[0]!.children[0]!.children[0]!.notes.map((n) => n.title)).toEqual([
    "Dynamics",
  ]);

  render(
    <NoteSidebar
      {...sidebarProps()}
      notes={syncedNotes}
      categories={sidebarTags(syncedNotes, [])}
      onOpen={onOpen}
    />,
  );

  const treeRegion = screen.getByRole("region", { name: "OneNote notebooks" });
  fireEvent.click(within(treeRegion).getByRole("button", { name: "MUN-AG-Notizbuch" }));
  fireEvent.click(within(treeRegion).getByRole("button", { name: "Physics" }));
  fireEvent.click(within(treeRegion).getByRole("button", { name: "Kinematics" }));
  fireEvent.click(within(treeRegion).getByRole("button", { name: "Dynamics" }));
  expect(onOpen).toHaveBeenCalledWith("on-1");
});

test("right-clicking a tag can copy, paste, recolor and delete it", () => {
  const props = { ...sidebarProps(), onDeleteTag: vi.fn() };
  props.categories = props.categories.map((item) =>
    item.tag === "personal" ? { ...item, color: "red-700", icon: "Star" } : item,
  );
  function Sidebar() {
    const [copiedTag, setCopiedTag] = useState<Category | null>(null);
    return (
      <NoteSidebar {...props} copiedTag={copiedTag} onCopyTag={setCopiedTag} />
    );
  }
  render(<Sidebar />);
  const tag = (name: string) => {
    fireEvent.input(screen.getByLabelText("Search"), {
      target: { value: name.slice(0, 5) },
    });
    return screen.getByRole("button", { name: `Use tag ${name}` });
  };

  fireEvent.contextMenu(tag("personal"));
  fireEvent.click(screen.getByRole("menuitem", { name: "Copy tag" }));

  fireEvent.contextMenu(tag("archived"));
  fireEvent.click(
    screen.getByRole("menuitem", { name: "Paste color and icon" }),
  );
  expect(props.onSetAppearance).toHaveBeenCalledWith("archived", {
    color: "red-700",
    icon: "Star",
  });

  fireEvent.contextMenu(tag("archived"));
  fireEvent.click(screen.getByRole("menuitem", { name: /Change color/ }));
  fireEvent.click(screen.getByRole("button", { name: "Teal 300" }));
  expect(props.onSetAppearance).toHaveBeenCalledWith("archived", {
    color: "teal-300",
  });

  fireEvent.contextMenu(tag("archived"));
  fireEvent.click(screen.getByRole("menuitem", { name: "Delete tag…" }));
  expect(props.onDeleteTag).toHaveBeenCalledWith("archived");

  fireEvent.input(screen.getByLabelText("Search"), {
    target: { value: "work" },
  });
  fireEvent.contextMenu(
    within(screen.getByRole("navigation", { name: "Open notes" })).getByRole(
      "button",
      { name: "Budget sketch" },
    ),
  );
  fireEvent.click(
    screen.getByRole("menuitem", { name: "Paste tag “personal”" }),
  );
  expect(props.onTagNote).toHaveBeenCalledWith(notes[0].id, "personal");
});
