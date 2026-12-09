import { readPreference, writePreference } from "../app/preferences";

export const promptModels = [
  { value: "claude-opus-5-5", label: "Opus 5.5", defaultEffort: "medium" },
  { value: "claude-sonnet-5-5", label: "Sonnet 5.5", defaultEffort: "high" },
  { value: "claude-fable-5-2", label: "Fable 5.2", defaultEffort: "high" },
  { value: "claude-haiku-5-5", label: "Haiku 5.5", defaultEffort: "medium" },
] as const;
export type PromptModel = typeof promptModels[number]["value"];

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

export const modelKey = "claudeModel";
export const effortKey = "claudeEffort";

export function readSetting(key: string) {
  const value = readPreference<string>(key);
  return typeof value === "string" ? value : null;
}
export function writeSetting(key: string, value: string) {
  writePreference(key, value);
}

export function loadModel(): PromptModel {
  const saved = readSetting(modelKey);
  return (
    promptModels.find(({ value }) => value === saved)?.value ??
    promptModels[0].value
  );
}
export function loadEffort(): PromptEffort {
  const saved = readSetting(effortKey);
  return effortLevels.find(({ value }) => value === saved)?.value ?? "";
}

