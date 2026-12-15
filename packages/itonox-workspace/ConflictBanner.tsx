/** @jsxImportSource @solidjs/web */
import { TriangleAlert } from "lucide";
import { createMemo, createSignal, For, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import { points } from "@itonox/core/extensions";
import {
  assembleNote,
  conflictOf,
  noteData,
  noteTitle,
  type Note,
} from "@itonox/core/notes";
import { withProp } from "@itonox/core/properties";
import { Button } from "@itonox/ui/Button";
import { Icon } from "@itonox/ui/Icon";

const copySuffix = /\s*\((?:conflict copy|OneNote conflict)\)$/i;

/**
 * Banner above a conflict copy and the note it was split from, for any sync
 * source. Sources add buttons with `points.conflictActions`.
 */
export function ConflictBanner(props: { note: Note }) {
  const app = useApp();
  const [busy, setBusy] = createSignal(false);

  const view = createMemo(() => {
    const note = props.note;
    const info = conflictOf(note);
    const isCopy = !!info;
    const other = info
      ? app.notes().find((n) => n.id === info.of)
      : app.notes().find((n) => conflictOf(n)?.of === note.id);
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
    app.flushCanvasChanges();
    const { copy, original } = v;
    const title = noteTitle(copy).replace(copySuffix, "");
    const now = Date.now();
    app.commit(
      app
        .latestNotes()
        .filter((n) => n.id !== copy.id)
        .map((n) => {
          if (n.id !== original?.id) return n;
          if (winner === "original") return n;
          const { conflict: _conflict, ...rest } = copy.properties;
          const copyLink = rest["onenote:link"];
          const properties = {
            ...rest,
            title,
            modified: now,
            ...(copyLink && typeof copyLink === "object" && !Array.isArray(copyLink)
              ? { "onenote:link": { ...copyLink, lastSyncedAt: now } }
              : n.properties["onenote:link"] !== undefined
                ? { "onenote:link": n.properties["onenote:link"] }
                : {}),
          };
          return assembleNote(n.id, properties, noteData(copy));
        })
        // Without the original, the copy itself becomes the note.
        .concat(
          original
            ? []
            : [withProp(withProp(copy, "title", title), "conflict", undefined)],
        ),
    );
    if (original) {
      app.open(original.id, undefined, true);
      // Opening an already-active canvas keeps its scene; show the kept version.
      if (winner === "copy") app.reloadCanvas(original.id);
    }
    app.setMessage(`Resolved conflict: kept ${winner === "copy" ? "the other" : "this"} version of "${title}".`);
  }

  function keepBoth() {
    const v = view();
    if (!v) return;
    app.commit(
      app.latestNotes().map((n) =>
        n.id === v.copy.id
          ? withProp(
              withProp(
                withProp(n, "title", noteTitle(n).replace(copySuffix, " (Copy)")),
                "conflict",
                undefined,
              ),
              "onenote:link",
              undefined,
            )
          : n,
      ),
    );
    app.setMessage("Kept both notes as separate copies.");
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
                  onClick={() => app.open(other().id, undefined, true)}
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
            <Button size="xs" disabled={busy()} onClick={keepBoth}>
              Keep both
            </Button>
          </div>
        </div>
      )}
    </Show>
  );
}
