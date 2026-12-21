import { describe, expect, it } from "vitest";
import {
  approveBlock,
  approveLocalEdit,
  rememberUntrustedBlocks,
} from "../src/blocks/approvals";
import { blockScope, findSolidFences, solidFence } from "../src/blocks/fence";
import { isTrusted } from "../src/renderer/trust";

let count = 0;
/** A note opened in the editor with `markdown` that arrived from elsewhere (sync, assistant). */
function open(markdown: string) {
  const id = `approvals-${count++}`;
  rememberUntrustedBlocks(id, markdown);
  let known = markdown;
  return {
    id,
    /** The user edits the note in the editor. */
    edit(next: string) {
      approveLocalEdit(id, known, next);
      known = next;
    },
    /** The note changes from elsewhere. */
    remote(next: string) {
      known = next;
      rememberUntrustedBlocks(id, next);
    },
    /** Which blocks may run now, by source. */
    running() {
      return findSolidFences(known)
        .filter((fence) => isTrusted(blockScope(id, fence.key), fence.source))
        .map((fence) => fence.source);
    },
  };
}

const plain = (source: string) => "```solid\n" + source + "\n```";
const synced = "<Evil1 />";

describe("approving blocks the user writes", () => {
  it("approves code the user types into a new block", () => {
    const note = open("Intro");
    note.edit(`Intro\n\n${solidFence("", "a")}`);
    note.edit(`Intro\n\n${solidFence("<Mine />", "a")}`);
    expect(note.running()).toEqual(["<Mine />"]);
  });

  it("doesn't approve an unapproved block whose position key shifts when a block is inserted above", () => {
    const note = open(`${plain(synced)}`);
    expect(findSolidFences(`${plain(synced)}`)[0].key).toBe("@0");
    note.edit(`${plain("<Mine />")}\n\n${plain(synced)}`);
    expect(note.running()).toEqual(["<Mine />"]);
  });

  it("doesn't approve on deletion, reordering or duplication", () => {
    const text = `${plain("<A />")}\n\n${plain(synced)}`;
    const note = open(text);
    note.edit(plain(synced)); // delete the first block: the synced one becomes @0
    expect(note.running()).toEqual([]);
    const reordered = open(text);
    reordered.edit(`${plain(synced)}\n\n${plain("<A />")}`);
    expect(reordered.running()).toEqual([]);
    const duplicated = open(plain(synced));
    duplicated.edit(`${plain(synced)}\n\n${plain(synced)}`);
    expect(duplicated.running()).toEqual([]);
  });

  it("doesn't approve code brought back by undo or by pasting a cut block", () => {
    const note = open(`Intro\n\n${plain(synced)}`);
    note.edit("Intro\n\n"); // cut or delete
    note.edit(`Intro\n\n${plain(synced)}`); // undo or paste
    expect(note.running()).toEqual([]);
    note.edit(`${plain(synced)}\n\nIntro\n\n`); // pasted elsewhere
    expect(note.running()).toEqual([]);
  });

  it("doesn't approve typing into unapproved code, even after a cut and paste", () => {
    const note = open(`Intro\n\n${plain(synced)}`);
    note.edit(`Intro\n\n${plain(synced + " ")}`);
    expect(note.running()).toEqual([]);
    note.edit("Intro\n\n");
    note.edit(`${plain(synced + " ")}\n\nIntro\n\n`);
    expect(note.running()).toEqual([]);
  });

  it("doesn't approve an unclosed fence that swallows the text after it", () => {
    const note = open(`Intro\n\n${plain(synced)}`);
    note.edit(`\`\`\`solid\nIntro\n\n${plain(synced)}`);
    expect(note.running()).toEqual([]);
  });

  it("leaves code from the assistant or a sync waiting until the user runs it", () => {
    const note = open("Intro");
    note.remote(`Intro\n\n${solidFence("<FromAssistant />", "x")}`);
    expect(note.running()).toEqual([]);
    approveBlock(note.id, "x", "<FromAssistant />");
    expect(note.running()).toEqual(["<FromAssistant />"]);
    // Once the user ran it, editing it approves the edits again.
    note.edit(`Intro\n\n${solidFence("<FromAssistant big />", "x")}`);
    expect(note.running()).toEqual(["<FromAssistant big />"]);
  });

  it("keeps approvals apart when ids collide with generated keys", () => {
    const text = [
      solidFence("<One />", "@1"),
      plain("<Two />"),
      solidFence("<X1 />", "x"),
      solidFence("<X2 />", "x"),
      solidFence("<X3 />", "x@1"),
    ].join("\n\n");
    const keys = findSolidFences(text).map((fence) => fence.key);
    expect(new Set(keys).size).toBe(keys.length);
    const note = open("");
    note.edit(text);
    approveBlock(note.id, keys[1], "<Two />");
    expect(isTrusted(blockScope(note.id, keys[0]), "<Two />")).toBe(false);
  });
});
