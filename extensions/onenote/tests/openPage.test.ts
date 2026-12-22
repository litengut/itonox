import { expect, it } from "vitest";
import { resolvePage } from "../src/openPage";
import type { OneNoteLink } from "../src/link";

const guid = "12345678-9abc-4def-b012-3456789abcde";
const pages = [
  { id: "a", title: "Ä & B", link: { pageId: "{{" + guid + "},1}", sectionName: "Art" } as OneNoteLink },
  { id: "b", title: "Ä & B", link: { pageId: "other", sectionName: "Math" } as OneNoteLink },
];

it("opens the synced page by id even after a rename", () => {
  expect(resolvePage("nox-onenote://open?pageId=1-" + guid.toUpperCase() + "!5&title=Old", pages)).toBe("a");
});
it("resolves a unique title or section without guessing between duplicates", () => {
  const url = "nox-onenote://open?title=%C3%84+%26+B";
  expect(resolvePage(url, pages)).toBeUndefined();
  expect(resolvePage(url + "&section=Math", pages)).toBe("b");
  expect(resolvePage(url, pages.slice(0, 1))).toBe("a");
  expect(resolvePage(url.replace("open", "delete"), pages)).toBeUndefined();
});
