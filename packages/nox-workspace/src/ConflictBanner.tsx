/** @jsxImportSource @solidjs/web */
import { TriangleAlert } from "lucide";
import { createMemo, createSignal, For, Show } from "solid-js";
import { points, useServices } from "@nox/core/extensions";
import { conflictOf, type Note } from "@nox/core/notes";
import { Button } from "@nox/ui/Button";
import { Icon } from "@nox/ui/Icon";
import { keepBoth, resolveConflict, resolvedTitle } from "./conflictResolution";

/**
 * Banner above a conflict copy and the note it was split from, for any sync
 * source. Sources add buttons with `points.conflictActions`.
 */
export function ConflictBanner(props: { note: Note }) {
  const { canvas, notes, spaces, ui } = useServices();
  const [busy, setBusy] = createSignal(false);

  const view = createMemo(() => {
    const note = props.note;
    const info = conflictOf(note);
    const isCopy = !!info;
    const other = info
      ? notes.all().find((n) => n.id === info.of)
      : notes.all().find((n) => conflictOf(n)?.of === note.id);
    if (!isCopy && !other) return undefined;
    const copy = isCopy ? note : other!;
    return { isCopy, other, copy, original: isCopy ? other : note };
  });

  const extra = () => {
    const v = view();
    if (!v) return [];
    const source = conflictOf(v.copy)?.source;
    return points.conflictActions.items()
      .filter((entry) => entry.source === source)
      .flatMap((entry) => entry.actions(props.note, v.other));
  };

  /** Resolves with `keep` (the copy or the original) surviving under the original's id. */
  function keep(winner: "copy" | "original") {
    const v = view();
    if (!v) return;
    canvas.flush();
    const { copy, original } = v;
    const links = points.syncLinks.items();
    const title = resolvedTitle(copy, links);
    notes.commit(
      resolveConflict(notes.latest(), copy, original, winner, links, Date.now()),
      "user",
    );
    if (original) {
      spaces.open({ type: "note", id: original.id }, { keep: true });
      // Opening an already-active canvas keeps its scene; show the kept version.
      if (winner === "copy") canvas.reload(original.id);
    }
    ui.message(`Resolved conflict: kept ${winner === "copy" ? "the other" : "this"} version of "${title}".`);
  }

  function keepBothVersions() {
    const v = view();
    if (!v) return;
    notes.commit(keepBoth(notes.latest(), v.copy.id, points.syncLinks.items()), "user");
    ui.message("Kept both notes as separate copies.");
  }

  const run = async (action: () => void | Promise<void>) => {
    if (busy()) return;
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Show when={view()}>
      {(v) => (
        <div
          class="flex flex-wrap items-center justify-between gap-2.5 border-b border-[color-mix(in_oklch,var(--warning)_35%,transparent)] bg-[color-mix(in_oklch,var(--warning)_12%,transparent)] px-4 py-[9px] text-xs"
          role="alert"
        >
          <div class="flex min-w-0 items-start gap-2.5">
            <Icon icon={TriangleAlert} size={15} class="mt-0.5 text-warning" />
            <div>
              <div class="font-medium">
                {v().isCopy ? "Conflict copy (the other version)" : "Conflict detected (this version)"}
              </div>
              <p class="m-0 text-xs text-surface-muted">
                {conflictOf(v().copy)?.summary ??
                  "This note changed in two places, so both versions were kept."}
              </p>
            </div>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <Show when={v().other}>
              {(other) => (
                <Button
                  size="xs"
                  disabled={busy()}
                  onClick={() => spaces.open({ type: "note", id: other().id }, { keep: true })}
                >
                  Open other
                </Button>
              )}
            </Show>
            <For each={extra()}>
              {(action) => (
                <Button
                  size="xs"
                  variant={action.primary ? "primary" : undefined}
                  disabled={busy()}
                  onClick={() => void run(action.run)}
                >
                  {action.label}
                </Button>
              )}
            </For>
            <Button
              size="xs"
              variant="outline"
              disabled={busy()}
              onClick={() => keep(v().isCopy ? "copy" : "original")}
            >
              Keep this
            </Button>
            <Show when={v().other}>
              <Button
                size="xs"
                variant="outline"
                disabled={busy()}
                onClick={() => keep(v().isCopy ? "original" : "copy")}
              >
                Keep other
              </Button>
            </Show>
            <Button size="xs" disabled={busy()} onClick={keepBothVersions}>
              Keep both
            </Button>
          </div>
        </div>
      )}
    </Show>
  );
}
