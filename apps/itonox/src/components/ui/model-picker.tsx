import { useEffect, useRef, useState } from "react";
import { Asterisk, Check, ChevronDown, Search } from "lucide-react";

import {
  effortKey,
  effortLevels,
  modelKey,
  promptModels,
  writeSetting as write,
  type EffortLevel,
  type PromptEffort,
  type PromptModel,
} from "./models";

export function ModelPicker({
  model,
  effort,
  disabled,
  onModel,
  onEffort,
}: {
  model: PromptModel;
  effort: PromptEffort;
  disabled?: boolean;
  onModel: (model: PromptModel) => void;
  onEffort: (effort: PromptEffort) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const current =
    promptModels.find(({ value }) => value === model) ?? promptModels[0];
  const activeEffort = effort || current.defaultEffort;
  const effortLabel =
    effortLevels.find(({ value }) => value === activeEffort)?.label ?? "";
  const shown = promptModels.filter(({ label }) =>
    `claude ${label}`.toLowerCase().includes(query.trim().toLowerCase()),
  );

  const pickModel = (value: PromptModel) => {
    onModel(value);
    write(modelKey, value);
  };
  const pickEffort = (value: EffortLevel) => {
    const next = value === current.defaultEffort ? "" : value;
    onEffort(next);
    write(effortKey, next);
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    search.current?.focus({ preventScroll: true });
    const close = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const keys = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        return;
      }
      if ((event.metaKey || event.ctrlKey) && /^[1-9]$/.test(event.key)) {
        const target = promptModels[Number(event.key) - 1];
        if (!target) return;
        event.preventDefault();
        event.stopPropagation();
        pickModel(target.value);
      }
    };
    document.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", keys, true);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      window.removeEventListener("keydown", keys, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <div className="model-picker" ref={root}>
      <button
        type="button"
        className="model-picker-trigger"
        aria-label="Model and reasoning"
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => {
          setQuery("");
          setOpen(!open);
        }}
      >
        <span className="model-picker-model">{current.label}</span>
        <span className="model-picker-effort">{effortLabel}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      {open && (
        <div className="model-picker-panel" role="dialog" aria-label="Model">
          <div className="model-picker-models">
            <label className="model-picker-search">
              <Search size={15} aria-hidden="true" />
              <input
                ref={search}
                value={query}
                placeholder="Search models…"
                aria-label="Search models"
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && shown[0]) {
                    event.preventDefault();
                    pickModel(shown[0].value);
                  }
                }}
              />
            </label>
            <ul role="listbox" aria-label="Models">
              {shown.map(({ value, label }) => {
                const index = promptModels.findIndex((m) => m.value === value);
                return (
                  <li key={value}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={value === model}
                      onClick={() => pickModel(value)}
                    >
                      <Asterisk
                        className="model-picker-spark"
                        size={16}
                        aria-hidden="true"
                      />
                      <span>Claude {label}</span>
                      {value === model && (
                        <Check size={14} aria-hidden="true" />
                      )}
                      <kbd>⌘{index + 1}</kbd>
                    </button>
                  </li>
                );
              })}
              {!shown.length && (
                <li className="model-picker-empty">No models</li>
              )}
            </ul>
          </div>
          <div className="model-picker-reasoning">
            <div className="model-picker-heading">
              <span>Reasoning</span>
              <span>{current.label}</span>
            </div>
            <ul role="listbox" aria-label="Reasoning effort">
              {effortLevels.map(({ value, label }) => (
                <li key={value}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={value === activeEffort}
                    onClick={() => pickEffort(value)}
                  >
                    <span>{label}</span>
                    {value === current.defaultEffort && (
                      <span className="model-picker-default">Default</span>
                    )}
                    {value === activeEffort && (
                      <Check size={14} aria-hidden="true" />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
