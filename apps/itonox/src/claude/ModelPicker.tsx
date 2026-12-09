/** @jsxImportSource @solidjs/web */
import { createSignal, For, Show } from "solid-js";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@ui-sdk/solid/popover";
import { Asterisk, Check, ChevronDown, Search } from "lucide";
import { Icon } from "../ui/Icon";
import {
  effortKey,
  effortLevels,
  modelKey,
  promptModels,
  writeSetting,
  type EffortLevel,
  type PromptEffort,
  type PromptModel,
} from "../ui/models";
import "./claude.css";

/** Model and reasoning-effort picker shown in the composer. */
export function ModelPicker(props: {
  model: PromptModel;
  effort: PromptEffort;
  disabled?: boolean;
  onModel: (model: PromptModel) => void;
  onEffort: (effort: PromptEffort) => void;
}) {
  const [open, setOpen] = createSignal(false);
  const [query, setQuery] = createSignal("");

  const current = () =>
    promptModels.find(({ value }) => value === props.model) ?? promptModels[0];
  const activeEffort = () => props.effort || current().defaultEffort;
  const effortLabel = () =>
    effortLevels.find(({ value }) => value === activeEffort())?.label ?? "";
  const shown = () =>
    promptModels.filter(({ label }) =>
      `claude ${label}`.toLowerCase().includes(query().trim().toLowerCase()),
    );

  const pickModel = (value: PromptModel) => {
    props.onModel(value);
    writeSetting(modelKey, value);
  };
  const pickEffort = (value: EffortLevel) => {
    const next = value === current().defaultEffort ? "" : value;
    props.onEffort(next);
    writeSetting(effortKey, next);
    setOpen(false);
  };

  return (
    <Popover
      open={open()}
      onOpenChange={(next) => {
        if (next) setQuery("");
        setOpen(next);
      }}
    >
      <PopoverTrigger
        class="model-picker-trigger"
        aria-label="Model and reasoning"
        title="Model and reasoning"
        disabled={props.disabled}
      >
        <span class="model-picker-model">{current().label}</span>
        <span class="model-picker-effort">{effortLabel()}</span>
        <Icon icon={ChevronDown} size={12} />
      </PopoverTrigger>
      <PopoverContent
        class="model-picker-panel"
        side="top"
        align="start"
        sideOffset={8}
        aria-label="Model"
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && /^[1-9]$/.test(event.key)) {
            const target = promptModels[Number(event.key) - 1];
            if (!target) return;
            event.preventDefault();
            event.stopPropagation();
            pickModel(target.value);
          }
        }}
      >
        <div class="model-picker-models">
          <label class="model-picker-search">
            <Icon icon={Search} size={14} />
            <input
              ref={(el) => queueMicrotask(() => el.focus({ preventScroll: true }))}
              value={query()}
              placeholder="Search models…"
              aria-label="Search models"
              onInput={(event) => setQuery(event.currentTarget.value)}
              onKeyDown={(event) => {
                const first = shown()[0];
                if (event.key === "Enter" && first) {
                  event.preventDefault();
                  pickModel(first.value);
                }
              }}
            />
          </label>
          <ul role="listbox" aria-label="Models">
            <For each={shown()}>
              {(item) => (
                <li>
                  <button
                    type="button"
                    role="option"
                    aria-selected={item.value === props.model ? "true" : "false"}
                    onClick={() => pickModel(item.value)}
                  >
                    <Icon icon={Asterisk} size={15} class="model-picker-spark" />
                    <span>Claude {item.label}</span>
                    <Show when={item.value === props.model}>
                      <Icon icon={Check} size={13} class="model-picker-check" />
                    </Show>
                    <kbd class="kbd">
                      ⌘{promptModels.findIndex((m) => m.value === item.value) + 1}
                    </kbd>
                  </button>
                </li>
              )}
            </For>
            <Show when={!shown().length}>
              <li class="model-picker-empty">No models</li>
            </Show>
          </ul>
        </div>
        <div class="model-picker-reasoning">
          <div class="model-picker-heading">
            <span>Reasoning</span>
            <span>{current().label}</span>
          </div>
          <ul role="listbox" aria-label="Reasoning effort">
            <For each={effortLevels}>
              {(item) => (
                <li>
                  <button
                    type="button"
                    role="option"
                    aria-selected={item.value === activeEffort() ? "true" : "false"}
                    onClick={() => pickEffort(item.value)}
                  >
                    <span>{item.label}</span>
                    <Show when={item.value === current().defaultEffort}>
                      <span class="model-picker-default">Default</span>
                    </Show>
                    <Show when={item.value === activeEffort()}>
                      <Icon icon={Check} size={13} class="model-picker-check" />
                    </Show>
                  </button>
                </li>
              )}
            </For>
          </ul>
        </div>
      </PopoverContent>
    </Popover>
  );
}
