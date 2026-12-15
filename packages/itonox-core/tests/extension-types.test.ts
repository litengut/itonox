import { describe, expectTypeOf, it } from "vitest";
import {
  checkExtensions,
  defineExtension,
  type CheckOrder,
  type ExtensionOrderError,
} from "../src/extensions";

const base = defineExtension({ id: "base", name: "Base", activate: () => {} });
const dep = defineExtension({ id: "dep", name: "Dep", requires: ["base"], activate: () => {} });
const orphan = defineExtension({ id: "orphan", name: "Orphan", requires: ["nope"], activate: () => {} });

describe("extension list types", () => {
  it("keeps literal ids and requirements", () => {
    expectTypeOf(base.id).toEqualTypeOf<"base">();
    expectTypeOf(dep.requires).toEqualTypeOf<readonly ["base"] | undefined>();
  });

  it("accepts a list where requirements come first", () => {
    const list = [base, dep] as const;
    expectTypeOf<CheckOrder<typeof list>>().toEqualTypeOf<typeof list>();
    expectTypeOf(checkExtensions(list)).toEqualTypeOf<typeof list>();
  });

  it("names the extension and the missing id for a wrong order", () => {
    const list = [dep, base] as const;
    expectTypeOf<CheckOrder<typeof list>>().toEqualTypeOf<ExtensionOrderError<"dep", "base">>();
  });

  it("names an unknown requirement", () => {
    const list = [base, orphan] as const;
    expectTypeOf<CheckOrder<typeof list>>().toEqualTypeOf<ExtensionOrderError<"orphan", "nope">>();
  });

  it("rejects a bad list as an argument", () => {
    const list = [dep, base] as const;
    expectTypeOf(checkExtensions<typeof list>).parameter(0).not.toEqualTypeOf<typeof list>();
  });
});
