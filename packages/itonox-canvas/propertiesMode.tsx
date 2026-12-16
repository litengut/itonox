/** @jsxImportSource @solidjs/web */
import { createSignal } from "solid-js";

export type CanvasPropertiesMode = "header" | "card" | "stamps";

const modeKey = "itonox:canvas-properties-mode";

function readStoredMode(): CanvasPropertiesMode {
  try {
    const raw = localStorage.getItem(modeKey);
    if (raw === "header" || raw === "card" || raw === "stamps") return raw;
  } catch {}
  return "header";
}

const [modeSignal, setModeSignal] = createSignal<CanvasPropertiesMode>(
  readStoredMode(),
);

export const canvasPropertiesMode = modeSignal;

export function setCanvasPropertiesMode(next: CanvasPropertiesMode) {
  setModeSignal(next);
  try {
    localStorage.setItem(modeKey, next);
  } catch {}
}

const modes: readonly { id: CanvasPropertiesMode; label: string; title: string }[] = [
  { id: "header", label: "Header", title: "World-space note header at the top of the canvas" },
  { id: "card", label: "Card", title: "Draggable Properties Card element on the canvas" },
  { id: "stamps", label: "Stamps", title: "Individual draggable property stamps on the canvas" },
];

export function CanvasPropertiesModeSwitch(props: {
  onSelect?: (mode: CanvasPropertiesMode) => void;
  class?: string;
}) {
  return (
    <div
      class={props.class ? `canvas-mode-switch ${props.class}` : "canvas-mode-switch"}
      role="radiogroup"
      aria-label="Canvas properties display mode"
    >
      {modes.map((item) => (
        <button
          type="button"
          role="radio"
          aria-checked={canvasPropertiesMode() === item.id ? "true" : "false"}
          data-active={canvasPropertiesMode() === item.id ? "" : undefined}
          class="canvas-mode-btn"
          title={item.title}
          onClick={(event) => {
            event.stopPropagation();
            setCanvasPropertiesMode(item.id);
            props.onSelect?.(item.id);
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
