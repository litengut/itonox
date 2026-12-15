import type { MenuId, MenuItemSpec } from "./types";

/** Items of a menu whose `when` holds, sorted by group then order. */
export function menuItems(
  menu: MenuId,
  items: readonly MenuItemSpec[],
  isTrue: (when?: string) => boolean,
): MenuItemSpec[] {
  return items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.menu === menu && isTrue(item.when))
    .sort(
      (a, b) =>
        (a.item.group ?? "").localeCompare(b.item.group ?? "") ||
        (a.item.order ?? 0) - (b.item.order ?? 0) ||
        a.index - b.index,
    )
    .map(({ item }) => item);
}
