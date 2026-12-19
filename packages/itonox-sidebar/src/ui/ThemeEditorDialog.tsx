/** @jsxImportSource @solidjs/web */
import {
  ChevronLeft,
  ChevronRight,
  Dices,
  Minus,
  MoonStar,
  Plus,
  Sparkles,
  Sun,
} from "lucide";
import { createSignal, For, Show } from "solid-js";
import { useApp } from "@itonox/core/context";
import {
  customThemeFromLook,
  defaultGrain,
  spaceThemeNames,
  spaceThemes,
  defaultLibraryTint,
  libraryThemeId,
  withLookAppearance,
  withLookCustom,
  withLookTheme,
  withLookWallpaper,
  type SpaceCustomTheme,
  type SpaceTheme,
} from "../themes";
import { spaceTint, themeTint } from "../tint";
import {
  generateWallpaper,
  resolveWallpaperId,
  wallpaperNames,
  wallpaperPattern,
  wallpapers,
  wallpaperThumb,
  type Wallpaper,
  type WallpaperId,
} from "../wallpapers";
import { Dialog, DialogContent, DialogTitle } from "@itonox/ui/Dialog";
import { Icon } from "@itonox/ui/Icon";

const maxChroma = 0.16;
const padWidth = 288;
const padHeight = 256;
const padCenterX = padWidth / 2;
const padCenterY = padHeight / 2;
const padRadius = 104;

const grainSteps = 16;
const thumbWidth = 32;
const thumbHeight = 24;
const visiblePresets = 8;

type Stop = { h: number; c: number };

function stopToXY(stop: Stop) {
  const rad = ((stop.h - 90) * Math.PI) / 180;
  const r = Math.min(1, Math.max(0, stop.c / maxChroma)) * padRadius;
  return {
    x: Math.max(24, Math.min(padWidth - 24, padCenterX + Math.cos(rad) * r)),
    y: Math.max(46, Math.min(padHeight - 46, padCenterY + Math.sin(rad) * r)),
  };
}

function xyToStop(x: number, y: number): Stop {
  const dx = x - padCenterX;
  const dy = y - padCenterY;
  const dist = Math.hypot(dx, dy);
  const r = Math.min(padRadius, dist);
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
  const h = ((deg % 360) + 360) % 360;
  const c = (r / padRadius) * maxChroma;
  return {
    h: Math.round(h * 10) / 10,
    c: Math.round(c * 10000) / 10000,
  };
}

function stopsFromTint(tint: SpaceCustomTheme): Stop[] {
  const stops: Stop[] = [{ h: tint.h, c: tint.c }];
  if (tint.h2 !== undefined) {
    stops.push({ h: tint.h2, c: tint.c2 ?? tint.c });
  }
  if (tint.h3 !== undefined) {
    stops.push({ h: tint.h3, c: tint.c3 ?? tint.c });
  }
  return stops;
}

function tintWithStops(base: SpaceCustomTheme, stops: Stop[]): SpaceCustomTheme {
  const first = stops[0] ?? { h: base.h, c: base.c };
  const next: SpaceCustomTheme = {
    h: first.h,
    c: first.c,
  };
  if (stops[1]) {
    next.h2 = stops[1].h;
    next.c2 = stops[1].c;
  }
  if (stops[2]) {
    next.h3 = stops[2].h;
    next.c3 = stops[2].c;
  }
  if (base.angle !== undefined) next.angle = base.angle;
  if (base.l !== undefined) next.l = base.l;
  if (base.grain !== undefined) next.grain = base.grain;
  if (base.wallpaper !== undefined) next.wallpaper = base.wallpaper;
  return next;
}

/** Build a smooth sine-wave SVG path across the slider width. */
function buildWavePath(width: number, height: number, cycles = 5.5, amp = 8.5) {
  const mid = height / 2;
  const steps = 96;
  const parts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = t * width;
    const y = mid - Math.sin(t * cycles * Math.PI * 2) * amp;
    parts.push(`${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return parts.join(" ");
}

const waveWidth = 186;
const waveHeight = 36;
const wavePath = buildWavePath(waveWidth, waveHeight);

const dialDots = Array.from({ length: grainSteps }, (_, i) => {
  // Start at 7:30 (135deg) and sweep clockwise around the dial.
  const angleDeg = 135 + (i / grainSteps) * 360;
  const rad = (angleDeg * Math.PI) / 180;
  return {
    i,
    angleDeg,
    x: 34 + Math.cos(rad) * 27,
    y: 34 + Math.sin(rad) * 27,
  };
});

/** Zen-style 3-node harmony icon. */
function HarmonyIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 18 18"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <circle cx="4" cy="5" r="1.8" />
      <circle cx="14" cy="5" r="1.8" />
      <circle cx="9" cy="13.5" r="1.8" />
      <path d="M5.8 5h6.4M5 6.6l3 5.2M13 6.6l-3 5.2" stroke-dasharray="1.5 2" />
    </svg>
  );
}

/**
 * Zen-style floating Theme Editor. Matches Zen Browser's frosted glass
 * gradient picker: dot-grid multi-stop pad, appearance toggle, preset
 * carousel, wavy brightness slider, and 16-step rotary grain dial.
 */
export function ThemeEditorDialog() {
  const app = useApp();
  const [draggingStop, setDraggingStop] = createSignal<number | null>(null);
  const [draggingWave, setDraggingWave] = createSignal(false);
  const [draggingDial, setDraggingDial] = createSignal(false);
  const [presetOffset, setPresetOffset] = createSignal(0);

  // The editor edits either a space or the Library drawer's own theme.
  const editingLibrary = () => app.editingThemeSpaceId() === libraryThemeId;
  const space = () => {
    const id = app.editingThemeSpaceId();
    return id ? app.spaces().find((item) => item.id === id) : undefined;
  };
  const targetName = () => (editingLibrary() ? "Library" : space()?.name);

  const currentTint = (): SpaceCustomTheme => {
    if (editingLibrary()) return app.libraryTint();
    const s = space();
    return s ? spaceTint(s) : defaultLibraryTint();
  };

  const isPresetSelected = (name: SpaceTheme) => {
    if (editingLibrary()) {
      const a = app.libraryTint();
      const b = themeTint(name);
      return (
        a.h === b.h && a.c === b.c && a.h2 === b.h2 && a.h3 === b.h3 &&
        a.c2 === undefined && a.c3 === undefined &&
        a.l === undefined && a.angle === undefined && a.grain === undefined
      );
    }
    const s = space();
    return !!s && !customThemeFromLook(s.look) && s.look.theme === name;
  };

  function pickPreset(name: SpaceTheme) {
    if (editingLibrary()) {
      const { wallpaper } = app.libraryTint();
      app.setLibraryTint({ ...themeTint(name), ...(wallpaper ? { wallpaper } : {}) });
    }
    else {
      const s = space();
      if (s) app.editSpace(s.id, { look: withLookTheme(s.look, name) });
    }
  }

  const wallpaper = () => resolveWallpaperId(currentTint().wallpaper);

  function pickWallpaper(name: WallpaperId) {
    if (editingLibrary()) {
      app.setLibraryTint({ ...app.libraryTint(), wallpaper: name });
      return;
    }
    const s = space();
    if (s) app.editSpace(s.id, { look: withLookWallpaper(s.look, name) });
  }

  const stops = () => stopsFromTint(currentTint());
  const grain = () => currentTint().grain ?? defaultGrain;
  const lightness = () => currentTint().l ?? 0;
  const isDark = () => app.appearance() === "dark";
  const spaceMode = () => space()?.look.appearance ?? "auto";

  const maxOffset = Math.max(0, spaceThemeNames.length - visiblePresets);
  const shownPresets = () =>
    spaceThemeNames.slice(presetOffset(), presetOffset() + visiblePresets);

  function commit(next: SpaceCustomTheme) {
    if (editingLibrary()) {
      app.setLibraryTint(next);
      return;
    }
    const s = space();
    if (!s) return;
    app.editSpace(s.id, { look: withLookCustom(s.look, next) });
  }

  function updateStop(index: number, stop: Stop) {
    const list = [...stops()];
    if (index < 0 || index >= list.length) return;
    list[index] = stop;
    commit(tintWithStops(currentTint(), list));
  }

  function addStop() {
    const list = stops();
    if (list.length >= 3) return;
    const base = list[0]!;
    const offset = list.length === 1 ? 140 : -110;
    const nextStop: Stop = {
      h: (((base.h + offset) % 360) + 360) % 360,
      c: Math.max(0.06, Math.min(maxChroma, base.c)),
    };
    commit(tintWithStops(currentTint(), [...list, nextStop]));
  }

  function removeStop() {
    const list = stops();
    if (list.length <= 1) return;
    commit(tintWithStops(currentTint(), list.slice(0, -1)));
  }

  function harmonizeOrReset() {
    const list = stops();
    if (list.length === 1) {
      if (editingLibrary()) {
        const { wallpaper } = app.libraryTint();
        app.setLibraryTint({ ...defaultLibraryTint(), ...(wallpaper ? { wallpaper } : {}) });
        return;
      }
      const s = space();
      if (s) app.editSpace(s.id, { look: withLookCustom(s.look, undefined) });
      return;
    }
    const base = list[0]!;
    const harmonized: Stop[] =
      list.length === 2
        ? [base, { h: (base.h + 180) % 360, c: base.c }]
        : [
            base,
            { h: (base.h + 120) % 360, c: base.c },
            { h: (base.h + 240) % 360, c: base.c },
          ];
    commit(tintWithStops(currentTint(), harmonized));
  }

  function handlePadPointerDown(event: PointerEvent) {
    if ((event.target as HTMLElement).closest("button")) return;
    const el = event.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const list = stops();
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < list.length; i++) {
      const pos = stopToXY(list[i]!);
      const d = Math.hypot(x - pos.x, y - pos.y);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    el.setPointerCapture(event.pointerId);
    setDraggingStop(best);
    updateStop(best, xyToStop(x, y));
  }

  function handlePadPointerMove(event: PointerEvent) {
    const index = draggingStop();
    if (index === null) return;
    const el = event.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    updateStop(index, xyToStop(event.clientX - rect.left, event.clientY - rect.top));
  }

  function handlePadPointerUp(event: PointerEvent) {
    if (draggingStop() === null) return;
    const el = event.currentTarget as HTMLElement;
    if (el.hasPointerCapture(event.pointerId)) {
      el.releasePointerCapture(event.pointerId);
    }
    setDraggingStop(null);
  }

  // Wavy lightness/brightness slider (-0.12 .. +0.12)
  const waveNorm = () => Math.max(0, Math.min(1, (lightness() + 0.12) / 0.24));

  function updateWaveFromEvent(event: PointerEvent) {
    const el = event.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    const norm = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const l = Math.round((-0.12 + norm * 0.24) * 1000) / 1000;
    commit({ ...currentTint(), l });
  }

  // Circular rotary grain dial (0..16 steps)
  const dialStep = () => Math.round(grain() * grainSteps);
  const dialAngle = () => 135 + (dialStep() / grainSteps) * 360;

  function updateDialFromEvent(event: PointerEvent) {
    const el = event.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    const dx = event.clientX - (rect.left + rect.width / 2);
    const dy = event.clientY - (rect.top + rect.height / 2);
    const rawDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
    const rel = (((rawDeg - 135) % 360) + 360) % 360;
    const step = Math.min(grainSteps, Math.round((rel / 360) * grainSteps));
    const nextGrain = step === grainSteps ? 1 : step / grainSteps;
    commit({ ...currentTint(), grain: Math.round(nextGrain * 1000) / 1000 });
  }

  function setSpaceAppearance(mode: "auto" | "light" | "dark") {
    const s = space();
    if (!s) return;
    app.editSpace(s.id, { look: withLookAppearance(s.look, mode) });
  }

  return (
    <Dialog
      open={!!targetName()}
      onOpenChange={(open) => {
        if (!open) app.closeThemeEditor();
      }}
    >
      <Show when={targetName()}>
        {(name) => (
          <DialogContent
            backdropClass="bg-transparent backdrop-blur-none"
            class="fixed top-auto bottom-4 left-[min(calc(var(--sidebar-w,248px)+16px),calc(100vw-328px))] m-0 w-[312px] translate-x-0 translate-y-0 gap-3 rounded-[20px] border border-white/15 bg-[color-mix(in_oklch,var(--win-2)_78%,oklch(0.18_0_0/42%))] p-3 text-[var(--fg)] shadow-[0_24px_60px_-14px_rgb(0_0_0/0.55),0_0_0_0.5px_rgb(0_0_0/0.25)] backdrop-blur-2xl"
          >
            <DialogTitle class="sr-only">
              Edit theme for {name()}
            </DialogTitle>

            {/* Dot-grid color pad */}
            <div
              class="relative mx-auto overflow-hidden rounded-[14px] select-none touch-none"
              style={{
                width: `${padWidth}px`,
                height: `${padHeight}px`,
                "background-color": isDark()
                  ? "oklch(1 0 0 / 5%)"
                  : "oklch(0 0 0 / 5%)",
                "background-image": isDark()
                  ? "radial-gradient(circle, oklch(1 0 0 / 16%) 1px, transparent 1px)"
                  : "radial-gradient(circle, oklch(0 0 0 / 14%) 1px, transparent 1px)",
                "background-size": "11px 11px",
                cursor: draggingStop() !== null ? "grabbing" : "default",
              }}
              onPointerDown={handlePadPointerDown}
              onPointerMove={handlePadPointerMove}
              onPointerUp={handlePadPointerUp}
              onPointerCancel={handlePadPointerUp}
            >
              {/* Top appearance switcher (per-space Auto / Light / Dark) */}
              <Show when={!editingLibrary()}>
              <div class="absolute inset-x-0 top-2.5 z-10 flex items-center justify-center gap-3">
                <button
                  type="button"
                  class={`flex h-7 w-7 items-center justify-center rounded-md transition ${
                    spaceMode() === "auto"
                      ? "bg-white/18 text-[var(--fg)] shadow-xs"
                      : "text-[var(--fg-muted)] hover:bg-white/10 hover:text-[var(--fg)]"
                  }`}
                  title="Auto (system appearance for this space)"
                  aria-label="Auto appearance"
                  aria-pressed={spaceMode() === "auto" ? "true" : "false"}
                  onClick={() => setSpaceAppearance("auto")}
                >
                  <Icon icon={Sparkles} size={15} />
                </button>
                <button
                  type="button"
                  class={`flex h-7 w-7 items-center justify-center rounded-md transition ${
                    spaceMode() === "light"
                      ? "bg-white/18 text-[var(--fg)] shadow-xs"
                      : "text-[var(--fg-muted)] hover:bg-white/10 hover:text-[var(--fg)]"
                  }`}
                  title="Light mode for this space"
                  aria-label="Light mode"
                  aria-pressed={spaceMode() === "light" ? "true" : "false"}
                  onClick={() => setSpaceAppearance("light")}
                >
                  <Icon icon={Sun} size={15} />
                </button>
                <button
                  type="button"
                  class={`flex h-7 w-7 items-center justify-center rounded-md transition ${
                    spaceMode() === "dark"
                      ? "bg-white/18 text-[var(--fg)] shadow-xs"
                      : "text-[var(--fg-muted)] hover:bg-white/10 hover:text-[var(--fg)]"
                  }`}
                  title="Dark mode for this space"
                  aria-label="Dark mode"
                  aria-pressed={spaceMode() === "dark" ? "true" : "false"}
                  onClick={() => setSpaceAppearance("dark")}
                >
                  <Icon icon={MoonStar} size={15} />
                </button>
              </div>
              </Show>

              {/* Draggable color stops */}
              <For each={[0, 1, 2]}>
                {(index) => {
                  const stop = () => stops()[index];
                  return (
                    <Show when={stop()}>
                      {(dot) => {
                        const pos = () => stopToXY(dot());
                        const primary = index === 0;
                        const active = () => draggingStop() === index;
                        return (
                          <div
                            class="pointer-events-none absolute rounded-full shadow-[0_4px_14px_rgb(0_0_0/0.35)] transition-transform duration-75"
                            style={{
                              left: `${pos().x}px`,
                              top: `${pos().y}px`,
                              width: primary ? "42px" : "24px",
                              height: primary ? "42px" : "24px",
                              border: primary
                                ? "4px solid rgba(255,255,255,0.95)"
                                : "2.5px solid rgba(255,255,255,0.92)",
                              background: `oklch(${isDark() ? 0.54 : 0.76} ${Math.max(0.02, dot().c * 1.35)} ${dot().h})`,
                              transform: `translate(-50%, -50%) scale(${active() ? 1.1 : 1})`,
                            }}
                          />
                        );
                      }}
                    </Show>
                  );
                }}
              </For>

              {/* Bottom dot controls (+ / - / harmony) */}
              <div class="absolute inset-x-0 bottom-2.5 z-10 flex items-center justify-center gap-4">
                <button
                  type="button"
                  class="flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] transition hover:bg-white/10 hover:text-[var(--fg)] disabled:opacity-30"
                  disabled={stops().length >= 3}
                  title={stops().length === 1 ? "Add line color" : "Add index line color"}
                  aria-label="Add line color"
                  onClick={addStop}
                >
                  <Icon icon={Plus} size={16} />
                </button>
                <button
                  type="button"
                  class="flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] transition hover:bg-white/10 hover:text-[var(--fg)] disabled:opacity-30"
                  disabled={stops().length <= 1}
                  title="Remove line color"
                  aria-label="Remove line color"
                  onClick={removeStop}
                >
                  <Icon icon={Minus} size={16} />
                </button>
                <button
                  type="button"
                  class="flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] transition hover:bg-white/10 hover:text-[var(--fg)]"
                  title={stops().length === 1 ? "Reset to preset" : "Harmonize colors"}
                  aria-label={
                    stops().length === 1 ? "Reset to preset" : "Harmonize colors"
                  }
                  onClick={harmonizeOrReset}
                >
                  <HarmonyIcon />
                </button>
              </div>
            </div>

            {/* Preset color carousel */}
            <div class="flex items-center justify-between gap-1 px-0.5">
              <button
                type="button"
                class="flex h-6 w-6 flex-none items-center justify-center rounded-full text-[var(--fg-muted)] transition hover:bg-white/10 hover:text-[var(--fg)] disabled:opacity-30"
                disabled={presetOffset() <= 0}
                aria-label="Previous presets"
                onClick={() => setPresetOffset((n) => Math.max(0, n - 2))}
              >
                <Icon icon={ChevronLeft} size={15} />
              </button>

              <div class="flex flex-1 items-center justify-between gap-1">
                <For each={shownPresets()}>
                  {(name) => {
                    const preset = spaceThemes[name];
                    const selected = () => isPresetSelected(name);
                    return (
                      <button
                        type="button"
                        class="relative flex h-6 w-6 flex-none items-center justify-center rounded-full transition-transform hover:scale-110"
                        style={{
                          background: `oklch(${name === "ash" ? 0.88 : 0.72} ${name === "ash" ? 0.01 : Math.min(0.18, preset.c * 2.4)} ${preset.h})`,
                          "box-shadow": selected()
                            ? "0 0 0 2px rgba(255,255,255,0.95)"
                            : "inset 0 0 0 1px rgb(0 0 0 / 0.12)",
                        }}
                        title={preset.label}
                        aria-label={preset.label}
                        aria-pressed={selected() ? "true" : "false"}
                        onClick={() => pickPreset(name)}
                      />
                    );
                  }}
                </For>
              </div>

              <button
                type="button"
                class="flex h-6 w-6 flex-none items-center justify-center rounded-full text-[var(--fg-muted)] transition hover:bg-white/10 hover:text-[var(--fg)] disabled:opacity-30"
                disabled={presetOffset() >= maxOffset}
                aria-label="Next presets"
                onClick={() => setPresetOffset((n) => Math.min(maxOffset, n + 2))}
              >
                <Icon icon={ChevronRight} size={15} />
              </button>
            </div>

            {/* Wallpaper (line pattern) picker */}
            <div
              class="flex items-center justify-between px-0.5"
              role="radiogroup"
              aria-label="Wallpaper"
            >
              <For each={wallpaperNames}>
                {(name: Wallpaper) => {
                  const selected = () => wallpaperPattern(wallpaper()) === name;
                  // The selected pattern previews its current variation.
                  const shown = () => (selected() ? wallpaper() : name);
                  return (
                    <button
                      type="button"
                      role="radio"
                      class="relative flex-none overflow-hidden rounded-[7px] transition-transform hover:scale-105"
                      style={{
                        width: `${thumbWidth}px`,
                        height: `${thumbHeight}px`,
                        background: "color-mix(in oklch, var(--fg) 7%, transparent)",
                        "box-shadow": selected()
                          ? "0 0 0 2px rgba(255,255,255,0.95)"
                          : "inset 0 0 0 1px color-mix(in oklch, var(--fg) 12%, transparent)",
                      }}
                      title={wallpapers[name].label}
                      aria-label={wallpapers[name].label}
                      aria-checked={selected() ? "true" : "false"}
                      onClick={() => {
                        // Clicking the selected pattern again rolls a new variation.
                        pickWallpaper(selected() ? generateWallpaper(name) : name);
                      }}
                    >
                      <span
                        class="pointer-events-none absolute inset-0"
                        style={{
                          background: "var(--fg)",
                          opacity: selected() ? 0.75 : 0.5,
                          "-webkit-mask-image": wallpaperThumb(shown(), thumbWidth, thumbHeight),
                          "mask-image": wallpaperThumb(shown(), thumbWidth, thumbHeight),
                          "-webkit-mask-size": "cover",
                          "mask-size": "cover",
                        }}
                      />
                    </button>
                  );
                }}
              </For>
              <button
                type="button"
                class="flex h-6 w-6 flex-none items-center justify-center rounded-full text-[var(--fg-muted)] transition hover:bg-white/10 hover:text-[var(--fg)] disabled:opacity-30"
                disabled={wallpaperPattern(wallpaper()) === "plain"}
                title="Generate a new variation"
                aria-label="Generate a new wallpaper variation"
                onClick={() => pickWallpaper(generateWallpaper(wallpaperPattern(wallpaper())))}
              >
                <Icon icon={Dices} size={15} />
              </button>
            </div>

            {/* Bottom row: wavy brightness slider + rotary grain dial */}
            <div class="flex items-center justify-between gap-3 px-1 pt-0.5">
              {/* Wavy sine-wave slider */}
              <div
                class="relative flex h-11 flex-1 cursor-pointer items-center select-none touch-none"
                role="slider"
                tabindex={0}
                aria-label="Brightness"
                aria-valuemin={-12}
                aria-valuemax={12}
                aria-valuenow={Math.round(lightness() * 100)}
                onPointerDown={(event) => {
                  (event.currentTarget as HTMLElement).setPointerCapture(
                    event.pointerId,
                  );
                  setDraggingWave(true);
                  updateWaveFromEvent(event);
                }}
                onPointerMove={(event) => {
                  if (draggingWave()) updateWaveFromEvent(event);
                }}
                onPointerUp={(event) => {
                  if (!draggingWave()) return;
                  const el = event.currentTarget as HTMLElement;
                  if (el.hasPointerCapture(event.pointerId)) {
                    el.releasePointerCapture(event.pointerId);
                  }
                  setDraggingWave(false);
                }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
                    event.preventDefault();
                    commit({
                      ...currentTint(),
                      l: Math.max(-0.12, Math.round((lightness() - 0.02) * 1000) / 1000),
                    });
                  } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
                    event.preventDefault();
                    commit({
                      ...currentTint(),
                      l: Math.min(0.12, Math.round((lightness() + 0.02) * 1000) / 1000),
                    });
                  }
                }}
              >
                <svg
                  class="h-9 w-full overflow-visible"
                  viewBox={`0 0 ${waveWidth} ${waveHeight}`}
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <defs>
                    <clipPath id="zen-wave-fill">
                      <rect
                        x="0"
                        y="0"
                        width={waveNorm() * waveWidth}
                        height={waveHeight}
                      />
                    </clipPath>
                  </defs>
                  <path
                    d={wavePath}
                    fill="none"
                    stroke="currentColor"
                    stroke-width="3.2"
                    stroke-linecap="round"
                    opacity="0.22"
                  />
                  <path
                    d={wavePath}
                    fill="none"
                    stroke="currentColor"
                    stroke-width="3.2"
                    stroke-linecap="round"
                    opacity="0.58"
                    clip-path="url(#zen-wave-fill)"
                  />
                </svg>
                <div
                  class="pointer-events-none absolute top-1/2 h-9 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_2px_8px_rgb(0_0_0/0.4)]"
                  style={{ left: `${waveNorm() * 100}%` }}
                />
              </div>

              {/* 16-dot circular rotary grain dial */}
              <div
                class="relative h-[68px] w-[68px] flex-none cursor-grab select-none touch-none active:cursor-grabbing"
                role="slider"
                tabindex={0}
                aria-label="Grain"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(grain() * 100)}
                title={`Grain ${Math.round(grain() * 100)}%`}
                onPointerDown={(event) => {
                  (event.currentTarget as HTMLElement).setPointerCapture(
                    event.pointerId,
                  );
                  setDraggingDial(true);
                  updateDialFromEvent(event);
                }}
                onPointerMove={(event) => {
                  if (draggingDial()) updateDialFromEvent(event);
                }}
                onPointerUp={(event) => {
                  if (!draggingDial()) return;
                  const el = event.currentTarget as HTMLElement;
                  if (el.hasPointerCapture(event.pointerId)) {
                    el.releasePointerCapture(event.pointerId);
                  }
                  setDraggingDial(false);
                }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
                    event.preventDefault();
                    commit({
                      ...currentTint(),
                      grain: Math.max(0, Math.round((grain() - 1 / grainSteps) * 1000) / 1000),
                    });
                  } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
                    event.preventDefault();
                    commit({
                      ...currentTint(),
                      grain: Math.min(1, Math.round((grain() + 1 / grainSteps) * 1000) / 1000),
                    });
                  }
                }}
              >
                <svg
                  viewBox="0 0 68 68"
                  class="h-full w-full overflow-visible"
                  aria-hidden="true"
                >
                  <For each={dialDots}>
                    {(dot) => (
                      <circle
                        cx={dot.x}
                        cy={dot.y}
                        r={dot.i <= dialStep() && dialStep() > 0 ? 1.85 : 1.5}
                        fill="currentColor"
                        opacity={dot.i <= dialStep() && dialStep() > 0 ? 0.65 : 0.25}
                      />
                    )}
                  </For>
                  {/* Center knob disc */}
                  <circle
                    cx="34"
                    cy="34"
                    r="18"
                    fill="currentColor"
                    fill-opacity="0.09"
                    stroke="currentColor"
                    stroke-opacity="0.16"
                    stroke-width="1"
                  />
                  {/* Rotating white pill indicator */}
                  <g transform={`rotate(${dialAngle()} 34 34)`}>
                    <rect
                      x="51"
                      y="32"
                      width="9"
                      height="4"
                      rx="2"
                      fill="white"
                      style={{ filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.4))" }}
                    />
                  </g>
                </svg>
              </div>
            </div>
          </DialogContent>
        )}
      </Show>
    </Dialog>
  );
}
