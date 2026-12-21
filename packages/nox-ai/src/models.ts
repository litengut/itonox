export type AgentProvider = "claude" | "antigravity" | "codex";

export const providerMeta: Record<AgentProvider, { label: string }> = {
  claude: { label: "Claude" },
  antigravity: { label: "Antigravity" },
  codex: { label: "Codex" },
};

export const effortLevels = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "xhigh", label: "Extra High" },
  { value: "max", label: "Max" },
] as const;
export type EffortLevel = typeof effortLevels[number]["value"];
/** "" means the model's own default. */
export type PromptEffort = "" | EffortLevel;

const allEfforts: readonly EffortLevel[] = [
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];
const agyXHighEfforts: readonly EffortLevel[] = [
  "low",
  "medium",
  "high",
  "xhigh",
];
const agyHighEfforts: readonly EffortLevel[] = ["low", "medium", "high"];

export type PromptModelInfo = {
  readonly value: PromptModel;
  readonly label: string;
  readonly provider: AgentProvider;
  readonly defaultEffort: EffortLevel;
  readonly efforts: readonly EffortLevel[];
};

export const promptModels = [
  {
    value: "claude-opus-5-5",
    label: "Opus 5.5",
    provider: "claude",
    defaultEffort: "medium",
    efforts: allEfforts,
  },
  {
    value: "claude-sonnet-5-5",
    label: "Sonnet 5.5",
    provider: "claude",
    defaultEffort: "high",
    efforts: allEfforts,
  },
  {
    value: "claude-fable-5-2",
    label: "Fable 5.2",
    provider: "claude",
    defaultEffort: "high",
    efforts: allEfforts,
  },
  {
    value: "claude-haiku-5-5",
    label: "Haiku 5.5",
    provider: "claude",
    defaultEffort: "medium",
    efforts: allEfforts,
  },
  {
    value: "gemini-4-neon",
    label: "Gemini 4 Neon",
    provider: "antigravity",
    defaultEffort: "high",
    efforts: agyXHighEfforts,
  },
  {
    value: "gemini-4-carbon",
    label: "Gemini 4 Carbon",
    provider: "antigravity",
    defaultEffort: "medium",
    efforts: agyHighEfforts,
  },
  {
    value: "gemini-4-hydrogen",
    label: "Gemini 4 Hydrogen",
    provider: "antigravity",
    defaultEffort: "high",
    efforts: agyXHighEfforts,
  },
  {
    value: "gpt-6.3-astra",
    label: "GPT-6.3-Astra",
    provider: "codex",
    defaultEffort: "low",
    efforts: allEfforts,
  },
  {
    value: "gpt-6.2-sol",
    label: "GPT-6.2-Sol",
    provider: "codex",
    defaultEffort: "low",
    efforts: allEfforts,
  },
  {
    value: "gpt-6.2-astra",
    label: "GPT-6.2-Astra",
    provider: "codex",
    defaultEffort: "low",
    efforts: allEfforts,
  },
  {
    value: "gpt-6.1-terra",
    label: "GPT-6.1 Terra",
    provider: "codex",
    defaultEffort: "low",
    efforts: allEfforts,
  },
  {
    value: "gpt-6-sol",
    label: "GPT-6-Sol",
    provider: "codex",
    defaultEffort: "medium",
    efforts: allEfforts,
  },
  {
    value: "gpt-6-luna",
    label: "GPT-6-Luna",
    provider: "codex",
    defaultEffort: "medium",
    efforts: allEfforts,
  },
] as const;
export type PromptModel = typeof promptModels[number]["value"];

export const defaultModel: PromptModel = promptModels[0].value;
/** The cheap model each provider uses for background note indexing. */
const indexingModels: Record<AgentProvider, PromptModel> = {
  claude: "claude-haiku-5-5",
  antigravity: "gemini-4-hydrogen",
  codex: "gpt-6.1-terra",
};
/** The indexing model of the provider that `model` belongs to. */
export const indexingModel = (model?: string) =>
  indexingModels[modelProvider(model)];
export const indexingModelLabel = (model?: string) =>
  modelInfo(indexingModel(model)).label;

/** A provider's model ids as a non-empty tuple, ready for `z.enum`. */
export function providerModelIds(
  provider: AgentProvider,
): [PromptModel, ...PromptModel[]] {
  const ids = promptModels
    .filter((model) => model.provider === provider)
    .map(({ value }) => value);
  return ids as [PromptModel, ...PromptModel[]];
}

export function modelInfo(model?: string): PromptModelInfo {
  return (
    promptModels.find(({ value }) => value === model) ?? promptModels[0]
  );
}

export function modelProvider(model?: string): AgentProvider {
  return modelInfo(model).provider;
}

