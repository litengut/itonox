/** @jsxImportSource @solidjs/web */
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onSettled,
  Show,
} from "solid-js";
import {
  CircleDot,
  ExternalLink,
  List,
  LocateFixed,
  MapPin,
  Search,
  SlidersHorizontal,
  X,
} from "lucide";
import { useApp } from "@itonox/core/context";
import { useServices } from "@itonox/core/extensions";
import { runQueryPipeline } from "@itonox/query/pipeline";
import { parseUnifiedQuery } from "@itonox/query/unifiedQuery";
import {
  createQueryInputState,
  QueryCompletionChips,
  QueryFeedbackBar,
  QueryHighlightOverlay,
  QueryTokenPills,
} from "@itonox/sidebar/ui/QueryHighlights";
import { Button } from "@itonox/ui/Button";
import { Icon } from "@itonox/ui/Icon";
import { mapApi, onMapEvent } from "../client";
import {
  extractMapNotes,
  listRingProperties,
  listRingPropertyValues,
} from "../extract";
import type { MapAvailability, MapNoteItem, MapStyleMode } from "../types";
import "./map.css";

function ringWrapperStyle(colors: readonly string[] | undefined): string | undefined {
  if (!colors || colors.length === 0) return undefined;
  const shown = colors.slice(0, 6);
  if (shown.length === 1) {
    return `background: ${shown[0]}`;
  }
  const step = 360 / shown.length;
  const stops = shown.map((color, idx) => {
    const start = (idx * step).toFixed(2);
    const end = ((idx + 1) * step).toFixed(2);
    return `${color} ${start}deg ${end}deg`;
  });
  return `background: conic-gradient(${stops.join(", ")})`;
}

const RING_STORAGE_KEY = "itonox:map:ring-config";

interface StoredRingConfig {
  propertyId: string;
  valuesByProperty: Record<string, string[]>;
}

function loadRingConfig(): StoredRingConfig {
  try {
    const raw = localStorage.getItem(RING_STORAGE_KEY);
    if (!raw) return { propertyId: "tags", valuesByProperty: {} };
    const parsed = JSON.parse(raw) as Partial<StoredRingConfig>;
    return {
      propertyId: typeof parsed.propertyId === "string" ? parsed.propertyId : "tags",
      valuesByProperty:
        parsed.valuesByProperty && typeof parsed.valuesByProperty === "object"
          ? parsed.valuesByProperty
          : {},
    };
  } catch {
    return { propertyId: "tags", valuesByProperty: {} };
  }
}

function saveRingConfig(config: StoredRingConfig) {
  try {
    localStorage.setItem(RING_STORAGE_KEY, JSON.stringify(config));
  } catch {}
}

export function MapPage(props: { active: boolean }) {
  const app = useApp();
  const services = useServices();

  let hostRef!: HTMLDivElement;

  const initialRing = loadRingConfig();
  const [availability, setAvailability] = createSignal<MapAvailability | null>(null);
  const [attached, setAttached] = createSignal(false);
  const [mapStyle, setMapStyle] = createSignal<MapStyleMode>("standard");
  const [listOpen, setListOpen] = createSignal(false);
  const [selectedId, setSelectedId] = createSignal<string | null>(null);
  const [query, setQuery] = createSignal("");
  const [queryFocused, setQueryFocused] = createSignal(false);
  const [ringPropertyId, setRingPropertyId] = createSignal<string>(initialRing.propertyId);
  const [ringValuesByProp, setRingValuesByProp] = createSignal<Record<string, string[]>>(
    initialRing.valuesByProperty,
  );
  const [ringPickerOpen, setRingPickerOpen] = createSignal(false);

  const ringProperties = createMemo(() => listRingProperties(services.properties));

  const selectedRingValues = createMemo<string[]>(() => {
    const propId = ringPropertyId();
    if (!propId) return [];
    return ringValuesByProp()[propId] ?? [];
  });

  function setSelectedRingValues(next: string[]) {
    const propId = ringPropertyId();
    if (!propId) return;
    setRingValuesByProp((prev) => ({ ...prev, [propId]: next }));
  }

  function toggleRingValue(label: string) {
    const lower = label.toLowerCase();
    const current = selectedRingValues();
    const exists = current.some((v) => v.toLowerCase() === lower);
    setSelectedRingValues(
      exists
        ? current.filter((v) => v.toLowerCase() !== lower)
        : [...current, label],
    );
  }

  // Persist ring property & selected values across sessions.
  createEffect(
    () => ({ propertyId: ringPropertyId(), valuesByProperty: ringValuesByProp() }),
    (cfg) => saveRingConfig(cfg),
  );

  const parsedQuery = createMemo(() =>
    parseUnifiedQuery(query(), services.properties),
  );
  const hasQuery = () => query().trim().length > 0;
  const hasQueryError = () => hasQuery() && !parsedQuery().valid;

  const editor = createQueryInputState({
    query,
    setQuery,
    parsed: parsedQuery,
    catalog: services.properties,
    tagOptions: app.tagOptions,
    enabled: () => queryFocused() || hasQuery(),
  });

  const allMapItems = createMemo(() =>
    extractMapNotes(app.notes(), services.properties, {
      ringPropertyId: ringPropertyId() || null,
      ringValues: selectedRingValues(),
    }),
  );

  const allMapItemsById = createMemo(
    () => new Map(allMapItems().map((item) => [item.id, item])),
  );

  const locatedNotes = createMemo(() => {
    const byId = allMapItemsById();
    return app.notes().filter((note) => byId.has(note.id));
  });

  const availableRingValues = createMemo(() =>
    listRingPropertyValues(
      locatedNotes(),
      services.properties,
      ringPropertyId() || null,
    ),
  );

  const selectedRingColors = createMemo(() => {
    const selected = selectedRingValues();
    if (selected.length === 0) return [];
    const byLower = new Map(
      availableRingValues().map((v) => [v.label.toLowerCase(), v.colorHex]),
    );
    return selected
      .map((label) => byLower.get(label.toLowerCase()))
      .filter((hex): hex is string => Boolean(hex));
  });

  const mapNotes = createMemo<MapNoteItem[]>((prev) => {
    const all = allMapItems();
    if (!query().trim()) return all;
    const parsed = parsedQuery();
    if (!parsed.valid) return prev ?? all;
    const byId = allMapItemsById();
    const matched = runQueryPipeline({
      notes: locatedNotes(),
      parsed,
      catalog: services.properties,
    }).results;
    const out: MapNoteItem[] = [];
    for (const hit of matched) {
      const item = byId.get(hit.note.id);
      if (item) out.push(item);
    }
    return out;
  });

  // Hide the native NSView whenever a Chromium overlay sits above the content card.
  const nativeVisible = createMemo(
    () =>
      props.active &&
      attached() &&
      availability()?.available === true &&
      !app.paletteOpen() &&
      !app.settingsOpen() &&
      app.libraryMode() === "closed" &&
      app.form() === null,
  );

  let frameRaf = 0;
  function pushFrame() {
    if (!hostRef || !attached()) return;
    const rect = hostRef.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    void mapApi.invoke("set-frame", {
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height,
      cornerRadius: 0,
    });
  }

  function scheduleFrame() {
    if (frameRaf) cancelAnimationFrame(frameRaf);
    frameRaf = requestAnimationFrame(() => {
      frameRaf = 0;
      pushFrame();
    });
  }

  onSettled(() => {
    let disposed = false;

    const unsubEvent = onMapEvent((event) => {
      if (disposed) return;
      if (event.type === "select") {
        setSelectedId(event.noteId);
      } else if (event.type === "open") {
        services.spaces.open({ type: "note", id: event.noteId });
      }
    });

    const observer = new ResizeObserver(() => scheduleFrame());
    if (hostRef) observer.observe(hostRef);
    window.addEventListener("resize", scheduleFrame);
    window.visualViewport?.addEventListener("resize", scheduleFrame);
    const hideOnUnload = () => {
      void mapApi.invoke("set-visible", false).catch(() => {});
    };
    window.addEventListener("beforeunload", hideOnUnload);

    void mapApi
      .invoke("attach")
      .then((res) => {
        if (disposed) return;
        setAvailability(res);
        if (res.available) {
          setAttached(true);
          scheduleFrame();
        }
      })
      .catch((err) => {
        if (disposed) return;
        setAvailability({
          available: false,
          reason: err instanceof Error ? err.message : String(err),
        });
      });

    return () => {
      disposed = true;
      unsubEvent();
      observer.disconnect();
      window.removeEventListener("resize", scheduleFrame);
      window.visualViewport?.removeEventListener("resize", scheduleFrame);
      window.removeEventListener("beforeunload", hideOnUnload);
      if (frameRaf) cancelAnimationFrame(frameRaf);
      void mapApi.invoke("set-visible", false).catch(() => {});
    };
  });

  // Keep native visibility synced with active tab and overlays.
  createEffect(
    () => ({ attached: attached(), visible: nativeVisible() }),
    ({ attached: isAttached, visible }) => {
      if (!isAttached) return;
      if (visible) pushFrame();
      void mapApi.invoke("set-visible", visible);
    },
  );

  // Sync filtered notes (with location, preview & ring colors) into Apple Maps.
  createEffect(
    () => ({ attached: attached(), items: mapNotes() }),
    ({ attached: isAttached, items }) => {
      if (!isAttached) return;
      void mapApi.invoke("set-notes", items);
    },
  );

  // Sync light/dark appearance with Nox.
  createEffect(
    () => ({ attached: attached(), appearance: app.appearance() }),
    ({ attached: isAttached, appearance }) => {
      if (!isAttached) return;
      void mapApi.invoke("set-appearance", appearance);
    },
  );

  // Sync map style (Standard / Hybrid / Satellite).
  createEffect(
    () => ({ attached: attached(), style: mapStyle() }),
    ({ attached: isAttached, style }) => {
      if (!isAttached) return;
      void mapApi.invoke("set-map-type", style);
    },
  );

  // Re-measure frame when sidebar width, list drawer, ring bar, or query feedback changes.
  createEffect(
    () => ({
      attached: attached(),
      list: listOpen(),
      ringPicker: ringPickerOpen(),
      sidebarW: app.sidebarWidth(),
      collapsed: app.sidebarCollapsed(),
      queryLen: query().length,
      completions: editor.displayedCompletions().length,
      diagnostics: parsedQuery().diagnostics.length,
    }),
    ({ attached: isAttached }) => {
      if (isAttached) scheduleFrame();
    },
  );

  const styles: { id: MapStyleMode; label: string }[] = [
    { id: "standard", label: "Standard" },
    { id: "hybrid", label: "Hybrid" },
    { id: "imagery", label: "Satellite" },
  ];

  const countLabel = () => {
    const shown = mapNotes().length;
    const total = allMapItems().length;
    if (hasQuery() && parsedQuery().valid) {
      return `${shown} / ${total} ${total === 1 ? "note" : "notes"}`;
    }
    return `${shown} ${shown === 1 ? "note" : "notes"}`;
  };

  return (
    <section class="map-page">
      <header class="map-toolbar">
        <div class="map-toolbar-left">
          <Icon icon={MapPin} size={15} />
          <span class="map-toolbar-title">Notes Map</span>
          <span class="map-toolbar-count">{countLabel()}</span>
        </div>

        <div
          class="map-query-field"
          data-invalid={hasQueryError() ? "" : undefined}
          onClick={() => editor.focusInput()}
        >
          <Icon icon={Search} size={13} class="map-query-icon" />
          <div class="map-query-tokens">
            <QueryTokenPills
              pills={editor.pills()}
              tagsByName={editor.tagsByName()}
              onRemove={editor.removePill}
            />
            <div class="map-query-input-wrap">
              <QueryHighlightOverlay
                ref={editor.setHighlightsRef}
                raw={editor.inputText()}
                tokens={editor.inputTokens()}
                tagsByName={editor.tagsByName()}
                class="map-query-input"
              />
              <input
                ref={(el) => editor.setInputRef(el)}
                class="map-query-input map-query-input-real"
                type="search"
                placeholder={
                  editor.pills().length > 0
                    ? "Filter…"
                    : "Query map notes (#tag, property:value, text)…"
                }
                aria-label="Filter map notes"
                aria-invalid={hasQueryError() ? "true" : "false"}
                autocomplete="off"
                spellcheck={false}
                value={editor.inputText()}
                onFocus={() => setQueryFocused(true)}
                onBlur={() => setQueryFocused(false)}
                onInput={(event) => {
                  editor.setInputText(event.currentTarget.value);
                  queueMicrotask(editor.syncHighlights);
                }}
                onClick={editor.syncHighlights}
                onKeyUp={editor.syncHighlights}
                onScroll={editor.syncHighlights}
                onKeyDown={(event) => {
                  if (event.key === "Backspace" && editor.popLastPill()) {
                    event.preventDefault();
                    return;
                  }
                  if (event.key === "Tab" && editor.cycleCompletion(event.shiftKey ? -1 : 1)) {
                    event.preventDefault();
                    return;
                  }
                  if (event.key === " " && editor.consumeSpace()) {
                    event.preventDefault();
                    return;
                  }
                  if (event.key === "Escape" && query()) {
                    event.stopPropagation();
                    setQuery("");
                  }
                }}
              />
            </div>
          </div>
          <Show when={hasQuery()}>
            <button
              type="button"
              class="map-query-clear"
              title="Clear query"
              aria-label="Clear query"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.stopPropagation();
                setQuery("");
                editor.focusInput();
              }}
            >
              <Icon icon={X} size={12} />
            </button>
          </Show>
        </div>

        <div class="map-toolbar-actions">
          <div class="map-ring-group">
            <label class="map-ring-picker" title="Property controlling the rings around map previews">
              <Icon icon={CircleDot} size={13} class="map-ring-picker-icon" />
              <span class="map-ring-picker-label">Ring</span>
              <select
                class="map-ring-select"
                aria-label="Ring color property"
                value={ringPropertyId()}
                onChange={(e) => {
                  const next = e.currentTarget.value;
                  setRingPropertyId(next);
                  if (!next) setRingPickerOpen(false);
                }}
              >
                <option value="">None</option>
                <For each={ringProperties()}>
                  {(prop) => <option value={prop.id}>{prop.name}</option>}
                </For>
              </select>
            </label>

            <Show when={ringPropertyId()}>
              <button
                type="button"
                class="map-ring-filter-btn"
                data-active={
                  ringPickerOpen() || selectedRingValues().length > 0
                    ? ""
                    : undefined
                }
                title="Choose which values show on the outer ring (e.g. restaurant, activity)"
                aria-expanded={ringPickerOpen() ? "true" : "false"}
                onClick={() => setRingPickerOpen((prev) => !prev)}
              >
                <Show
                  when={selectedRingValues().length > 0}
                  fallback={
                    <>
                      <Icon icon={SlidersHorizontal} size={11} />
                      <span>All</span>
                    </>
                  }
                >
                  <span class="map-ring-filter-dots">
                    <For each={selectedRingColors().slice(0, 4)}>
                      {(hex) => (
                        <span
                          class="map-ring-filter-dot"
                          style={`background: ${hex}`}
                        />
                      )}
                    </For>
                  </span>
                  <span>{selectedRingValues().length}</span>
                </Show>
              </button>
            </Show>
          </div>

          <div class="map-style-group" role="tablist" aria-label="Map style">
            <For each={styles}>
              {(item) => (
                <button
                  type="button"
                  role="tab"
                  class="map-style-btn"
                  aria-selected={mapStyle() === item.id ? "true" : "false"}
                  data-active={mapStyle() === item.id ? "" : undefined}
                  onClick={() => setMapStyle(item.id)}
                >
                  {item.label}
                </button>
              )}
            </For>
          </div>

          <Button
            variant="ghost"
            size="icon-sm"
            title="Fit all notes on map"
            aria-label="Fit all notes on map"
            disabled={!attached() || mapNotes().length === 0}
            onClick={() => void mapApi.invoke("fit-all")}
          >
            <Icon icon={LocateFixed} size={15} />
          </Button>

          <Button
            variant={listOpen() ? "secondary" : "ghost"}
            size="icon-sm"
            title="Toggle mapped notes list"
            aria-label="Toggle mapped notes list"
            onClick={() => setListOpen((prev) => !prev)}
          >
            <Icon icon={List} size={15} />
          </Button>
        </div>
      </header>

      <Show when={ringPickerOpen() && ringPropertyId()}>
        <div class="map-ring-values-bar" aria-label="Choose ring values">
          <span class="map-ring-values-label">Show ring for:</span>
          <button
            type="button"
            class="map-ring-value-chip"
            data-selected={selectedRingValues().length === 0 ? "" : undefined}
            onClick={() => setSelectedRingValues([])}
          >
            All
          </button>
          <Show
            when={availableRingValues().length > 0}
            fallback={
              <span class="map-ring-values-empty">
                No values found on mapped notes for this property.
              </span>
            }
          >
            <For each={availableRingValues()}>
              {(item) => {
                const isSelected = () =>
                  selectedRingValues().some(
                    (v) => v.toLowerCase() === item.label.toLowerCase(),
                  );
                return (
                  <button
                    type="button"
                    class="map-ring-value-chip"
                    data-selected={isSelected() ? "" : undefined}
                    style={
                      isSelected()
                        ? `border-color: ${item.colorHex}; background: color-mix(in srgb, ${item.colorHex} 18%, transparent)`
                        : undefined
                    }
                    onClick={() => toggleRingValue(item.label)}
                  >
                    <span
                      class="map-ring-value-dot"
                      style={`background: ${item.colorHex}`}
                    />
                    <span>{item.label}</span>
                    <Show when={item.count > 0}>
                      <span class="map-ring-value-count">{item.count}</span>
                    </Show>
                  </button>
                );
              }}
            </For>
          </Show>
          <Show when={selectedRingValues().length > 0}>
            <button
              type="button"
              class="map-ring-values-clear"
              onClick={() => setSelectedRingValues([])}
            >
              Reset
            </button>
          </Show>
        </div>
      </Show>

      <Show
        when={
          (queryFocused() || hasQuery()) &&
          (parsedQuery().diagnostics.length > 0 ||
            editor.displayedCompletions().length > 0 ||
            editor.activeToken() !== undefined)
        }
      >
        <div class="map-query-assist">
          <QueryFeedbackBar
            activeToken={queryFocused() ? editor.activeToken() : undefined}
            diagnostics={parsedQuery().diagnostics}
            onApplyFix={editor.applyFix}
          />
          <Show when={queryFocused()}>
            <QueryCompletionChips
              completions={editor.displayedCompletions()}
              activeIndex={editor.activeCompletionIndex()}
              tagsByName={editor.tagsByName()}
              onSelect={editor.applyCompletion}
            />
          </Show>
        </div>
      </Show>

      <Show when={availability()?.available && allMapItems().length === 0}>
        <div class="map-empty-banner">
          <Icon icon={MapPin} size={13} />
          <span>
            No notes have a <code>location</code> property yet. Add{" "}
            <code>location</code> (coordinates like <code>48.8566, 2.3522</code>{" "}
            or a place name) and an optional <code>preview</code> property
            (image URL or text) to any note.
          </span>
        </div>
      </Show>

      <Show
        when={
          availability()?.available &&
          allMapItems().length > 0 &&
          hasQuery() &&
          parsedQuery().valid &&
          mapNotes().length === 0
        }
      >
        <div class="map-empty-banner">
          <Icon icon={Search} size={13} />
          <span>No mapped notes match this query.</span>
          <button
            type="button"
            class="map-banner-clear"
            onClick={() => setQuery("")}
          >
            Clear query
          </button>
        </div>
      </Show>

      <div class="map-body">
        <div class="map-native-host" ref={hostRef}>
          <Show when={availability() && !availability()!.available}>
            <div class="map-status-unavailable">
              <Icon icon={MapPin} size={28} />
              <h2>Apple Maps unavailable</h2>
              <p>{availability()?.reason}</p>
            </div>
          </Show>
        </div>

        <Show when={listOpen()}>
          <aside class="map-list-drawer scroll-on-move" aria-label="Mapped notes">
            <Show
              when={mapNotes().length > 0}
              fallback={
                <div class="map-status-empty">
                  <p>
                    {hasQuery()
                      ? "No mapped notes match this query."
                      : "No notes have a location property yet."}
                  </p>
                </div>
              }
            >
              <For each={mapNotes()} keyed={(item) => item.id}>
                {(item) => (
                  <button
                    type="button"
                    class="map-list-item"
                    data-selected={selectedId() === item().id ? "" : undefined}
                    onClick={() => {
                      setSelectedId(item().id);
                      void mapApi.invoke("focus-note", item().id);
                    }}
                    onDblClick={() =>
                      services.spaces.open({ type: "note", id: item().id })
                    }
                  >
                    <div
                      class="map-list-circle-ring"
                      style={ringWrapperStyle(item().ringColors)}
                    >
                      <div
                        class="map-list-circle"
                        style={
                          item().accentHex
                            ? `background: ${item().accentHex}`
                            : undefined
                        }
                      >
                        <Show
                          when={item().previewImage}
                          fallback={item().title.trim().charAt(0).toUpperCase() || "•"}
                        >
                          {(src) => <img src={src()} alt="" />}
                        </Show>
                      </div>
                    </div>
                    <div class="map-list-meta">
                      <span class="map-list-title">{item().title}</span>
                      <Show when={item().locationText}>
                        {(loc) => <span class="map-list-sub">{loc()}</span>}
                      </Show>
                      <Show when={item().ringLabels && item().ringLabels!.length > 0}>
                        <div class="map-list-tags">
                          <For each={item().ringLabels!.slice(0, 3)}>
                            {(tag) => (
                              <span class="map-list-tag">
                                <span
                                  class="map-list-tag-dot"
                                  style={`background: ${tag.colorHex}`}
                                />
                                {tag.label}
                              </span>
                            )}
                          </For>
                        </div>
                      </Show>
                      <Show when={item().previewText}>
                        {(txt) => <span class="map-list-preview">{txt()}</span>}
                      </Show>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      class="map-list-open"
                      title="Open note"
                      aria-label={`Open ${item().title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        services.spaces.open({ type: "note", id: item().id });
                      }}
                    >
                      <Icon icon={ExternalLink} size={13} />
                    </Button>
                  </button>
                )}
              </For>
            </Show>
          </aside>
        </Show>
      </div>
    </section>
  );
}
