/** @jsxImportSource @solidjs/web */
import {
  AlertTriangle,
  Keyboard,
  Pencil,
  Play,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import {
  eventToKeyCombo,
  getEffectiveKeys,
  isCustomized,
  keyComboToCaps,
  keyComboToLabel,
  SHORTCUT_DEFINITIONS,
  type ShortcutCategory,
  type ShortcutDefinition,
} from "@itonox/core/keybindings";
import { searchTerms } from "@itonox/properties/fuzzySearch";
import { Button } from "@itonox/ui/Button";
import { Icon } from "@itonox/ui/Icon";

type CategoryFilter = "all" | ShortcutCategory | "modified";

const CATEGORIES: { id: CategoryFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "Navigation", label: "Navigation" },
  { id: "Notes", label: "Notes" },
  { id: "Workspace", label: "Workspace" },
  { id: "Claude & sync", label: "Claude & sync" },
];

function KeyCaps(props: { caps: string[]; size?: "sm" | "lg" }) {
  const isLg = () => props.size === "lg";
  return (
    <span class="inline-flex items-center gap-1">
      <For each={props.caps}>
        {(cap) => (
          <kbd
            class={
              isLg()
                ? "inline-flex h-8 min-w-8 items-center justify-center rounded-[8px] border border-[color-mix(in_oklch,var(--fg)_16%,transparent)] bg-[color-mix(in_oklch,var(--fg)_9%,transparent)] px-2.5 font-ui text-[13px] font-semibold text-[var(--fg)] shadow-[0_2px_0_color-mix(in_oklch,var(--fg)_12%,transparent)]"
                : "inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-[6px] border border-[color-mix(in_oklch,var(--fg)_14%,transparent)] bg-[color-mix(in_oklch,var(--fg)_8%,transparent)] px-1.5 font-ui text-[11px] leading-none font-medium text-[var(--fg)] shadow-[0_1.5px_0_color-mix(in_oklch,var(--fg)_12%,transparent)]"
            }
          >
            {cap}
          </kbd>
        )}
      </For>
    </span>
  );
}

export function ShortcutsPanel(props: {
  query: string;
  onQueryChange: (value: string) => void;
  onReturnToSpace: () => void;
}) {
  const app = useApp();
  const [category, setCategory] = createSignal<CategoryFilter>("all");
  const [recordingSearch, setRecordingSearch] = createSignal(false);
  const [recordedSearchCombo, setRecordedSearchCombo] = createSignal<string | null>(
    null,
  );
  const [editing, setEditing] = createSignal<ShortcutDefinition | null>(null);
  const [pendingCombo, setPendingCombo] = createSignal<string | null>(null);
  const [selectedId, setSelectedId] = createSignal<string | null>(null);

  // Map combo -> list of shortcut IDs using it, for instant conflict detection.
  const comboOwners = createMemo(() => {
    const overrides = app.keybindings();
    const map = new Map<string, string[]>();
    for (const def of SHORTCUT_DEFINITIONS) {
      if (!def.rebindable) continue;
      for (const combo of getEffectiveKeys(def.id, overrides)) {
        const list = map.get(combo) ?? [];
        list.push(def.id);
        map.set(combo, list);
      }
    }
    return map;
  });

  const modifiedCount = createMemo(() => {
    const overrides = app.keybindings();
    return SHORTCUT_DEFINITIONS.filter(
      (def) => def.rebindable && isCustomized(def.id, overrides),
    ).length;
  });

  const rows = createMemo(() => {
    const overrides = app.keybindings();
    const cat = category();
    const recorded = recordedSearchCombo();
    const terms = searchTerms(props.query);
    const owners = comboOwners();

    return SHORTCUT_DEFINITIONS.filter((def) => {
      const effectiveKeys = getEffectiveKeys(def.id, overrides);
      const custom = isCustomized(def.id, overrides);

      if (cat === "modified" && !custom) return false;
      if (cat !== "all" && cat !== "modified" && def.category !== cat)
        return false;

      if (recorded) {
        return effectiveKeys.includes(recorded);
      }

      if (!terms.length) return true;
      const keyStrings = def.rebindable
        ? effectiveKeys.map((c) => `${c} ${keyComboToLabel(c)}`).join(" ")
        : (def.displayCaps ?? []).map((caps) => caps.join(" ")).join(" ");
      const source = custom ? "user modified custom" : "default";
      const haystack =
        `${def.label} ${def.category} ${def.when} ${source} ${keyStrings}`.toLowerCase();
      return terms.every((term) => haystack.includes(term));
    }).map((def) => {
      const effectiveKeys = getEffectiveKeys(def.id, overrides);
      const custom = isCustomized(def.id, overrides);
      const conflicts = effectiveKeys.flatMap((combo) =>
        (owners.get(combo) ?? []).filter((id) => id !== def.id),
      );
      return {
        def,
        effectiveKeys,
        custom,
        conflicts,
      };
    });
  });

  // Global key listener while "Record Keys" in search bar is active.
  createEffect(
    () => recordingSearch() && !editing(),
    (active) => {
      if (!active) return;
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (recordedSearchCombo()) {
            setRecordedSearchCombo(null);
          } else {
            setRecordingSearch(false);
          }
          return;
        }
        if (
          event.key === "Backspace" &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.altKey
        ) {
          event.preventDefault();
          event.stopImmediatePropagation();
          setRecordedSearchCombo(null);
          return;
        }
        const combo = eventToKeyCombo(event);
        if (!combo) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        setRecordedSearchCombo(combo);
        props.onQueryChange("");
      };
      window.addEventListener("keydown", onKeyDown, true);
      return () => window.removeEventListener("keydown", onKeyDown, true);
    },
  );

  // Global key listener while the Rebind modal is open.
  createEffect(
    () => editing(),
    (target) => {
      if (!target) return;
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopImmediatePropagation();
          setEditing(null);
          setPendingCombo(null);
          return;
        }
        if (
          event.key === "Enter" &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.altKey &&
          !event.shiftKey
        ) {
          event.preventDefault();
          event.stopImmediatePropagation();
          const next = pendingCombo();
          if (next) {
            app.setKeybinding(target.id, next);
            setEditing(null);
            setPendingCombo(null);
          }
          return;
        }
        const combo = eventToKeyCombo(event);
        if (!combo) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        setPendingCombo(combo);
      };
      window.addEventListener("keydown", onKeyDown, true);
      return () => window.removeEventListener("keydown", onKeyDown, true);
    },
  );

  const pendingConflicts = createMemo(() => {
    const target = editing();
    const combo = pendingCombo();
    if (!target || !combo) return [];
    const overrides = app.keybindings();
    return SHORTCUT_DEFINITIONS.filter(
      (def) =>
        def.id !== target.id &&
        def.rebindable &&
        getEffectiveKeys(def.id, overrides).includes(combo),
    );
  });

  const openEditor = (def: ShortcutDefinition) => {
    if (!def.rebindable) return;
    setRecordingSearch(false);
    setPendingCombo(null);
    setEditing(def);
  };

  const runShortcut = (id: string) => {
    if (id === "palette") {
      props.onReturnToSpace();
      app.setPaletteQuery("");
      app.setPaletteOpen(true);
      return;
    }
    const cmd = app.commands().find((c) => c.id === id);
    if (!cmd) return;
    props.onReturnToSpace();
    cmd.run();
  };

  const canRun = (id: string) =>
    id === "palette" || app.commands().some((c) => c.id === id);

  return (
    <div
      class="relative mx-auto flex min-h-0 w-full max-w-[920px] flex-1 flex-col gap-3 py-3 pr-1"
      data-recording-keys={recordingSearch() || editing() ? "true" : undefined}
    >
      {/* Top VS Code-inspired command search + Record Keys bar */}
      <div class="flex flex-col gap-2.5 rounded-[14px] bg-[color-mix(in_oklch,var(--active)_60%,transparent)] p-3.5 shadow-[inset_0_0_0_1px_color-mix(in_oklch,var(--fg)_9%,transparent)]">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2.5">
            <span class="grid h-8 w-8 place-items-center rounded-[10px] bg-[var(--accent-soft)] text-[var(--accent)]">
              <Icon icon={Keyboard} size={16} />
            </span>
            <div>
              <h2 class="m-0 text-[15px] font-[650] leading-tight">
                Keyboard Shortcuts
              </h2>
              <p class="m-0 text-[11.5px] text-[var(--fg-muted)]">
                Double-click any shortcut to rebind, or press Record Keys to look up a chord.
              </p>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <span class="rounded-full bg-[var(--field)] px-2.5 py-1 text-[11px] font-medium text-[var(--fg-muted)]">
              {rows().length} of {SHORTCUT_DEFINITIONS.length}
            </span>
            <Show when={modifiedCount() > 0}>
              <Button
                variant="ghost"
                size="xs"
                onClick={() => app.resetAllKeybindings()}
              >
                <Icon icon={RotateCcw} size={12} />
                Reset all ({modifiedCount()})
              </Button>
            </Show>
          </div>
        </div>

        {/* Search input with inline Record Keys toggle */}
        <div
          class="flex items-center gap-2 rounded-[10px] bg-[var(--field)] px-2.5 py-1.5 shadow-[inset_0_0_0_1px_color-mix(in_oklch,var(--fg)_10%,transparent)] transition-shadow"
          style={
            recordingSearch()
              ? "box-shadow: inset 0 0 0 1.5px var(--accent), 0 0 0 3px var(--accent-soft)"
              : undefined
          }
        >
          <Icon icon={Search} size={14} class="shrink-0 text-[var(--fg-faint)]" />

          <Show
            when={recordedSearchCombo()}
            fallback={
              <input
                type="search"
                class="min-w-0 flex-1 border-0 bg-transparent text-[12.5px] text-[var(--fg)] outline-none placeholder:text-[var(--fg-faint)]"
                placeholder={
                  recordingSearch()
                    ? "Recording keys — press any key combination (Esc to stop)…"
                    : "Search commands, keybindings, or when-contexts…"
                }
                aria-label="Search keyboard shortcuts"
                value={props.query}
                onInput={(event) => {
                  setRecordingSearch(false);
                  props.onQueryChange(event.currentTarget.value);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && !recordingSearch()) {
                    event.preventDefault();
                    if (props.query) props.onQueryChange("");
                    else props.onReturnToSpace();
                  }
                }}
              />
            }
          >
            {(combo) => (
              <div class="flex min-w-0 flex-1 items-center gap-2">
                <span class="text-[11.5px] text-[var(--fg-muted)]">
                  Matching keys:
                </span>
                <KeyCaps caps={keyComboToCaps(combo())} />
                <button
                  type="button"
                  class="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--hover)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                  title="Clear recorded keys"
                  onClick={() => setRecordedSearchCombo(null)}
                >
                  <Icon icon={X} size={11} />
                </button>
              </div>
            )}
          </Show>

          <button
            type="button"
            class="inline-flex h-7 items-center gap-1.5 rounded-[7px] border-0 px-2 text-[11.5px] font-medium transition-colors"
            style={
              recordingSearch()
                ? "background: var(--accent); color: var(--accent-fg)"
                : "background: transparent; color: var(--fg-muted)"
            }
            title="Record Keys — press a key combination to find its command"
            onClick={() => {
              const next = !recordingSearch();
              setRecordingSearch(next);
              if (!next) setRecordedSearchCombo(null);
            }}
          >
            <Icon icon={Keyboard} size={13} />
            <span>{recordingSearch() ? "Recording…" : "Record Keys"}</span>
          </button>
        </div>

        {/* Category filter pills */}
        <div class="flex flex-wrap items-center gap-1" role="tablist">
          <For each={CATEGORIES} keyed={(c) => c.id}>
            {(item) => (
              <button
                type="button"
                role="tab"
                class="zen-filter-pill"
                aria-selected={category() === item().id ? "true" : "false"}
                data-active={category() === item().id ? "" : undefined}
                onClick={() => setCategory(item().id)}
              >
                {item().label}
              </button>
            )}
          </For>
          <Show when={modifiedCount() > 0}>
            <button
              type="button"
              role="tab"
              class="zen-filter-pill"
              aria-selected={category() === "modified" ? "true" : "false"}
              data-active={category() === "modified" ? "" : undefined}
              onClick={() => setCategory("modified")}
            >
              Modified ({modifiedCount()})
            </button>
          </Show>
        </div>
      </div>

      {/* VS Code-style 4-column table */}
      <div class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[14px] bg-[var(--field)] shadow-[inset_0_0_0_1px_color-mix(in_oklch,var(--fg)_8%,transparent)]">
        {/* Sticky column header */}
        <div class="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1.15fr)_minmax(0,0.8fr)_74px] items-center gap-3 border-b border-[color-mix(in_oklch,var(--fg)_8%,transparent)] bg-[color-mix(in_oklch,var(--active)_45%,transparent)] px-3.5 py-2 text-[11px] font-semibold tracking-[0.04em] text-[var(--fg-faint)] uppercase">
          <span>Command</span>
          <span>Keybinding</span>
          <span>When</span>
          <span class="text-right">Source</span>
        </div>

        {/* Scrollable rows */}
        <div class="min-h-0 flex-1 overflow-y-auto scroll-on-move">
          <Show
            when={rows().length > 0}
            fallback={
              <div class="flex flex-col items-center justify-center gap-2 py-14 text-center text-[13px] text-[var(--fg-muted)]">
                <Icon icon={Keyboard} size={22} />
                <p class="m-0">
                  {recordedSearchCombo()
                    ? `No command is bound to ${keyComboToLabel(recordedSearchCombo()!)}.`
                    : "No matching keyboard shortcuts."}
                </p>
                <Show when={recordedSearchCombo() || props.query || category() !== "all"}>
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => {
                      setRecordedSearchCombo(null);
                      setRecordingSearch(false);
                      props.onQueryChange("");
                      setCategory("all");
                    }}
                  >
                    Clear filters
                  </Button>
                </Show>
              </div>
            }
          >
            <div class="divide-y divide-[color-mix(in_oklch,var(--fg)_5%,transparent)]">
              <For each={rows()} keyed={(row) => row.def.id}>
                {(row) => {
                  const selected = () => selectedId() === row().def.id;
                  return (
                    <div
                      class="group grid grid-cols-[minmax(0,1.6fr)_minmax(0,1.15fr)_minmax(0,0.8fr)_74px] items-center gap-3 px-3.5 py-2.5 text-[12.5px] transition-colors hover:bg-[var(--hover)]"
                      style={
                        selected()
                          ? "background: color-mix(in oklch, var(--active) 70%, transparent)"
                          : undefined
                      }
                      onClick={() => setSelectedId(row().def.id)}
                      onDblClick={() => openEditor(row().def)}
                    >
                      {/* Command + hover quick actions */}
                      <div class="flex min-w-0 items-center justify-between gap-2">
                        <div class="min-w-0">
                          <div class="truncate font-medium text-[var(--fg)]">
                            {row().def.label}
                          </div>
                          <div class="text-[11px] text-[var(--fg-faint)]">
                            {row().def.category}
                          </div>
                        </div>
                        <div class="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                          <Show when={row().def.rebindable}>
                            <button
                              type="button"
                              class="inline-flex h-6 w-6 items-center justify-center rounded-[6px] border-0 bg-transparent text-[var(--fg-muted)] hover:bg-[var(--active)] hover:text-[var(--fg)]"
                              title="Change keybinding (double-click)"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEditor(row().def);
                              }}
                            >
                              <Icon icon={Pencil} size={12} />
                            </button>
                          </Show>
                          <Show when={row().custom}>
                            <button
                              type="button"
                              class="inline-flex h-6 w-6 items-center justify-center rounded-[6px] border-0 bg-transparent text-[var(--fg-muted)] hover:bg-[var(--active)] hover:text-[var(--fg)]"
                              title="Reset to default"
                              onClick={(e) => {
                                e.stopPropagation();
                                app.resetKeybinding(row().def.id);
                              }}
                            >
                              <Icon icon={RotateCcw} size={12} />
                            </button>
                          </Show>
                          <Show when={canRun(row().def.id)}>
                            <button
                              type="button"
                              class="inline-flex h-6 w-6 items-center justify-center rounded-[6px] border-0 bg-transparent text-[var(--fg-muted)] hover:bg-[var(--active)] hover:text-[var(--fg)]"
                              title="Run command"
                              onClick={(e) => {
                                e.stopPropagation();
                                runShortcut(row().def.id);
                              }}
                            >
                              <Icon icon={Play} size={11} />
                            </button>
                          </Show>
                        </div>
                      </div>

                      {/* Keybinding */}
                      <div class="flex flex-wrap items-center gap-1.5">
                        <Show
                          when={row().def.rebindable}
                          fallback={
                            <For each={row().def.displayCaps ?? []}>
                              {(caps, idx) => (
                                <>
                                  <Show when={idx() > 0}>
                                    <span class="text-[10.5px] text-[var(--fg-faint)]">
                                      or
                                    </span>
                                  </Show>
                                  <KeyCaps caps={caps} />
                                </>
                              )}
                            </For>
                          }
                        >
                          <Show
                            when={row().effectiveKeys.length > 0}
                            fallback={
                              <span class="rounded-[5px] bg-[color-mix(in_oklch,var(--fg)_6%,transparent)] px-1.5 py-0.5 text-[11px] text-[var(--fg-faint)] italic">
                                Unbound
                              </span>
                            }
                          >
                            <For each={row().effectiveKeys} keyed={(k) => k}>
                              {(combo, idx) => (
                                <>
                                  <Show when={idx() > 0}>
                                    <span class="text-[10.5px] text-[var(--fg-faint)]">
                                      or
                                    </span>
                                  </Show>
                                  <KeyCaps caps={keyComboToCaps(combo())} />
                                </>
                              )}
                            </For>
                          </Show>
                          <Show when={row().conflicts.length > 0}>
                            <span
                              class="inline-flex items-center gap-1 rounded-full bg-[color-mix(in_oklch,var(--danger)_16%,transparent)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--danger)]"
                              title="Another command uses this same keybinding"
                            >
                              <Icon icon={AlertTriangle} size={10} />
                              Conflict
                            </span>
                          </Show>
                        </Show>
                      </div>

                      {/* When */}
                      <div class="min-w-0">
                        <span class="inline-block max-w-full truncate rounded-[5px] bg-[color-mix(in_oklch,var(--fg)_6%,transparent)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--fg-muted)]">
                          {row().def.when}
                        </span>
                      </div>

                      {/* Source */}
                      <div class="text-right">
                        <Show
                          when={row().custom}
                          fallback={
                            <span class="text-[11px] text-[var(--fg-faint)]">
                              Default
                            </span>
                          }
                        >
                          <span class="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--accent)]">
                            User
                          </span>
                        </Show>
                      </div>
                    </div>
                  );
                }}
              </For>
            </div>
          </Show>
        </div>
      </div>

      {/* VS Code-inspired Keybinding Recorder Modal */}
      <Show when={editing()}>
        <div
          class="absolute inset-0 z-30 flex items-center justify-center rounded-[14px] bg-[oklch(0_0_0/42%)] p-4 backdrop-blur-[4px]"
          role="dialog"
          aria-modal="true"
          aria-label={`Change keybinding for ${editing()!.label}`}
          onClick={() => {
            setEditing(null);
            setPendingCombo(null);
          }}
        >
          <div
            class="flex w-full max-w-[420px] flex-col gap-4 rounded-[16px] bg-[var(--win-2)] p-5 shadow-[inset_0_0_0_1px_color-mix(in_oklch,var(--fg)_12%,transparent),0_20px_50px_-16px_oklch(0_0_0/60%)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div class="flex items-start justify-between gap-3">
              <div>
                <h3 class="m-0 text-[14.5px] font-[650] text-[var(--fg)]">
                  {editing()!.label}
                </h3>
                <p class="mt-0.5 mb-0 text-[12px] text-[var(--fg-muted)]">
                  Press desired key combination and then press Enter.
                </p>
              </div>
              <button
                type="button"
                class="inline-flex h-6 w-6 items-center justify-center rounded-[6px] border-0 bg-transparent text-[var(--fg-muted)] hover:bg-[var(--hover)] hover:text-[var(--fg)]"
                onClick={() => {
                  setEditing(null);
                  setPendingCombo(null);
                }}
              >
                <Icon icon={X} size={14} />
              </button>
            </div>

            <div class="flex min-h-[72px] flex-col items-center justify-center gap-2 rounded-[12px] border border-[var(--accent)] bg-[color-mix(in_oklch,var(--accent-soft)_35%,var(--field))] px-4 py-3 text-center">
              <Show
                when={pendingCombo()}
                fallback={
                  <span class="text-[12.5px] text-[var(--fg-muted)]">
                    Waiting for key press…
                  </span>
                }
              >
                <KeyCaps caps={keyComboToCaps(pendingCombo()!)} size="lg" />
              </Show>
            </div>

            <Show when={pendingConflicts().length > 0}>
              <div class="flex items-center gap-2 rounded-[9px] bg-[color-mix(in_oklch,var(--danger)_14%,transparent)] px-3 py-2 text-[11.5px] text-[var(--danger)]">
                <Icon icon={AlertTriangle} size={14} class="shrink-0" />
                <span>
                  Already assigned to{" "}
                  <strong>
                    {pendingConflicts()
                      .map((c) => c.label)
                      .join(", ")}
                  </strong>
                  .
                </span>
              </div>
            </Show>

            <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div class="flex items-center gap-1.5">
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    const target = editing();
                    if (!target) return;
                    app.setKeybinding(target.id, "");
                    setEditing(null);
                    setPendingCombo(null);
                  }}
                >
                  <Icon icon={Trash2} size={12} />
                  Unbind
                </Button>
                <Show when={isCustomized(editing()!.id, app.keybindings())}>
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => {
                      const target = editing();
                      if (!target) return;
                      app.resetKeybinding(target.id);
                      setEditing(null);
                      setPendingCombo(null);
                    }}
                  >
                    <Icon icon={RotateCcw} size={12} />
                    Reset
                  </Button>
                </Show>
              </div>
              <div class="flex items-center gap-1.5">
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    setEditing(null);
                    setPendingCombo(null);
                  }}
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  size="xs"
                  disabled={!pendingCombo()}
                  onClick={() => {
                    const target = editing();
                    const next = pendingCombo();
                    if (!target || !next) return;
                    app.setKeybinding(target.id, next);
                    setEditing(null);
                    setPendingCombo(null);
                  }}
                >
                  Save
                </Button>
              </div>
            </div>
          </div>
        </div>
      </Show>
    </div>
  );
}
