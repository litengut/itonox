import { expect, test } from "vitest";
import { testNote } from "@nox/core/testing";
import { entryReuse } from "./entryReuse";

const note = (id: string, title = id) =>
  testNote(id, { kind: "markdown", title, created: 1, modified: 1 }, { text: "" });
const entry = (n: ReturnType<typeof note>, ref?: string) => ({
  note: n,
  score: 0,
  ...(ref && { match: { ref } }),
});

test("keeps an entry while its note and match are unchanged, and no longer", () => {
  const reuse = entryReuse<ReturnType<typeof entry>>();
  const a = note("a");
  const b = note("b");
  const first = reuse([entry(a), entry(b, "r1")]);
  // A new search: new entries, the same notes and matches.
  const second = reuse([entry(a), entry(b, "r1")]);
  expect(second[0]).toBe(first[0]);
  expect(second[1]).toBe(first[1]);
  // `b` was edited (a new note object) and `a` matched a different part.
  const editedB = note("b", "edited");
  const third = reuse([entry(a, "r2"), entry(editedB, "r1")]);
  expect(third[0]).not.toBe(second[0]);
  expect(third[0]!.match?.ref).toBe("r2");
  expect(third[1]!.note).toBe(editedB);
  expect(third[1]).not.toBe(second[1]);
});

test("keeps the list's order, drops notes that left and does not remember them", () => {
  const reuse = entryReuse<ReturnType<typeof entry>>();
  const [a, b, c] = ["a", "b", "c"].map((id) => note(id));
  const first = reuse([entry(a!), entry(b!), entry(c!)]);
  const second = reuse([entry(c!), entry(a!)]);
  expect(second.map((item) => item.note.id)).toEqual(["c", "a"]);
  expect(second[0]).toBe(first[2]);
  expect(second[1]).toBe(first[0]);
  // `b` left the list, so coming back it is a new entry.
  const back = entry(b!);
  const third = reuse([back, entry(c!)]);
  expect(third[0]).toBe(back);
  expect(reuse([])).toEqual([]);
});
