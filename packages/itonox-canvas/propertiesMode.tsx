/** @jsxImportSource @solidjs/web */
import { createSignal } from "solid-js";
import { cn } from "@itonox/ui/cn";

export type CanvasPropertiesMode = "card" | "stamps";

const modeKey = "itonox:canvas-properties-mode";

function readStoredMode(): CanvasPropertiesMode {
  try {
    const raw = localStorage.getItem(modeKey);
    if (raw === "card" || raw === "stamps") return raw;
  } catch {}
  return "card";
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
  { id: "card", label: "Card", title: "Draggable Properties Card element on the canvas" },
  { id: "stamps", label: "Stamps", title: "Individual draggable property stamps on the canvas" },
];

export function CanvasPropertiesModeSwitch(props: {
  onSelect?: (mode: CanvasPropertiesMode) => void;
  class?: string;
}) {
  return (
    <div
      class={cn(
        "inline-flex flex-none items-center gap-0.5 rounded-sm bg-surface-2 p-0.5 shadow-[inset_0_0_0_1px_var(--border)]",
        props.class,
      )}
      role="radiogroup"
      aria-label="Canvas properties display mode"
    >
      {modes.map((item) => (
        <button
          type="button"
          role="radio"
          aria-checked={canvasPropertiesMode() === item.id ? "true" : "false"}
          data-active={canvasPropertiesMode() === item.id ? "" : undefined}
          class="h-5 cursor-pointer rounded-[6px] px-[7px] text-[11px] font-medium text-surface-muted transition-[background-color,color] duration-120 ease-out hover:text-surface-fg data-active:bg-surface data-active:text-surface-fg data-active:shadow-[0_1px_2px_oklch(0_0_0/10%)]"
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
