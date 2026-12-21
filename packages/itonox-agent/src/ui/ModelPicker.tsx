/** @jsxImportSource @solidjs/web */
import { createSignal, For, Show } from "solid-js";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@ui-sdk/solid/popover";
import { Asterisk, Check, ChevronDown, Search, Sparkles, Terminal } from "lucide";
import { Icon, type IconNode } from "@itonox/ui/Icon";
import {
  effortLevels,
  modelInfo,
  promptModels,
  providerMeta,
  type AgentProvider,
  type EffortLevel,
  type PromptEffort,
  type PromptModel,
} from "@itonox/ai/models";
import { effortKey, modelKey, writeSetting } from "./modelSettings";
import "./claude.css";
import { pickerHeader, pickerRow, pickerSearch, pickerSearchInput } from "./styles";
import { cn } from "@itonox/ui/cn";
import { kbdClass } from "@itonox/ui/Kbd";

const providerIcon: Record<AgentProvider, IconNode> = {
  claude: Asterisk,
  antigravity: Sparkles,
  codex: Terminal,
};

const collapsedCount = 4;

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
  const [expanded, setExpanded] = createSignal(false);

  const current = () => modelInfo(props.model);
  const supportedEfforts = () =>
    effortLevels.filter(({ value }) => current().efforts.includes(value));
  const activeEffort = () => {
    const selected = props.effort;
    return selected && current().efforts.includes(selected)
      ? selected
      : current().defaultEffort;
  };
  const effortLabel = () =>
    effortLevels.find(({ value }) => value === activeEffort())?.label ?? "";

  const shown = () => {
    const q = query().trim().toLowerCase();
    if (!q) return [...promptModels];
    return promptModels.filter((item) =>
      `${providerMeta[item.provider].label} ${item.label} ${item.value}`
        .toLowerCase()
        .includes(q),
    );
  };

  const visible = () => {
    const all = shown();
    if (query().trim() || expanded()) return all;
    const top = all.slice(0, collapsedCount);
    // Keep the selected model in view even when it sits below the fold.
    const picked = all.find((item) => item.value === props.model);
    return picked && !top.includes(picked) ? [...top, picked] : top;
  };
  const hidden = () => shown().length - visible().length;
  /** "Claude Opus 5.5": the other providers' labels already name their family. */
  const fullLabel = (item: (typeof promptModels)[number]) =>
    item.provider === "claude"
      ? `${providerMeta[item.provider].label} ${item.label}`
      : item.label;

  const pickModel = (value: PromptModel) => {
    const nextModel = modelInfo(value);
    props.onModel(value);
    writeSetting(modelKey, value);
    if (props.effort && !nextModel.efforts.includes(props.effort)) {
      props.onEffort("");
      writeSetting(effortKey, "");
    }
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
        if (next) {
          setQuery("");
          setExpanded(false);
        }
        setOpen(next);
      }}
    >
      <PopoverTrigger
        class="inline-flex h-[26px] cursor-default items-center gap-1.5 rounded-md px-2 text-[12px] text-surface-muted transition-[background-color] duration-120 enabled:hover:bg-field-hover disabled:opacity-50 aria-expanded:bg-field-hover data-popup-open:bg-field-hover"
        aria-label="Model and reasoning"
        title={`${providerMeta[current().provider].label} · ${current().label}`}
        disabled={props.disabled}
      >
        <Icon
          icon={providerIcon[current().provider]}
          size={13}
          class="flex-none text-accent"
        />
        <span class="font-[540] text-surface-fg">{current().label}</span>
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
        <div class="flex min-w-0 flex-[1.6] flex-col px-2.5 pt-2 pb-2.5">
          <label class={pickerSearch}>
            <Icon icon={Search} size={14} />
            <input
              class={pickerSearchInput}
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
          <div class="scroll-on-move max-h-[300px] flex-1 overflow-y-auto">
            <ul role="listbox" aria-label="Models">
              <For each={visible()}>
                {(item) => {
                  const shortcutIndex = () =>
                    promptModels.findIndex((m) => m.value === item.value);
                  return (
                    <li>
                      <button
                        type="button"
                        class={pickerRow}
                        role="option"
                        aria-selected={
                          item.value === props.model ? "true" : "false"
                        }
                        onClick={() => pickModel(item.value)}
                      >
                        <Icon
                          icon={providerIcon[item.provider]}
                          size={16}
                          class="flex-none text-accent"
                        />
                        <span class="min-w-0 truncate">{fullLabel(item)}</span>
                        <Show when={item.value === props.model}>
                          <Icon
                            icon={Check}
                            size={14}
                            class="flex-none text-surface-muted"
                          />
                        </Show>
                        <span class="flex-1" />
                        <Show when={shortcutIndex() < 9}>
                          <kbd
                            class={cn(
                              kbdClass,
                              "flex-none rounded-[6px] bg-popover-fg/9 px-1.5 py-0.5 text-[12px] text-surface-muted",
                            )}
                          >⌘{shortcutIndex() + 1}</kbd>
                        </Show>
                      </button>
                    </li>
                  );
                }}
              </For>
            </ul>
            <Show when={hidden() > 0}>
              <button
                type="button"
                class={`${pickerRow} text-surface-muted`}
                onClick={() => setExpanded(true)}
              >
                Show more
              </button>
            </Show>
            <Show when={!shown().length}>
              <div class="p-2 text-surface-muted">No models</div>
            </Show>
          </div>
        </div>
        <div class="flex min-w-0 flex-1 flex-col border-l border-popover-border px-2.5 pt-2 pb-2.5">
          <div class={`${pickerHeader} justify-between gap-2 text-[13px] font-medium`}>
            <span>Reasoning</span>
            <span class="text-[12px] font-normal">{current().label}</span>
          </div>
          <ul role="listbox" aria-label="Reasoning effort">
            <For each={supportedEfforts()}>
              {(item) => (
                <li>
                  <button
                    type="button"
                    class={pickerRow}
                    role="option"
                    aria-selected={
                      item.value === activeEffort() ? "true" : "false"
                    }
                    onClick={() => pickEffort(item.value)}
                  >
                    <span class="min-w-0 flex-1">{item.label}</span>
                    <Show when={item.value === current().defaultEffort}>
                      <span class="text-[12px] text-surface-muted">Default</span>
                    </Show>
                    <Show when={item.value === activeEffort()}>
                      <Icon
                        icon={Check}
                        size={13}
                        class="ml-auto flex-none text-popover-fg"
                      />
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
