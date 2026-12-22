import { expect, test } from "vitest";
import { isCardBodyClick } from "./cardClick";

function card() {
  const root = document.createElement("article");
  root.innerHTML = `<h2>Title</h2><button>Tag</button><div role="menu"><span>Item</span></div>`;
  document.body.append(root);
  return root;
}

test("clicks on the card body open the note", () => {
  const root = card();
  expect(isCardBodyClick({ target: root.querySelector("h2"), currentTarget: root })).toBe(true);
});

test("clicks on controls and popups inside the card do not", () => {
  const root = card();
  expect(isCardBodyClick({ target: root.querySelector("button"), currentTarget: root })).toBe(false);
  expect(isCardBodyClick({ target: root.querySelector("span"), currentTarget: root })).toBe(false);
});

test("clicks outside the card do not", () => {
  const root = card();
  expect(isCardBodyClick({ target: document.body, currentTarget: root })).toBe(false);
});
