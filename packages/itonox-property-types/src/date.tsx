/** @jsxImportSource @solidjs/web */
import { CalendarDays } from "lucide";
import type { Component } from "solid-js";
import { z } from "zod";
import { emptyConfig } from "./config";
import { definePropertyType, type PropertyRenderProps } from "@itonox/core/properties";
import { dayKey, scalarFromText, validScalar } from "./scalars";
import { convertViaText } from "./convert";
import { ScalarRenderer } from "./ui/ScalarRenderer";

const Render: Component<PropertyRenderProps> = (props) => (
  <ScalarRenderer kind="date" {...props} />
);

/** A calendar day, `YYYY-MM-DD`. */
export const date = definePropertyType({
  id: "date",
  config: emptyConfig,
  label: "Date",
  icon: CalendarDays,
  userCreatable: true,
  parse: (raw) => (validScalar("date", raw) ? raw : undefined),
  toText: (value) => String(value),
  compare: (a, b) => String(a).localeCompare(String(b)),
  convert: (value, from) =>
    from.id === "datetime" && typeof value === "number"
      ? dayKey(value)
      : convertViaText(value, from, { multiple: false, item: (item) => scalarFromText("date", item) }),
  render: Render,
});

declare module "@itonox/core/properties/types" {
  interface PropertyTypeConfigs {
    date: z.infer<typeof emptyConfig>;
  }
}
