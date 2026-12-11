import { readPreference, writePreference } from "@itonox/core/preferences";
import {
  effortLevels,
  promptModels,
  type PromptEffort,
  type PromptModel,
} from "@itonox/agent/models";

export * from "@itonox/agent/models";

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

