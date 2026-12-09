/** @jsxImportSource @solidjs/web */
import { Keyboard, Search } from "lucide";
import { createMemo, For, Show } from "solid-js";
import { searchTerms } from "../fuzzySearch";
import { Icon } from "../ui/Icon";
import { ctrlAltLabel, isMac, Kbd, shortcutLabel } from "../ui/Kbd";

interface ShortcutItem {
  id: string;
  label: string;
  hint?: string;
  keys: string[];
}

interface ShortcutGroup {
  id: string;
  title: string;
  items: ShortcutItem[];
}

function buildShortcutGroups(): ShortcutGroup[] {
  return [
    {
      id: "navigation",
      title: "Navigation & tabs",
      items: [
        {
          id: "palette",
          label: "Command palette",
          keys: [shortcutLabel("K")],
        },
        {
          id: "all-notes",
          label: "All notes",
          keys: [shortcutLabel("O")],
        },
        {
          id: "back",
          label: "Go back",
          hint: "Outside Excalidraw",
          keys: [shortcutLabel("[")],
        },
        {
          id: "forward",
          label: "Go forward",
          hint: "Outside Excalidraw",
          keys: [shortcutLabel("]")],
        },
        {
          id: "tab-digit",
          label: "Switch to tab 1–8 / last tab",
          keys: [isMac ? "⌘1–9" : "Ctrl+1–9"],
        },
        {
          id: "tab-cycle",
          label: "Next / previous tab",
          keys: isMac ? ["⌃Tab", "⌃⇧Tab"] : ["Ctrl+Tab", "Ctrl+Shift+Tab"],
        },
        {
          id: "reopen-tab",
          label: "Reopen closed tab",
          keys: [shortcutLabel("Shift+T")],
        },
        {
          id: "close-tab",
          label: "Close active note tab",
          keys: [shortcutLabel("W")],
        },
      ],
    },
    {
      id: "notes",
      title: "Notes & creation",
      items: [
        {
          id: "new-canvas",
          label: "New canvas",
          keys: [shortcutLabel("T"), shortcutLabel("N")],
        },
        {
          id: "new-markdown",
          label: "New Markdown note",
          keys: [shortcutLabel("Shift+N")],
        },
        {
          id: "import",
          label: "Import PDF, Markdown, or Excalidraw",
          keys: [shortcutLabel("Shift+O")],
        },
        {
          id: "keep-open",
          label: "Keep note open",
          keys: [shortcutLabel("S")],
        },
        {
          id: "markdown-preview",
          label: "Preview / edit Markdown",
          hint: "Active Markdown note",
          keys: [shortcutLabel("Shift+P")],
        },
      ],
    },
    {
      id: "workspace",
      title: "Workspace & spaces",
      items: [
        {
          id: "switch-space",
          label: "Previous / next space",
          keys: isMac
            ? ["⌘⌥←", "⌘⌥→"]
            : ["Ctrl+Alt+←", "Ctrl+Alt+→"],
        },
        {
          id: "compact-mode",
          label: "Toggle compact mode",
          keys: [ctrlAltLabel("C"), shortcutLabel("Shift+B")],
        },
        {
          id: "collapse-sidebar",
          label: "Collapse / expand sidebar",
          hint: "Outside Excalidraw",
          keys: [shortcutLabel("Shift+E")],
        },
        {
          id: "add-tag",
          label: "Add tag",
          keys: [shortcutLabel("Shift+A")],
        },
      ],
    },
    {
      id: "claude-sync",
      title: "Claude & sync",
      items: [
        {
          id: "toggle-claude",
          label: "Show / hide Claude",
          keys: [shortcutLabel("Shift+J"), shortcutLabel("Shift+R")],
        },
        {
          id: "git-sync",
          label: "Sync notes with Git",
          keys: [shortcutLabel("Shift+G")],
        },
        {
          id: "settings",
          label: "Open Settings",
          keys: [shortcutLabel(",")],
        },
      ],
    },
  ];
}

export function ShortcutsPanel(props: {
  query: string;
  onQueryChange: (value: string) => void;
  onReturnToSpace: () => void;
}) {
  const allGroups = buildShortcutGroups();

  const filteredGroups = createMemo(() => {
    const terms = searchTerms(props.query);
    if (!terms.length) return allGroups;
    return allGroups
      .map((group) => {
        const items = group.items.filter((item) => {
          const haystack = `${group.title} ${item.label} ${item.hint ?? ""} ${item.keys.join(" ")}`.toLowerCase();
          return terms.every((term) => haystack.includes(term));
        });
        return { ...group, items };
      })
      .filter((group) => group.items.length > 0);
  });

  return (
    <div class="mx-auto flex min-h-0 w-full max-w-[820px] flex-1 flex-col gap-4 py-3 pr-1">
      <header class="flex flex-wrap items-center justify-between gap-3 rounded-[16px] bg-[color-mix(in_oklch,var(--active)_65%,transparent)] px-[18px] py-4 shadow-[inset_0_0_0_1px_color-mix(in_oklch,var(--fg)_9%,transparent)]">
        <div class="flex items-center gap-3">
          <span class="grid h-[38px] w-[38px] place-items-center rounded-[12px] bg-[var(--accent-soft)] text-[var(--accent)]">
            <Icon icon={Keyboard} size={18} />
          </span>
          <div>
            <h2 class="m-0 text-[16px] font-[650]">Keyboard shortcuts</h2>
            <p class="mt-0.5 mb-0 text-[12px] text-[var(--fg-muted)]">
              Quick keys for navigation, notes, spaces, and Claude.
            </p>
          </div>
        </div>
        <div class="library-search !mb-0 w-full sm:w-[220px]">
          <Icon icon={Search} size={14} class="search-icon" />
          <input
            type="search"
            class="search-input"
            placeholder="Filter shortcuts…"
            aria-label="Filter keyboard shortcuts"
            value={props.query}
            onInput={(event) => props.onQueryChange(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                if (props.query) props.onQueryChange("");
                else props.onReturnToSpace();
              }
            }}
          />
        </div>
      </header>

      <div class="min-h-0 flex-1 overflow-y-auto pb-4 scroll-on-move">
        <Show
          when={filteredGroups().length > 0}
          fallback={
            <div class="flex flex-col items-center justify-center gap-2 py-12 text-center text-[13px] text-[var(--fg-muted)]">
              <Icon icon={Keyboard} size={20} />
              <p class="m-0">No matching shortcuts.</p>
            </div>
          }
        >
          <div class="grid grid-cols-1 gap-3 md:grid-cols-2">
            <For each={filteredGroups()} keyed={(group) => group.id}>
              {(group) => (
                <section class="flex flex-col gap-1.5 rounded-[13px] bg-[var(--field)] p-3.5 shadow-[inset_0_0_0_1px_color-mix(in_oklch,var(--fg)_7%,transparent)]">
                  <h3 class="m-0 mb-1 text-[11px] font-semibold tracking-[0.04em] text-[var(--fg-faint)] uppercase">
                    {group().title}
                  </h3>
                  <div class="flex flex-col divide-y divide-[color-mix(in_oklch,var(--fg)_6%,transparent)]">
                    <For each={group().items} keyed={(item) => item.id}>
                      {(item) => (
                        <div class="flex items-center justify-between gap-3 py-2 first:pt-1 last:pb-0.5">
                          <div class="min-w-0">
                            <div class="text-[12.5px] font-medium text-[var(--fg)]">
                              {item().label}
                            </div>
                            <Show when={item().hint}>
                              {(hint) => (
                                <div class="text-[11px] text-[var(--fg-faint)]">
                                  {hint()}
                                </div>
                              )}
                            </Show>
                          </div>
                          <div class="flex shrink-0 items-center gap-1">
                            <For each={item().keys} keyed={(key) => key}>
                              {(key) => (
                                <Kbd class="h-[22px] min-w-[22px] px-1.5 text-[11px]">
                                  {key()}
                                </Kbd>
                              )}
                            </For>
                          </div>
                        </div>
                      )}
                    </For>
                  </div>
                </section>
              )}
            </For>
          </div>
        </Show>
      </div>
    </div>
  );
}
