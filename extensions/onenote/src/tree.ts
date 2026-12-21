import { createSignal } from "solid-js";
import type {
  TreeQueryDefinition,
  QueryTreeNode,
  QueryView,
} from "@itonox/query/customQueries";
import type { Note } from "@itonox/core/notes";
import { listedSections, setListedSections } from "./syncActions";
import { oneNoteApi } from "./client";
import { readableError } from "@itonox/ui/errors";
import type { OneNoteSectionTarget } from "./types";
import { pageTransfers } from "./transfers";
import type { OneNoteServices } from "./actions";
import { isKind, noteCreationDate, noteTitle } from "@itonox/core/notes";
import { prop } from "@itonox/core/properties";
import type { BranchLook, TreeDecorator } from "@itonox/query/treeDecorators";
import type { IconNode } from "@itonox/ui/Icon";
import {
  BookOpen,
  Bookmark,
  Folder,
  Copy,
  ClipboardPaste,
  Scissors,
  CopyPlus,
  Files,
  RefreshCw,
} from "lucide";
import { sectionOf, type OneNoteActions } from "./actions";
import { levelTarget, oneNotePath, pageTarget } from "./links";

const levelIcons: Record<string, IconNode> = {
  notebook: BookOpen,
  group: Folder,
  section: Bookmark,
};

function sectionLevels(
  section: OneNoteSectionTarget,
  actions: OneNoteActions,
): (BranchLook & { key: string })[] {
  const names = oneNotePath(section);
  return names.map((label, depth) => {
    const kind =
      depth === 0
        ? "notebook"
        : depth === names.length - 1
        ? "section"
        : "group";
    const target = levelTarget(section, depth);
    return {
      key: JSON.stringify([target.siteUrl, kind, target.path]),
      label,
      icon: levelIcons[kind],
      ...(kind === "section" && {
        drop: (noteId: string) => void actions.upload(noteId, section),
        create: () => actions.create(section),
      }),
      actions: [
        {
          id: "open-in-onenote",
          label: "Open in OneNote",
          icon: BookOpen,
          run: () => void actions.open(target),
        },
      ],
    };
  });
}

/** Sections known so far: listed by the last refresh, or holding synced pages. */
export function knownSections(notes: readonly Note[]): OneNoteSectionTarget[] {
  const found = new Map<string, OneNoteSectionTarget>();
  const add = (section: OneNoteSectionTarget) => {
    const key = JSON.stringify([section.siteUrl, section.sectionPath]);
    if (!found.has(key)) found.set(key, section);
  };
  listedSections().forEach(add);
  for (const note of notes) {
    const section = sectionOf(note);
    if (section) add(section);
  }
  return [...found.values()];
}

/**
 * The one section whose names (notebook, groups, section) are `path`,
 * ignoring case and surrounding spaces; none if no or several sections match.
 */
export function sectionAtPath(
  sections: readonly OneNoteSectionTarget[],
  path: readonly string[],
): OneNoteSectionTarget | undefined {
  const norm = (names: readonly string[]) => names.map((name) => name.trim().toLowerCase()).join("\u0000");
  const wanted = norm(path);
  const matches = sections.filter((section) => norm(oneNotePath(section)) === wanted);
  return matches.length === 1 ? matches[0] : undefined;
}

/**
 * OneNote in saved-query trees: branches for synced notebooks, section groups
 * and sections take their OneNote names and icons, sections accept dropped
 * notes (uploading them) and new notes, and pages are listed oldest first,
 * like in OneNote itself. With `services`, a note filed into a Path folder
 * named like a section ("Notebook/Section") is uploaded to that section too.
 */
export function oneNoteTreeDecorator(actions: OneNoteActions, services?: OneNoteServices): TreeDecorator {
  const transfers = services && pageTransfers(services);
  return {
    id: "onenote",
    dropOnPath: transfers && ((noteId, path) => {
      const section = sectionAtPath(knownSections(services.notes.latest()), path);
      // Already a page of that section: nothing to add.
      if (!section || transfers.mode(noteId, section) !== "move") return;
      transfers.drop(noteId, section);
    }),
    order: {
      owns: (note) => !!prop(note, "onenote:link"),
      compare: (a, b) => noteCreationDate(a).localeCompare(noteCreationDate(b)),
    },
    path(note) {
      const link = sectionOf(note);
      if (!link || isKind(note, "interactive")) return;
      return sectionLevels(link, actions);
    },
    noteActions: (note) => {
      const link = prop(note, "onenote:link");
      return link
        ? [
            {
              id: "open-in-onenote",
              label: "Open in OneNote",
              icon: BookOpen,
              run: () => void actions.open(pageTarget(link, noteTitle(note))),
            },
          ]
        : [];
    },
  };
}

export function oneNoteQuery(
  services: OneNoteServices,
  actions: OneNoteActions,
): TreeQueryDefinition {
  const expression = "has:onenote-path";
  const base = oneNoteTreeDecorator(actions);
  const transfers = pageTransfers(services);
  const [clipboard, setClipboard] = createSignal<{
    id: string;
    cut: boolean;
  } | null>(null);
  async function refresh() {
    try {
      const result = await oneNoteApi.invoke("list-sections");
      setListedSections(result.sections);
      if (result.errors.length) services.ui.message(result.errors.join("\n"));
    } catch (error) {
      services.ui.message(readableError(error));
    }
  }
  return {
    folder: {
      id: "onenote",
      expression,
      name: "OneNote",
      layout: { as: "list" },
    },
    aliases: ["One Note", "Microsoft OneNote", "Notebooks"],
    copyToLibrary: transfers.cloneLocal,
    actions: () => [
      {
        id: "refresh-sections",
        label: "Refresh OneNote sections",
        icon: RefreshCw,
        run: () => void refresh(),
      },
    ],
    build(notes) {
      const view: QueryView = {
        results: [],
        tree: { children: [], items: [] },
        looks: new Map(),
      };
      const branches = new Map<string, QueryTreeNode<Note>>();
      const entry = clipboard();
      function place(section: OneNoteSectionTarget, note?: Note) {
        let parent = view.tree;
        for (const level of sectionLevels(section, actions)) {
          const key = "onenote:" + level.key;
          let node = branches.get(key);
          if (!node) {
            node = { key, path: [], tag: "", children: [], items: [], all: [] };
            branches.set(key, node);
            parent.children.push(node);
            if (level.create) {
              level.dropEffect = (id) => transfers.mode(id, section);
              level.drop = (id, copy) => transfers.drop(id, section, copy);
              if (entry && transfers.mode(entry.id, section)) {
                level.actions = [
                  ...(level.actions ?? []),
                  {
                    id: "paste",
                    label: "Paste page",
                    icon: ClipboardPaste,
                    shortcut: "v",
                    run: () => {
                      transfers.drop(entry.id, section, !entry.cut);
                      if (entry.cut) setClipboard(null);
                    },
                  },
                ];
              }
            }
            view.looks.set(key, level);
          }
          if (note) node.all.push(note);
          parent = node;
        }
        if (note) parent.items.push(note);
      }
      for (const section of listedSections()) place(section);
      for (const row of notes) {
        const section = sectionOf(row.item);
        if (!section || isKind(row.item, "interactive")) continue;
        view.results.push(row);
        place(section, row.item);
      }
      function sort(tree: QueryView["tree"]) {
        tree.items.sort(base.order!.compare);
        tree.children.sort((a, b) =>
          view.looks
            .get(a.key)!
            .label!.localeCompare(view.looks.get(b.key)!.label!),
        );
        tree.children.forEach(sort);
      }
      sort(view.tree);
      return view;
    },
    noteActions(note) {
      const section = sectionOf(note);
      if (!section) return [];
      const remember = (cut: boolean) => {
        setClipboard({ id: note.id, cut });
        services.ui.message(
          "Paste into a OneNote section to " +
            (cut ? "move" : "copy") +
            " this page.",
        );
      };
      const entry = clipboard();
      const paste =
        entry && transfers.mode(entry.id, section)
          ? [
              {
                id: "paste",
                label: "Paste page here",
                icon: ClipboardPaste,
                shortcut: "v" as const,
                run: () => {
                  transfers.drop(entry.id, section, !entry.cut);
                  if (entry.cut) setClipboard(null);
                },
              },
            ]
          : [];
      return [
        ...(base.noteActions?.(note) ?? []),
        ...paste,
        {
          id: "copy",
          label: "Copy page",
          icon: Copy,
          shortcut: "c",
          run: () => remember(false),
        },
        {
          id: "cut",
          label: "Cut page",
          icon: Scissors,
          shortcut: "x",
          run: () => remember(true),
        },
        {
          id: "clone",
          label: "Clone page",
          icon: CopyPlus,
          shortcut: "d",
          run: () => transfers.drop(note.id, section, true),
        },
        {
          id: "local",
          label: "Clone as local note",
          icon: Files,
          run: () => transfers.cloneLocal(note.id),
        },
      ];
    },
  };
}
