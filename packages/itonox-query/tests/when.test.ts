import { describe, expect, it } from "vitest";
import { evaluateWhen, parseWhen } from "../src/when";

const ctx = (values: Record<string, unknown>) => (key: string) => values[key];

describe("evaluateWhen", () => {
  it("handles operators, literals, and precedence", () => {
    const r = ctx({ a: true, b: false, kind: "canvas", n: 2 });
    expect(evaluateWhen(undefined, r)).toBe(true);
    expect(evaluateWhen("", r)).toBe(true);
    expect(evaluateWhen("   ", r)).toBe(true);
    expect(evaluateWhen("a && !b", r)).toBe(true);
    expect(evaluateWhen("b || missing", r)).toBe(false);
    expect(evaluateWhen("!(a && b)", r)).toBe(true);
    expect(evaluateWhen("kind == canvas", r)).toBe(true);
    expect(evaluateWhen('kind != "canvas"', r)).toBe(false);
    expect(evaluateWhen("n > 1 && n <= 2 && n < 3 && n >= 2", r)).toBe(true);
    expect(evaluateWhen("a || b && b", r)).toBe(true);
    expect(evaluateWhen("true", ctx({}))).toBe(true);
    expect(evaluateWhen("false", ctx({}))).toBe(false);
    expect(evaluateWhen("!false && true", ctx({}))).toBe(true);
  });

  it("fails closed on malformed conditions and free-text phrases", () => {
    const r = ctx({ priority: 5, activeNoteKind: "canvas" });
    expect(evaluateWhen("a &&", r)).toBe(false);
    expect(evaluateWhen("priority >=", r)).toBe(false);
    expect(evaluateWhen("neural networks", r)).toBe(false);
    expect(evaluateWhen("(a && b", r)).toBe(false);
    expect(evaluateWhen("&& a", r)).toBe(false);
  });

  it("re-reads live context values against a cached AST", () => {
    let activeNoteKind = "canvas";
    let readOnly = false;
    const read = (key: string) =>
      key === "activeNoteKind" ? activeNoteKind : key === "readOnly" ? readOnly : undefined;
    const expr = "activeNoteKind == canvas && !readOnly";
    expect(evaluateWhen(expr, read)).toBe(true);
    readOnly = true;
    expect(evaluateWhen(expr, read)).toBe(false);
    readOnly = false;
    activeNoteKind = "markdown";
    expect(evaluateWhen(expr, read)).toBe(false);
  });

  it("tracks source ranges on parsed AST nodes", () => {
    const ast = parseWhen("priority >= 3");
    expect(ast.t).toBe("cmp");
    expect(ast.range).toEqual({ start: 0, end: 13 });
  });
});
