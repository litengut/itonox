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
  providerOrder,
  type AgentProvider,
  type EffortLevel,
  type PromptEffort,
  type PromptModel,
} from "@itonox/agent/models";
import { effortKey, modelKey, writeSetting } from "./modelSettings";
import "./claude.css";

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
        class="model-picker-trigger"
        aria-label="Model and reasoning"
        title={`${providerMeta[current().provider].label} · ${current().label}`}
        disabled={props.disabled}
      >
        <Icon
          icon={providerIcon[current().provider]}
          size={13}
          class="model-picker-spark"
        />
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
          <div class="model-picker-list scroll-on-move">
            <ul role="listbox" aria-label="Models">
              <For each={visible()}>
                {(item) => {
                  const shortcutIndex = () =>
                    promptModels.findIndex((m) => m.value === item.value);
                  return (
                    <li>
                      <button
                        type="button"
                        role="option"
                        aria-selected={
                          item.value === props.model ? "true" : "false"
                        }
                        onClick={() => pickModel(item.value)}
                      >
                        <Icon
                          icon={providerIcon[item.provider]}
                          size={16}
                          class="model-picker-spark"
                        />
                        <span class="model-picker-name">{fullLabel(item)}</span>
                        <Show when={item.value === props.model}>
                          <Icon
                            icon={Check}
                            size={14}
                            class="model-picker-check"
                          />
                        </Show>
                        <span class="model-picker-fill" />
                        <Show when={shortcutIndex() < 9}>
                          <kbd class="kbd">⌘{shortcutIndex() + 1}</kbd>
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
                class="model-picker-more"
                onClick={() => setExpanded(true)}
              >
                Show more
              </button>
            </Show>
            <Show when={!shown().length}>
              <div class="model-picker-empty">No models</div>
            </Show>
          </div>
        </div>
        <div class="model-picker-reasoning">
          <div class="model-picker-heading">
            <span>Reasoning</span>
            <span>{current().label}</span>
          </div>
          <ul role="listbox" aria-label="Reasoning effort">
            <For each={supportedEfforts()}>
              {(item) => (
                <li>
                  <button
                    type="button"
                    role="option"
                    aria-selected={
                      item.value === activeEffort() ? "true" : "false"
                    }
                    onClick={() => pickEffort(item.value)}
                  >
                    <span>{item.label}</span>
                    <Show when={item.value === current().defaultEffort}>
                      <span class="model-picker-default">Default</span>
                    </Show>
                    <Show when={item.value === activeEffort()}>
                      <Icon
                        icon={Check}
                        size={13}
                        class="model-picker-check"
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
