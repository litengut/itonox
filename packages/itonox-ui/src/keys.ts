/**
 * Who owns a key press.
 *
 * A key belongs to the innermost thing that handles it: a text field or
 * inline editor first, then an open popup or dialog, then the page, then the
 * app. Whatever acts on a key claims it with `event.preventDefault()`, and
 * outer handlers leave claimed keys alone.
 *
 * ui-sdk popups (menus, selects, popovers, dialogs) close on Escape without
 * claiming it, and they may already be gone from the page by the time a
 * window listener runs. So an Escape that arrives while a popup or dialog is
 * open is noted here, before anything handles it, and counts as claimed.
 */

/** Open top-layer popups and modal dialogs. */
const openLayers = ':popover-open, :modal, [role="dialog"][aria-modal="true"]';

const escapesForLayers = new WeakSet<Event>();

if (typeof window !== "undefined") {
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape" && document.querySelector(openLayers))
        escapesForLayers.add(event);
    },
    true,
  );
}

/**
 * True when this Escape is still free for a page- or app-level action
 * (closing Settings, leaving the Library): nothing inside handled it, no
 * popup or dialog was open to take it, and it isn't ending an IME composition.
 */
export function isUnclaimedEscape(event: KeyboardEvent) {
  return (
    event.key === "Escape" &&
    !event.defaultPrevented &&
    !event.isComposing &&
    !escapesForLayers.has(event)
  );
}
