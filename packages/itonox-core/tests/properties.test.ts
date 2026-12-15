import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  buildCatalogEntries,
  definePropertyType,
  extendPropertyType,
  isTypeOf,
  prop,
  resolveEntry,
  withProp,
  compareValues,
} from "../src/properties";
import type { Component } from "solid-js";
import type { IconNode } from "@itonox/ui/Icon";
import type { Note } from "../src/notes";
import type { Property, PropertyRenderProps, PropertyType } from "../src/properties/types";

const note: Note = { id: "n1", properties: { title: "Hi" } };
const icon: IconNode = [];
const render: Component<PropertyRenderProps> = () => null;

describe("prop / withProp", () => {
  it("reads, sets and deletes without mutating", () => {
    expect(prop(note, "title")).toBe("Hi");
    const next = withProp(note, "title", "Yo");
    expect(next).not.toBe(note);
    expect(note.properties.title).toBe("Hi");
    expect(prop(next, "title")).toBe("Yo");
    expect(withProp(next, "title", undefined).properties).toEqual({});
  });
  it("returns the same note when unchanged", () => {
    expect(withProp(note, "title", "Hi")).toBe(note);
    expect(withProp(note, "missing", undefined)).toBe(note);
  });
});

describe("extendPropertyType", () => {
  const date = definePropertyType({
    id: "date",
    config: z.object({ format: z.string().default("iso") }),
    label: "Date",
    icon,
    userCreatable: true,
    parse: (raw) => (typeof raw === "string" ? raw : undefined),
    toText: (v) => String(v),
    render,
  });
  const deadline = extendPropertyType(date, {
    id: "deadline",
    label: "Deadline",
    config: z.object({ warnDays: z.number().default(3) }),
  });
  const specs: Record<string, { base?: string }> = { date: {}, deadline: { base: deadline.base } };
  it("inherits, merges config and records base", () => {
    expect(deadline.base).toBe("date");
    expect(deadline.parse("x", { id: "deadline", format: "iso", warnDays: 3 })).toBe("x");
    expect(deadline.config.parse({ format: "a", warnDays: 1 })).toEqual({
      format: "a",
      warnDays: 1,
    });
  });
  it("isTypeOf walks the base chain", () => {
    const lookup = (id: string) => specs[id];
    expect(isTypeOf({ id: "deadline" }, "date", lookup)).toBe(true);
    expect(isTypeOf({ id: "date" }, "deadline", lookup)).toBe(false);
  });
  it("compares as text for unregistered types", () => {
    const t: PropertyType = { id: "custom:nope" };
    expect(compareValues(() => undefined, t, "a", "b")).toBeLessThan(0);
  });
});

describe("catalog", () => {
  const def = (id: string, key: string, name: string): Property =>
    ({
      id,
      key,
      name,
      type: { id: "custom:text" },
      access: "editable",
      owner: "user",
      render: () => render,
    });
  it("prefixes colliding contributed keys with system-", () => {
    const entries = buildCatalogEntries(
      [def("u1", "summary", "Summary")],
      [
        {
          owner: "agent",
          contribution: {
            property: {
              id: "summary",
              key: "summary",
              name: "Summary",
              type: { id: "custom:text" },
              access: "readonly",
            },
            stored: true,
          },
        },
      ],
      () => render,
    );
    expect(entries[0].property.owner).toBe("user");
    expect(entries[1].property.key).toBe("system-summary");
    expect(entries[1].property.name).toBe("System Summary");
    expect(entries[1].property.owner).toBe("agent");
    expect(resolveEntry(entries, "u1")).toBe(entries[0]);
    expect(resolveEntry(entries, "system-summary")).toBe(entries[1]);
    expect(resolveEntry(entries, "system summary")).toBe(entries[1]);
  });
});
