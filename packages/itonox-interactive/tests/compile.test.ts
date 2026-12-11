import { describe, expect, it } from "vitest";
import { classCandidates, compileInteractive } from "../src/compile";

const globals = ["createSignal", "UI", "Icon", "Icons", "console", "itonox"];
const theme = "@theme inline { --color-field: var(--field); }";

async function compile(source: string) {
  return compileInteractive({ source, globals, theme });
}

/** Runs the compiled factory with fake globals and returns the component. */
async function instantiate(code: string, scope: Record<string, unknown>) {
  const url =
    "data:text/javascript;base64," + Buffer.from(code).toString("base64");
  const module = (await import(/* @vite-ignore */ url)) as {
    default: (
      g: Record<string, unknown>,
      web: Record<string, unknown>,
      guard: () => void,
    ) => unknown;
  };
  let guards = 0;
  const component = module.default(scope, {}, () => {
    guards++;
  });
  return { component, guards: () => guards };
}

describe("compileInteractive", () => {
  it("wraps the module in a factory that takes only the globals it uses", async () => {
    const result = await compile(
      `export default function View() { const [n] = createSignal(1); return n(); }`,
    );
    if (!("code" in result)) throw new Error(result.error);
    expect(result.code).toContain("export default function __itonoxNode(__g, __web, __guard)");
    expect(result.code).toMatch(/const \{\s*createSignal\s*\} = __g/);
    expect(result.code).not.toContain("Icons");
    const { component } = await instantiate(result.code, {
      createSignal: (value: number) => [() => value],
    });
    expect((component as () => number)()).toBe(1);
  });

  it("does not shadow browser globals that are not provided", async () => {
    const result = await compile(
      `export default () => Math.max(1, 2) + (typeof window);`,
    );
    if (!("code" in result)) throw new Error(result.error);
    expect(result.code).not.toMatch(/Math[,\s]*\} = __g/);
  });

  it("supports anonymous and expression default exports", async () => {
    for (const source of [
      "export default function () { return 2; }",
      "export default () => 2;",
      "const View = () => 2; export default View;",
    ]) {
      const result = await compile(source);
      if (!("code" in result)) throw new Error(result.error);
      const { component } = await instantiate(result.code, {});
      expect((component as () => number)()).toBe(2);
    }
  });

  it("compiles JSX with Solid's helpers from __web", async () => {
    const result = await compile(
      `export default () => <UI.Button class="p-2">Hi</UI.Button>;`,
    );
    if (!("code" in result)) throw new Error(result.error);
    expect(result.code).toContain("createComponent: _$createComponent");
    expect(result.code).toContain("} = __web");
  });

  it("guards loops", async () => {
    const result = await compile(
      `export default () => { let i = 0; while (i < 3) i++; for (const x of [1, 2]) {} return i; };`,
    );
    if (!("code" in result)) throw new Error(result.error);
    const { component, guards } = await instantiate(result.code, {});
    expect((component as () => number)()).toBe(3);
    expect(guards()).toBe(5);
  });

  it("rejects imports, even unused ones", async () => {
    const result = await compile(
      `import React from "react";\nexport default () => 1;`,
    );
    expect(result).toMatchObject({ line: 1 });
    expect("error" in result && result.error).toContain(`can't import "react"`);
  });

  it("rejects dynamic import()", async () => {
    const result = await compile(
      `export default () => { const load = () => import("node:fs"); return <div onClick={load} />; };`,
    );
    expect("error" in result && result.error).toContain("dynamic import()");
  });

  it("requires a default export", async () => {
    const result = await compile(`const x = 1;`);
    expect("error" in result && result.error).toContain("default export");
  });

  it("reports syntax errors with a position", async () => {
    const result = await compile(`export default () => <div>;`);
    expect(result).toMatchObject({ line: 1 });
    expect("error" in result && result.error).not.toContain("\u001b[");
  });

  it("builds Tailwind utilities for the classes used, with the app theme", async () => {
    const result = await compile(
      `export default () => <div class="p-2 bg-field hover:bg-red-500 w-[calc(100%-2px)]" />;`,
    );
    if (!("css" in result)) throw new Error(result.error);
    expect(result.css).toContain(".p-2");
    expect(result.css).toContain("var(--field)");
    expect(result.css).toContain("hover\\:bg-red-500");
    expect(result.css).toContain("calc(100% - 2px)");
  });

  it("fixes Solid's boolean draggable shorthand to draggable=\"true\"", async () => {
    const result = await compile(
      `export default () => <><div draggable /><div draggable={true} /><div draggable="true" /></>;`,
    );
    if (!("code" in result)) throw new Error(result.error);
    expect(result.code).toContain('draggable="true"');
    expect(result.code).not.toContain("<div draggable>");
  });
});

describe("classCandidates", () => {
  it("splits on whitespace and quotes", () => {
    expect(classCandidates(`class={cn("p-2", on && "bg-field")}`)).toEqual(
      expect.arrayContaining(["p-2", "bg-field"]),
    );
  });
});
