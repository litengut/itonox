import { readPreference, writePreference } from "@itonox/core/preferences";
import { createSignal } from "solid-js";
import { z } from "zod";

const key = "oneNoteAutomation";
export const intervals = [0, 5, 15, 30, 60] as const;
const schema = z.object({
  minutes: z.literal(intervals).catch(0),
  pullOnly: z.boolean().catch(true),
  startup: z.boolean().catch(false),
  pushOnSave: z.boolean().catch(false),
  notify: z.boolean().catch(false),
});
type Preferences = z.infer<typeof schema>;
const [preferences, setPreferences] = createSignal(
  schema.safeParse(readPreference(key)).data ?? schema.parse({}),
  { ownedWrite: true },
);
export { preferences };

export function configure(change: Partial<Preferences>) {
  const next = schema.parse({ ...preferences(), ...change });
  if (next.pullOnly) next.pushOnSave = false;
  setPreferences(next);
  writePreference(key, next);
}
