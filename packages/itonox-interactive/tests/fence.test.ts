import { describe, expect, it } from "vitest";
import {
  blockScope,
  blocksToApprove,
  editedRange,
  fenceAt,
  findSolidFences,
  newBlockId,
  parseFenceInfo,
  solidFence,
} from "../src/blocks/fence";

describe("parseFenceInfo", () => {
  it("reads the language and quoted, single-quoted and bare attributes", () => {
    expect(parseFenceInfo(`solid id="budget" height=200 title='A b'`)).toEqual({
      lang: "solid",
      id: "budget",
      attrs: { id: "budget", height: "200", title: "A b" },
    });
    expect(parseFenceInfo("  SOLID  ")).toEqual({ lang: "solid", attrs: {} });
    expect(parseFenceInfo("jsx")).toEqual({ lang: "jsx", attrs: {} });
    expect(parseFenceInfo(`solid id=""`).id).toBeUndefined();
  });
});

describe("findSolidFences", () => {
  it("finds solid fences with their code, ranges and lines", () => {
    const text = [
      "# Title",
      "",
      '```solid id="counter"',
      "const [n, setN] = createSignal(0);",
      "<button onClick={() => setN(n() + 1)}>{n()}</button>",
      "```",
      "",
      "After",
    ].join("\n");
    const [fence] = findSolidFences(text);
    expect(fence).toMatchObject({
      key: "counter",
      id: "counter",
      index: 0,
      info: 'solid id="counter"',
      line: 3,
      closed: true,
      source:
        "const [n, setN] = createSignal(0);\n<button onClick={() => setN(n() + 1)}>{n()}</button>",
    });
    expect(text.slice(fence.from, fence.to)).toBe(
      text.split("\n").slice(2, 6).join("\n"),
    );
    expect(text.slice(fence.codeFrom, fence.codeTo)).toBe(fence.source);
  });

  it("ignores display-only fences: jsx, other languages, and fences in lists or quotes", () => {
    const text = [
      "```jsx",
      "<div />",
      "```",
      "- item",
      "  ```solid",
      "  <Nested />",
      "  ```",
      "",
      "> ```solid",
      "> <Quoted />",
      "> ```",
      "",
      "    ```solid",
      "    indented code",
      "    ```",
      "",
      "```solid",
      "<Top />",
      "```",
    ].join("\n");
    const fences = findSolidFences(text);
    expect(fences.map((fence) => fence.source)).toEqual(["<Top />"]);
  });

  it("doesn't look for blocks inside other fences", () => {
    const text = ["````md", "```solid", "<Inner />", "```", "````"].join("\n");
    expect(findSolidFences(text)).toEqual([]);
  });

  it("handles tildes, longer closing fences, CRLF and unclosed blocks", () => {
    const text = "~~~solid\r\n<A />\r\n~~~~\r\n\r\n```solid\n<B />";
    const fences = findSolidFences(text);
    expect(fences.map((fence) => [fence.source, fence.closed])).toEqual([
      ["<A />", true],
      ["<B />", false],
    ]);
    expect(fences[1].to).toBe(text.length);
  });

  it("strips the opening fence's indentation from the code", () => {
    const [fence] = findSolidFences("  ```solid\n  <A />\n    <B />\n  ```");
    expect(fence.source).toBe("<A />\n  <B />");
  });

  it("keys blocks by id, by position without one, and keeps duplicate ids apart", () => {
    const text = [
      '```solid id="a"',
      "1",
      "```",
      "```solid",
      "2",
      "```",
      '```solid id="a"',
      "3",
      "```",
    ].join("\n");
    expect(findSolidFences(text).map((fence) => fence.key)).toEqual([
      "a",
      "@1",
      "a@2",
    ]);
  });

  it("keeps keys unique when ids look like generated keys", () => {
    const keysOf = (...infos: string[]) =>
      findSolidFences(
        infos.map((info) => "```" + info + "\nx\n```").join("\n\n"),
      ).map((fence) => fence.key);
    // An id with "@" is ignored, so it can't take a generated key.
    expect(keysOf('solid id="@1"', "solid")).toEqual(["@0", "@1"]);
    expect(keysOf('solid id="x"', 'solid id="x"', 'solid id="x@1"')).toEqual([
      "x",
      "x@1",
      "@2",
    ]);
    expect(findSolidFences('```solid id="x@1"\n```')[0].id).toBeUndefined();
  });
});

const trustAll = { trusted: () => true, seenUntrusted: () => false };

describe("block identity", () => {
  it("keeps a block's key when the Markdown around it changes", () => {
    const block = solidFence("<Chart />", "chart");
    const before = `Intro\n\n${block}\n\nOutro`;
    const after = `# New heading\n\nIntro, edited\n\n${block}\n\nMore text`;
    expect(findSolidFences(before)[0].key).toBe("chart");
    expect(findSolidFences(after)[0].key).toBe("chart");
    expect(blocksToApprove(before, after, trustAll)).toEqual([]);
  });

  it("finds the edited range", () => {
    expect(editedRange("abcdef", "abXYef")).toEqual({ from: 2, to: 4 });
    expect(editedRange("abc", "abXc")).toEqual({ from: 2, to: 2 });
    expect(editedRange("same", "same")).toEqual({ from: 4, to: 4 });
    // Inserting "ab" into "ab": either before or after the original.
    expect(editedRange("ab", "abab", "end")).toEqual({ from: 2, to: 2 });
    expect(editedRange("ab", "abab", "start")).toEqual({ from: 0, to: 0 });
  });

  it("approves blocks whose code is new, by code rather than key", () => {
    const before = `${solidFence("<A />", "a")}\n\n${solidFence("<B />", "b")}`;
    const after = `${solidFence("<A />", "a")}\n\n${solidFence(
      "<B2 />",
      "b",
    )}\n\n${solidFence("<C />", "c")}`;
    expect(
      blocksToApprove(before, after, trustAll).map((fence) => fence.key),
    ).toEqual(["b", "c"]);
    // Renaming an id or moving a block approves nothing.
    const renamed = before.replace('id="b"', 'id="z"');
    expect(blocksToApprove(before, renamed, trustAll)).toEqual([]);
  });

  it("approves nothing from an edit inside an unapproved block", () => {
    const before = `Intro\n\n${solidFence("<B />", "b")}`;
    const after = `Intro\n\n${solidFence("<B more />", "b")}`;
    const check = { trusted: () => false, seenUntrusted: () => false };
    expect(blocksToApprove(before, after, check)).toEqual([]);
    // An edit next to it, not inside, is fine.
    const added = `${solidFence("<New />", "n")}\n${before}`;
    expect(
      blocksToApprove(before, added, check).map((fence) => fence.key),
    ).toEqual(["n"]);
  });

  it("generates unique ids and complete fences", () => {
    const id = newBlockId(["b000000"]);
    expect(id).toMatch(/^b[a-z0-9]{1,6}$/);
    expect(solidFence("<A />", "x")).toBe('```solid id="x"\n<A />\n```');
    expect(findSolidFences(solidFence("", "y"))[0]).toMatchObject({
      key: "y",
      source: "",
      closed: true,
    });
  });

  it("scopes blocks to their note and finds the block at a position", () => {
    expect(blockScope("note-1", "chart")).toBe("note-1#chart");
    const text = `x\n${solidFence("<A />", "a")}\ny`;
    const fences = findSolidFences(text);
    expect(fenceAt(fences, text.indexOf("<A"))?.key).toBe("a");
    expect(fenceAt(fences, 0)).toBeUndefined();
  });
});
