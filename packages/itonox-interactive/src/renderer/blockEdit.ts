// The sandbox and its surrounding toolbar live in separate documents. Capture
// the gesture in both so a modified click edits instead of activating a control.
export function listenForBlockEdit(
  target: EventTarget,
  edit: () => void,
  enabled: () => boolean = () => true,
  platform = navigator.platform,
) {
  const modifier = /Mac|iPhone|iPad/.test(platform) ? "metaKey" : "ctrlKey";
  const events = ["pointerdown", "mousedown", "click"] as const;
  const handle = (event: Event) => {
    if (!(event instanceof MouseEvent)) return;
    if (event.button !== 0 || !event[modifier] || !enabled()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === "pointerdown") edit();
  };
  for (const type of events) target.addEventListener(type, handle, true);
  return () => {
    for (const type of events) target.removeEventListener(type, handle, true);
  };
}
