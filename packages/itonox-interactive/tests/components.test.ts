import { afterEach, describe, expect, it, vi } from "vitest";
import type { Note } from "@itonox/core/notes";
import { testNote } from "@itonox/core/testing";
import type { InteractiveMeta } from "../src/types";
import { solidFence } from "../src/blocks/fence";
import {
  componentFromNote,
  componentNameProblem,
  findComponentUsages,
  missingComponent,
  referencedComponents,
  usesComponent,
  type ComponentFile,
} from "../src/components/model";
import {
  compileBundle,
  componentGlobals,
  setCompiler,
} from "../src/renderer/runtime";

const component = (name: string, source: string): ComponentFile => ({
  id: name,
  name,
  source,
  meta: {},
  updated: 1,
});
const libraryOf = (...items: ComponentFile[]) =>
  new Map(items.map((item) => [item.name, item]));

describe("component model", () => {
  it("validates names", () => {
    expect(componentNameProblem("ProgressBar")).toBeNull();
    expect(componentNameProblem("progressBar")).toMatch(/PascalCase/);
    expect(componentNameProblem("Progress-Bar")).toMatch(/PascalCase/);
    expect(componentNameProblem("Show")).toMatch(/built-in/);
  });

  it("reads a component from a marked interactive note", () => {
    const note = (
      title: string,
      meta: InteractiveMeta,
      description?: string,
    ): Note =>
      testNote(
        "n",
        {
          kind: "interactive",
          title,
          modified: 42,
          ...(description && { properties: { description } }),
        },
        { source: "export default () => null;", meta },
      );
    expect(
      componentFromNote(
        note(
          "Meter",
          { component: { props: [{ name: "value", type: "number" }] } },
          "A meter",
        ),
      ),
    ).toEqual({
      id: "n",
      name: "Meter",
      source: "export default () => null;",
      updated: 42,
      meta: {
        description: "A meter",
        props: [{ name: "value", type: "number" }],
      },
    });
    expect(componentFromNote(note("Meter", {}))).toBeNull();
    expect(componentFromNote(note("not a name", { component: {} }))).toBeNull();
    expect(componentFromNote(note("Show", { component: {} }))).toBeNull();
  });

  it("finds the components a source uses, with theirs first, despite cycles", () => {
    const library = libraryOf(
      component("Card", "export default (p) => <Box><Title /></Box>;"),
      component("Box", "export default (p) => <div>{p.children}</div>;"),
      component("Title", "export default () => <Card />;"),
      component("Unused", "export default () => null;"),
    );
    expect(referencedComponents("<Card />", library)).toEqual([
      "Box",
      "Title",
      "Card",
    ]);
    expect(referencedComponents("<div>Show me</div>", library)).toEqual([]);
    expect(componentGlobals("<Card><Box /></Card>", library)).toEqual([
      "Box",
      "Card",
    ]);
  });

  it("reports a tag no one defines, suggesting the library name", () => {
    const library = libraryOf(
      component("Rating", "export default function StarRating(props) {}"),
    );
    const globals = ["For", "Show", "Kit"];
    expect(
      missingComponent('<StarRating property="rating" />', library, globals),
    ).toEqual({ name: "StarRating", line: 1, suggestion: "Rating" });
    expect(missingComponent("<div />\n<Nope />", library, globals)).toEqual({
      name: "Nope",
      line: 2,
    });
    // Library components, globals, member tags and local names are fine.
    for (const source of [
      "<Rating />",
      "<For each={[]}>{() => <Show when>x</Show>}</For>",
      "<Kit.Button>x</Kit.Button>",
      "function Row() { return <li />; }\n<ul><Row /></ul>",
      "const { Item } = props;\n<Item />",
      "type Item = {};\nconst [list] = createSignal<Item>([]);",
    ])
      expect(missingComponent(source, library, globals)).toBeUndefined();
  });

  it("finds usages in blocks, interactive notes and other components", () => {
    const notes: Note[] = [
      testNote(
        "n1",
        { kind: "markdown", title: "Budget" },
        {
          text: `Text <Meter> in prose\n\n${solidFence(
            "<Meter value={1} />",
            "m",
          )}`,
        },
      ),
      testNote(
        "n2",
        { kind: "interactive", title: "Dashboard" },
        { source: "export default () => <Meter/>;", meta: {} },
      ),
      testNote("n3", { kind: "markdown", title: "Other" }, { text: "<MeterBig />" }),
      testNote(
        "n4",
        { kind: "interactive", title: "Gauge" },
        { source: "export default () => <Meter />;", meta: { component: {} } },
      ),
      testNote(
        "n5",
        { kind: "interactive", title: "Meter" },
        { source: "export default () => <Meter />;", meta: { component: {} } },
      ),
    ];
    expect(findComponentUsages("Meter", notes)).toEqual([
      { noteId: "n1", title: "Budget", kind: "block", block: "m" },
      { noteId: "n2", title: "Dashboard", kind: "interactive" },
      { noteId: "n4", title: "Gauge", kind: "component" },
    ]);
    expect(usesComponent("<MeterBig />", "Meter")).toBe(false);
  });
});

describe("compileBundle", () => {
  const compile = vi.fn(async ({ source }: { source: string }) =>
    source.includes("BROKEN")
      ? { error: "Unexpected token", line: 1 }
      : { code: `code:${source}`, css: `css:${source.length}` },
  );
  afterEach(() => {
    compile.mockClear();
    setCompiler(undefined);
  });

  it("compiles each block and component once, and only what changed after", async () => {
    setCompiler(compile);
    const library = libraryOf(
      component("Meter", "export default (p) => <Bar value={p.value} />;"),
      component("Bar", "export default (p) => <div>{p.value}</div>;"),
    );
    const first = await compileBundle(
      "n#a",
      "<Meter value={1} />",
      "block",
      library,
    );
    expect(first).toMatchObject({
      code: "code:<Meter value={1} />",
      components: {
        Bar: "code:export default (p) => <div>{p.value}</div>;",
        Meter: "code:export default (p) => <Bar value={p.value} />;",
      },
    });
    expect(compile).toHaveBeenCalledTimes(3);
    expect(compile.mock.calls[0][0]).toMatchObject({ mode: "block" });
    expect(compile.mock.calls[0][0]).toMatchObject({
      globals: expect.arrayContaining(["Meter"]),
    });

    // Same block again (or the note re-rendered around it): all cached.
    await compileBundle("n#a", "<Meter value={1} />", "block", library);
    expect(compile).toHaveBeenCalledTimes(3);

    // A changed block recompiles alone; its components stay cached.
    await compileBundle("n#a", "<Meter value={2} />", "block", library);
    expect(compile).toHaveBeenCalledTimes(4);

    // A changed component recompiles that component only.
    const edited = libraryOf(
      library.get("Meter")!,
      component("Bar", "export default (p) => <b>{p.value}</b>;"),
    );
    await compileBundle("n#a", "<Meter value={2} />", "block", edited);
    expect(compile).toHaveBeenCalledTimes(5);
  });

  it("names the component that doesn't compile", async () => {
    setCompiler(compile);
    const library = libraryOf(component("Bad", "BROKEN"));
    expect(await compileBundle("n#b", "<Bad />", "block", library)).toEqual({
      error: "The Bad component doesn't compile: Unexpected token",
      component: "Bad",
    });
    expect(await compileBundle("n#c", "BROKEN", "block", library)).toEqual({
      error: "Unexpected token",
      line: 1,
    });
  });
});
