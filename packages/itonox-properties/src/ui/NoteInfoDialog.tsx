/** @jsxImportSource @solidjs/web */
import { EyeOff, Info, Lock, Search } from "lucide";
import { createMemo, createSignal, For, Show } from "solid-js";
import { Dynamic } from "@solidjs/web";
import { useApp } from "@itonox/core/context";
import { noteTitle, type Note } from "@itonox/core/notes";
import {
  prop,
  valueToText,
  type PropertyEntry,
  type PropertyValue,
} from "@itonox/core/properties";
import { isEmptyValue } from "@itonox/property-types/scalars";
import { Button } from "@itonox/ui/Button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@itonox/ui/Dialog";
import { Icon } from "@itonox/ui/Icon";
import { describeType, propertyIcon } from "../propertySettingsModel";
import "@itonox/property-types/properties.css";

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
  const app = useApp();
  const property = () => props.entry.property;
  const value = () => app.properties.read(props.note, property().id);
  const display = () => {
    const raw = value();
    const spec = app.properties.spec(property().type.id);
    const empty =
      raw === undefined ||
      (spec?.isEmpty?.(raw) ?? isEmptyValue(raw));
    if (empty) return "—";
    const text = valueToText(app.properties.spec, property().type, raw);
    return text || formatRawValue(raw);
  };
  const set = (next: PropertyValue | undefined) => {
    app.setProperty(props.note.id, property().id, next);
  };

  return (
    <div
      class="note-info-row"
      data-access={property().access}
      data-type={property().type.id}
    >
      <div class="note-info-key">
        <span
          class="note-info-name"
          title={`${property().name} · ${describeType(app.properties, property().type)}`}
        >
          <Icon icon={propertyIcon(app.properties, property())} size={12} />
          <span class="truncate">{property().name}</span>
        </span>
        <span class="note-info-meta">
          <code class="note-info-code">{property().key}</code>
          <Show when={property().access === "hidden"}>
            <span class="note-info-pill note-info-pill-hidden" title="Hidden property">
              <Icon icon={EyeOff} size={10} />
              hidden
            </span>
          </Show>
          <Show when={property().access === "readonly"}>
            <span class="note-info-pill" title="Read-only automatic property">
              <Icon icon={Lock} size={10} />
              auto
            </span>
          </Show>
          <Show when={property().owner && property().owner !== "user" && property().owner !== "core"}>
            <span class="note-info-pill">{property().owner}</span>
          </Show>
        </span>
      </div>
      <div class="note-info-value">
        <Show
          when={property().access === "editable"}
          fallback={
            <span
              class="note-info-readonly"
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
      </div>
    </div>
  );
}

/**
 * Full information overview for the active note (Cmd+I), listing every
 * property—editable, automatic/read-only, hidden, and any raw stored keys.
 */
export function NoteInfoDialog() {
  const app = useApp();
  const [query, setQuery] = createSignal("");
  const [hideEmpty, setHideEmpty] = createSignal(false);

  const note = createMemo(() => app.activeNote());

  const allEntries = createMemo(() => app.properties.all());

  const matches = (entry: PropertyEntry, current: Note) => {
    const raw = app.properties.read(current, entry.property.id);
    const spec = app.properties.spec(entry.property.type.id);
    const empty =
      raw === undefined ||
      (spec?.isEmpty?.(raw) ?? isEmptyValue(raw));
    if (hideEmpty() && empty) return false;
    const q = query().trim().toLowerCase();
    if (!q) return true;
    const text = empty
      ? ""
      : valueToText(app.properties.spec, entry.property.type, raw).toLowerCase();
    return (
      entry.property.name.toLowerCase().includes(q) ||
      entry.property.key.toLowerCase().includes(q) ||
      entry.property.id.toLowerCase().includes(q) ||
      entry.property.owner.toLowerCase().includes(q) ||
      entry.property.access.toLowerCase().includes(q) ||
      text.includes(q)
    );
  };

  const editable = createMemo(() => {
    const current = note();
    if (!current) return [];
    return allEntries().filter(
      (entry) => entry.property.access === "editable" && matches(entry, current),
    );
  });

  const automatic = createMemo(() => {
    const current = note();
    if (!current) return [];
    return allEntries().filter(
      (entry) => entry.property.access === "readonly" && matches(entry, current),
    );
  });

  const hidden = createMemo(() => {
    const current = note();
    if (!current) return [];
    return allEntries().filter(
      (entry) => entry.property.access === "hidden" && matches(entry, current),
    );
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
    () =>
      editable().length +
      automatic().length +
      hidden().length +
      extraKeys().length,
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
            class="note-info-dialog"
            onKeyDown={(event: KeyboardEvent) => {
              if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "i") {
                event.preventDefault();
                setInfoOpen(false);
              }
            }}
          >
            <DialogHeader>
              <DialogTitle class="note-info-title">
                <Icon icon={Info} size={15} class="text-fg-muted" />
                <span class="truncate">{noteTitle(current()) || "Untitled"}</span>
              </DialogTitle>
              <DialogDescription class="note-info-subtitle">
                <span class="note-info-pill">{String(prop(current(), "kind") ?? "note")}</span>
                <code class="note-info-id" title="Note ID">
                  {current().id}
                </code>
                <span class="note-info-count">
                  {allEntries().length} registered · {hidden().length} hidden
                </span>
              </DialogDescription>
            </DialogHeader>

            <div class="note-info-toolbar">
              <div class="note-info-search">
                <Icon icon={Search} size={13} class="text-fg-faint" />
                <input
                  type="text"
                  class="note-info-search-input"
                  placeholder="Filter properties, keys, or values…"
                  value={query()}
                  onInput={(event) => setQuery(event.currentTarget.value)}
                />
              </div>
              <button
                type="button"
                class="note-info-filter-btn"
                aria-pressed={hideEmpty() ? "true" : "false"}
                data-active={hideEmpty() ? "" : undefined}
                onClick={() => setHideEmpty((value) => !value)}
              >
                Hide empty
              </button>
            </div>

            <div class="note-info-list scroll-on-move">
              <Show
                when={totalCount() > 0}
                fallback={
                  <div class="note-info-empty">No matching properties.</div>
                }
              >
                <Show when={editable().length > 0}>
                  <section class="note-info-section">
                    <h3 class="note-info-section-title">
                      Properties <span>{editable().length}</span>
                    </h3>
                    <For each={editable()} keyed={(entry) => entry.property.id}>
                      {(entry) => (
                        <InfoPropertyRow entry={entry()} note={current()} />
                      )}
                    </For>
                  </section>
                </Show>

                <Show when={automatic().length > 0}>
                  <section class="note-info-section">
                    <h3 class="note-info-section-title">
                      Automatic <span>{automatic().length}</span>
                    </h3>
                    <For each={automatic()} keyed={(entry) => entry.property.id}>
                      {(entry) => (
                        <InfoPropertyRow entry={entry()} note={current()} />
                      )}
                    </For>
                  </section>
                </Show>

                <Show when={hidden().length > 0}>
                  <section class="note-info-section">
                    <h3 class="note-info-section-title">
                      Hidden <span>{hidden().length}</span>
                    </h3>
                    <For each={hidden()} keyed={(entry) => entry.property.id}>
                      {(entry) => (
                        <InfoPropertyRow entry={entry()} note={current()} />
                      )}
                    </For>
                  </section>
                </Show>

                <Show when={extraKeys().length > 0}>
                  <section class="note-info-section">
                    <h3 class="note-info-section-title">
                      Other stored keys <span>{extraKeys().length}</span>
                    </h3>
                    <For each={extraKeys()}>
                      {(item) => (
                        <div class="note-info-row" data-access="hidden">
                          <div class="note-info-key">
                            <code class="note-info-code">{item[0]}</code>
                          </div>
                          <div class="note-info-value">
                            <span
                              class="note-info-readonly"
                              title={formatRawValue(item[1])}
                            >
                              {formatRawValue(item[1])}
                            </span>
                          </div>
                        </div>
                      )}
                    </For>
                  </section>
                </Show>
              </Show>
            </div>

            <DialogFooter>
              <Button
                variant="ghost"
                class="me-auto"
                onClick={() => {
                  setInfoOpen(false);
                  app.openSettings("properties");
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
