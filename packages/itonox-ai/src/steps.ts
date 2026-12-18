import { isRecord } from "@itonox/core/guards";
import type { AgentToolSpec } from "./types";

/** Labels of the hosted Excalidraw service's tools. */
const hostedLabels: Record<string, string> = {
  read_me: "Read Excalidraw reference",
  export_to_excalidraw: "Exported to excalidraw.com",
};

/** The step text shown for a tool call, from the spec the app sent. */
export function toolStep(
  specs: readonly Pick<AgentToolSpec, "name" | "label" | "detail">[],
  name: string,
  args: unknown,
) {
  const spec = specs.find((item) => item.name === name);
  const value = isRecord(args) ? args : {};
  const strings = (spec?.detail ?? []).flatMap((key) => {
    const item = value[key];
    return typeof item === "string" && item ? [item.replace(/_/g, " ")] : [];
  });
  const counts = (spec?.detail ?? []).flatMap((key) => {
    const item = value[key];
    return Array.isArray(item) && item.length ? [`${key} ${item.length}`] : [];
  });
  return {
    label: spec?.label ?? hostedLabels[name] ?? name.replace(/_/g, " "),
    detail: (strings[0] ?? (counts.join(", ") || undefined))?.slice(0, 80),
  };
}
