/** @jsxImportSource @solidjs/web */
import { Braces } from "lucide";
import type { Component } from "solid-js";
import { z } from "zod";
import { emptyConfig } from "./config";
import {
  definePropertyType,
  type Json,
  type PropertyRenderProps,
} from "@itonox/core/properties";

const jsonValue: z.ZodType<Json> = z.json();

const Render: Component<PropertyRenderProps> = (props) => (
  <code class="property-json">
    {props.value === undefined ? "" : JSON.stringify(props.value)}
  </code>
);

/** Any structured value an extension owns (conflict info, links). Read-only for users. */
export const json = definePropertyType({
  id: "json",
  config: emptyConfig,
  label: "JSON",
  icon: Braces,
  userCreatable: false,
  parse: (raw) => {
    const parsed = jsonValue.safeParse(raw);
    return parsed.success ? parsed.data : undefined;
  },
  toText: (value) => JSON.stringify(value),
  render: Render,
});

declare module "@itonox/core/properties/types" {
  interface PropertyTypeConfigs {
    json: z.infer<typeof emptyConfig>;
  }
}
