/** @jsxImportSource @solidjs/web */
import { EyeOff, Info, Lock, Search } from "lucide";
import { createMemo, createSignal, For, Show } from "solid-js";
import { Dynamic } from "@solidjs/web";
import { noteTitle, type Note } from "@nox/core/notes";
import {
  valueToText,
  type PropertyEntry,
  type PropertyValue,
} from "@nox/core/properties";
import { isEmptyValue } from "@nox/property-types/scalars";
import { Button } from "@nox/ui/Button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@nox/ui/Dialog";
import { Icon } from "@nox/ui/Icon";
import { describeType, propertyIcon } from "../propertySettingsModel";
import "@nox/property-types/properties.css";
import { cn } from "@nox/ui/cn";
import {
  propertyCount,
  propertyName,
  propertyRow,
  propertyValue,
} from "../propertyStyles";
import { useServices } from "@nox/core/extensions";

const [infoOpen, setInfoOpen] = createSignal(false);

export const noteInfoOpen = infoOpen;
export const openNoteInfo = () => setInfoOpen(true);
export const closeNoteInfo = () => setInfoOpen(false);
export const toggleNoteInfo = () => setInfoOpen((open) => !open);

function formatRawValue(value: unknown): string {
  if (value === undefined) return "—";
  if (value === null) return "null";
  if (typeof value === "string") return value || "—";
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function InfoPropertyRow(props: {
  entry: PropertyEntry;
  note: Note;
}) {
  const services = useServices();
  const property = () => props.entry.property;
  const value = () => services.properties.read(props.note, property().id);
  const display = () => {
    const raw = value();
    const spec = services.properties.spec(property().type.id);
    const empty =
      raw === undefined ||
      (spec?.isEmpty?.(raw) ?? isEmptyValue(raw));
    if (empty) return "—";
    const text = valueToText(services.properties.spec, property().type, raw);
    return text || formatRawValue(raw);
  };
  const set = (next: PropertyValue | undefined) => {
    services.propertyActions.setProperty(props.note.id, property().id, next);
  };
  const accessNote = () =>
    property().access === "hidden"
      ? " · hidden"
      : property().access === "readonly"
        ? " · read-only"
        : "";

  return (
    <div
      class={cn(propertyRow, "grid-cols-[minmax(110px,165px)_minmax(0,1fr)]")}
      data-access={property().access}
      data-type={property().type.id}
    >
      <span
        class={propertyName}
        title={`${property().name} (${property().key}) · ${describeType(services.properties, property().type)}${accessNote()}`}
      >
        <Icon icon={propertyIcon(services.properties, property())} size={12} />
        <span class="truncate">{property().name}</span>
        <Show when={property().access === "hidden"}>
          <Icon
            icon={EyeOff}
            size={11}
            class="ml-auto flex-none text-fg-faint opacity-65"
            aria-label="Hidden"
          />
        </Show>
        <Show when={property().access === "readonly"}>
          <Icon
            icon={Lock}
            size={10}
            class="ml-auto flex-none text-fg-faint opacity-65"
            aria-label="Read-only"
          />
        </Show>
      </span>
      <span class={propertyValue}>
        <Show
          when={property().access === "editable"}
          fallback={
            <span
              class="min-w-0 truncate px-1.5 text-[12px] text-surface-fg tabular-nums select-text data-empty:text-fg-faint"
              data-empty={display() === "—" ? "" : undefined}
              title={display()}
            >
              {display()}
            </span>
          }
        >
          <Dynamic
            component={property().render(property().type)}
            note={props.note}
            property={property()}
            value={value()}
            place="panel"
            announce={() => {}}
            onChange={set}
          />
        </Show>
      </span>
    </div>
  );
}

/**
 * Full information overview for the active note (Cmd+I), listing every
 * property—editable, read-only, hidden, and any raw stored keys—in one
 * unified property-row list.
 */
export function NoteInfoDialog() {
  const services = useServices();
  const [query, setQuery] = createSignal("");
  const [hideEmpty, setHideEmpty] = createSignal(false);

  const note = createMemo(() => services.spaces.activeNote());
  const allEntries = createMemo(() => services.properties.all());

  const accessRank = (access: PropertyEntry["property"]["access"]) =>
    access === "editable" ? 0 : access === "readonly" ? 1 : 2;

  const filteredEntries = createMemo(() => {
    const current = note();
    if (!current) return [];
    const q = query().trim().toLowerCase();
    return allEntries()
      .filter((entry) => {
        const raw = services.properties.read(current, entry.property.id);
        const spec = services.properties.spec(entry.property.type.id);
        const empty =
          raw === undefined ||
          (spec?.isEmpty?.(raw) ?? isEmptyValue(raw));
        if (hideEmpty() && empty) return false;
        if (!q) return true;
        const text = empty
          ? ""
          : valueToText(services.properties.spec, entry.property.type, raw).toLowerCase();
        return (
          entry.property.name.toLowerCase().includes(q) ||
          entry.property.key.toLowerCase().includes(q) ||
          entry.property.id.toLowerCase().includes(q) ||
          entry.property.owner.toLowerCase().includes(q) ||
          entry.property.access.toLowerCase().includes(q) ||
          text.includes(q)
        );
      })
      .sort((a, b) => accessRank(a.property.access) - accessRank(b.property.access));
  });

  const extraKeys = createMemo(() => {
    const current = note();
    if (!current?.properties) return [];
    const known = new Set(allEntries().map((entry) => entry.property.id));
    const q = query().trim().toLowerCase();
    return Object.entries(current.properties)
      .filter(([key, value]) => {
        if (known.has(key)) return false;
        if (hideEmpty() && (value === undefined || isEmptyValue(value))) {
          return false;
        }
        if (!q) return true;
        return (
          key.toLowerCase().includes(q) ||
          formatRawValue(value).toLowerCase().includes(q)
        );
      })
      .sort(([a], [b]) => a.localeCompare(b));
  });

  const totalCount = createMemo(
    () => filteredEntries().length + extraKeys().length,
  );

  return (
    <Dialog
      open={infoOpen() && !!note()}
      onOpenChange={(open) => {
        if (!open) {
          setInfoOpen(false);
          setQuery("");
        }
      }}
    >
      <Show when={note()}>
        {(current) => (
          <DialogContent
            class="w-[min(760px,calc(100vw-32px))] max-h-[min(80vh,720px)]"
            onKeyDown={(event: KeyboardEvent) => {
              if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "i") {
                event.preventDefault();
                setInfoOpen(false);
              }
            }}
          >
            <DialogHeader>
              <DialogTitle class="flex min-w-0 items-center gap-[7px]">
                <Icon icon={Info} size={15} class="text-fg-muted" />
                <span class="truncate">{noteTitle(current()) || "Untitled"}</span>
                <span class={propertyCount}>{allEntries().length}</span>
              </DialogTitle>
            </DialogHeader>

            <div class="mt-0.5 mb-1.5 flex items-center gap-2">
              <div class="flex h-[30px] min-w-0 flex-1 items-center gap-1.5 rounded-sm bg-field px-[9px] shadow-[inset_0_0_0_1px_var(--border)] focus-within:shadow-[inset_0_0_0_1px_var(--accent)]">
                <Icon icon={Search} size={13} class="text-fg-faint" />
                <input
                  type="text"
                  class="min-w-0 flex-1 bg-transparent text-[12.5px] text-surface-fg outline-none placeholder:text-fg-faint"
                  placeholder="Filter properties…"
                  value={query()}
                  onInput={(event) => setQuery(event.currentTarget.value)}
                />
              </div>
              <button
                type="button"
                class="h-[30px] flex-none cursor-pointer rounded-sm bg-surface-2 px-2.5 text-[12px] font-medium text-surface-muted shadow-[inset_0_0_0_1px_var(--border)] hover:text-surface-fg data-active:bg-accent-soft data-active:text-surface-fg data-active:shadow-[inset_0_0_0_1px_var(--accent)]"
                aria-pressed={hideEmpty() ? "true" : "false"}
                data-active={hideEmpty() ? "" : undefined}
                onClick={() => setHideEmpty((value) => !value)}
              >
                Hide empty
              </button>
            </div>

            <div class="scroll-on-move flex min-h-40 flex-1 flex-col gap-0.5 overflow-y-auto px-0.5 pt-1 pb-2 text-[12px]">
              <Show
                when={totalCount() > 0}
                fallback={
                  <div class="px-3 py-7 text-center text-[12.5px] text-fg-faint">No matching properties.</div>
                }
              >
                <For each={filteredEntries()} keyed={(entry) => entry.property.id}>
                  {(entry) => (
                    <InfoPropertyRow entry={entry()} note={current()} />
                  )}
                </For>
                <For each={extraKeys()}>
                  {(item) => (
                    <div
                      class={cn(propertyRow, "grid-cols-[minmax(110px,165px)_minmax(0,1fr)]")}
                      data-access="hidden"
                    >
                      <span class={propertyName} title={`${item[0]} · hidden`}>
                        <Icon icon={EyeOff} size={12} />
                        <span class="truncate">{item[0]}</span>
                      </span>
                      <span class={propertyValue}>
                        <span
                          class="min-w-0 truncate px-1.5 text-[12px] text-surface-fg tabular-nums select-text"
                          title={formatRawValue(item[1])}
                        >
                          {formatRawValue(item[1])}
                        </span>
                      </span>
                    </div>
                  )}
                </For>
              </Show>
            </div>

            <DialogFooter>
              <Button
                variant="ghost"
                class="me-auto"
                onClick={() => {
                  setInfoOpen(false);
                  services.ui.openSettings("properties");
                }}
              >
                Manage properties…
              </Button>
              <Button variant="primary" onClick={() => setInfoOpen(false)}>
                Done
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Show>
    </Dialog>
  );
}
