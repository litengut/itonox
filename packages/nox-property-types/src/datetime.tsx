/** @jsxImportSource @solidjs/web */
import { Clock } from "lucide";
import type { Component } from "solid-js";
import { z } from "zod";
import { noteDateKey } from "@nox/core/notes";
import { emptyConfig } from "./config";
import { definePropertyType, type PropertyRenderProps } from "@nox/core/properties";
import { validScalar } from "./scalars";
import { ScalarRenderer } from "./ui/ScalarRenderer";

const Render: Component<PropertyRenderProps> = (props) => (
  <ScalarRenderer kind="datetime" {...props} />
);

/** A moment, as epoch milliseconds. Shown as its day. */
export const datetime = definePropertyType({
  id: "datetime",
  config: emptyConfig,
  label: "Date and time",
  icon: Clock,
  // Set by the app (created, modified, opened), never by a user-made property.
  userCreatable: false,
  parse: (raw) => (validScalar("number", raw) ? raw : undefined),
  toText: (value) => noteDateKey(Number(value)),
  compare: (a, b) => Number(a) - Number(b),
  convert: (value, from) =>
    from.id === "date" && typeof value === "string" ? new Date(`${value}T00:00:00`).getTime() : undefined,
  render: Render,
});

declare module "@nox/core/properties/types" {
  interface PropertyTypeConfigs {
    datetime: z.infer<typeof emptyConfig>;
  }
}
