import { normalizeCombo } from "./keys";
import { keyComboToLabel } from "./keys";
import type { KeybindingOverride, KeybindingSpec } from "./types";

const rank = { user: 0, extension: 1, builtin: 2 } as const;
const weightOf = (b: KeybindingSpec) => rank[b.weight ?? "builtin"];

/**
 * Effective bindings: defaults minus unbound ones, plus user additions
 * (weight "user"). A `remove` unbinds every default of that command on that key.
 */
export function resolveKeybindings(
  defaults: KeybindingSpec[],
  overrides: KeybindingOverride[],
): KeybindingSpec[] {
  const removed = overrides.filter(
    (o): o is Extract<KeybindingOverride, { remove: true }> => "remove" in o,
  );
  const kept = defaults.filter(
    (b) =>
      !removed.some(
        (r) =>
          r.command === b.command && normalizeCombo(r.key) === normalizeCombo(b.key),
      ),
  );
  // A rebound key keeps how the command's own binding behaves (when, allow).
  const added = overrides.flatMap((o): KeybindingSpec[] => {
    if ("remove" in o) return [];
    const base = defaults.find((b) => b.command === o.command);
    return [
      {
        key: o.key,
        command: o.command,
        args: o.args,
        when: o.when ?? base?.when,
        allow: base?.allow,
        weight: "user",
      },
    ];
  });
  return [...kept, ...added];
}

/** Bindings for a combo, best first: user > extension > builtin, later wins ties. */
export function candidatesFor(
  combo: string,
  bindings: KeybindingSpec[],
): KeybindingSpec[] {
  const wanted = normalizeCombo(combo);
  return bindings
    .map((binding, index) => ({ binding, index }))
    .filter(({ binding }) => normalizeCombo(binding.key) === wanted)
    .sort((a, b) => weightOf(a.binding) - weightOf(b.binding) || b.index - a.index)
    .map(({ binding }) => binding);
}

/** The first candidate whose `when` holds. */
export function dispatchKey(
  combo: string,
  bindings: KeybindingSpec[],
  isTrue: (when?: string) => boolean,
): { command: string; args?: unknown; allow?: KeybindingSpec["allow"] } | undefined {
  const hit = candidatesFor(combo, bindings).find((b) => isTrue(b.when));
  return hit && { command: hit.command, args: hit.args, allow: hit.allow };
}

/** Label of the command's best binding ("⌘K"), or undefined. */
export function keyLabelFor(
  commandId: string,
  bindings: KeybindingSpec[],
): string | undefined {
  const own = bindings
    .filter((b) => b.command === commandId)
    .sort((a, b) => weightOf(a) - weightOf(b));
  return own[0] ? keyComboToLabel(own[0].key) : undefined;
}
