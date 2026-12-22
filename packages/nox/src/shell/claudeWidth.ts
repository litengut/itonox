import { readPreference } from "@nox/core/preferences";

export const claudeWidthKey = "claudeWidth";
export const minClaude = 300;
export const gap = 8;
export const railWidth = 56;

export function loadClaudeWidth() {
  const saved = Number(
    readPreference(claudeWidthKey),
  );
  if (Number.isFinite(saved) && saved >= minClaude) return saved;
  return 380;
}
