/**
 * Whether a click on a note card should open its note. Controls in the card
 * (tag badges, the add-tag field) handle their own clicks, and so do popups
 * opened from them: those render inside the card's DOM when the browser has a
 * top layer, or are portaled out of it (yet still bubble through React) when
 * it doesn't.
 */
export function isCardBodyClick(event: {
  target: EventTarget | null;
  currentTarget: Element;
}) {
  const { target, currentTarget } = event;
  return (
    target instanceof Element &&
    currentTarget.contains(target) &&
    !target.closest(
      'button, input, textarea, [popover], [role="menu"], [role="listbox"], [role="dialog"]',
    )
  );
}
