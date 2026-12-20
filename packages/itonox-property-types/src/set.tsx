/** @jsxImportSource @solidjs/web */
import { Braces } from "lucide";
import type { Component } from "solid-js";
import { z } from "zod";
import { definePropertyType, type PropertyRenderProps } from "@itonox/core/properties";
import { convertViaText } from "./convert";
import { asList, scalarFromText, validScalar } from "./scalars";
import { ListRenderer } from "./ui/ListRenderer";

const Render: Component<PropertyRenderProps> = (props) => <ListRenderer {...props} />;

/** Values of one kind (text, number, date, checkbox or url), each held at most once. */
const setConfig = z.object({ item: z.enum(["text", "number", "date", "checkbox", "url"]) });

export const set = definePropertyType<"set", z.infer<typeof setConfig>>({
  id: "set",
  config: setConfig,
  label: "Set",
  icon: Braces,
  userCreatable: true,
  presets: [
    { label: "Set of text", config: { item: "text" } },
    { label: "Set of numbers", config: { item: "number" } },
    { label: "Set of dates", config: { item: "date" } },
    { label: "Set of URLs", config: { item: "url" } },
  ],
  // Duplicates are repaired (kept once), not rejected, so adding a value
  // that is already there is a no-op instead of an error.
  parse: (raw, { item }) =>
    Array.isArray(raw) && raw.every((entry) => validScalar(item, entry))
      ? [...new Set(raw)]
      : undefined,
  toText: (value) => asList(value).join(", "),
  isEmpty: (value) => Array.isArray(value) && value.length === 0,
  convert: (value, from, to) => {
    const converted = convertViaText(value, from, {
      multiple: true,
      item: (item) => scalarFromText(to.item, item),
    });
    return Array.isArray(converted) ? [...new Set(converted)] : converted;
  },
  render: Render,
});

declare module "@itonox/core/properties/types" {
  interface PropertyTypeConfigs {
    set: z.infer<typeof setConfig>;
  }
}
