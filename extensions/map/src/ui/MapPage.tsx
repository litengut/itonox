/** @jsxImportSource @solidjs/web */
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onSettled,
  Show,
} from "solid-js";
import { ExternalLink, List, LocateFixed, MapPin } from "lucide";
import { useApp } from "@itonox/core/context";
import { useServices } from "@itonox/core/extensions";
import { Button } from "@itonox/ui/Button";
import { Icon } from "@itonox/ui/Icon";
import { mapApi, onMapEvent } from "../client";
import { extractMapNotes } from "../extract";
import type { MapAvailability, MapStyleMode } from "../types";
import "./map.css";

export function MapPage(props: { active: boolean }) {
  const app = useApp();
  const services = useServices();

  let hostRef!: HTMLDivElement;

  const [availability, setAvailability] = createSignal<MapAvailability | null>(null);
  const [attached, setAttached] = createSignal(false);
  const [mapStyle, setMapStyle] = createSignal<MapStyleMode>("standard");
  const [listOpen, setListOpen] = createSignal(false);
  const [selectedId, setSelectedId] = createSignal<string | null>(null);

  const mapNotes = createMemo(() =>
    extractMapNotes(app.notes(), services.properties),
  );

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

  // Sync notes with location/preview properties into Apple Maps.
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

  // Re-measure frame when sidebar width, Claude panel, or notes list drawer changes.
  createEffect(
    () => ({
      attached: attached(),
      list: listOpen(),
      sidebarW: app.sidebarWidth(),
      collapsed: app.sidebarCollapsed(),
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

  return (
    <section class="map-page">
      <header class="map-toolbar">
        <div class="map-toolbar-left">
          <Icon icon={MapPin} size={15} />
          <span class="map-toolbar-title">Notes Map</span>
          <span class="map-toolbar-count">
            {mapNotes().length} {mapNotes().length === 1 ? "note" : "notes"}
          </span>
        </div>

        <div class="map-toolbar-actions">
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

      <Show when={availability()?.available && mapNotes().length === 0}>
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
                  <p>No notes have a location property yet.</p>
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
                    <div class="map-list-circle">
                      <Show
                        when={item().previewImage}
                        fallback={item().title.trim().charAt(0).toUpperCase() || "•"}
                      >
                        {(src) => <img src={src()} alt="" />}
                      </Show>
                    </div>
                    <div class="map-list-meta">
                      <span class="map-list-title">{item().title}</span>
                      <Show when={item().locationText}>
                        {(loc) => <span class="map-list-sub">{loc()}</span>}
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
