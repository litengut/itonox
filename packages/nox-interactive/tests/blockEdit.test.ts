// @vitest-environment jsdom
import { expect, test, vi } from "vitest";
import { listenForBlockEdit } from "../src/renderer/blockEdit";

test.each(["MacIntel", "Win32"])("block clicks on %s", (platform) => {
  const host = document.createElement("div");
  const button = host.appendChild(document.createElement("button"));
  const edit = vi.fn();
  const activate = vi.fn();
  button.onclick = activate;
  let enabled = true;
  const dispose = listenForBlockEdit(host, edit, () => enabled, platform);
  const click = (options: MouseEventInit) => {
    for (const type of ["pointerdown", "mousedown", "click"])
      button.dispatchEvent(
        new MouseEvent(type, { bubbles: true, cancelable: true, ...options }),
      );
  };
  const modifier =
    platform === "MacIntel" ? { metaKey: true } : { ctrlKey: true };
  click({});
  expect(activate).toHaveBeenCalledTimes(1);
  click({ ...modifier, button: 2 });
  expect(edit).not.toHaveBeenCalled();
  activate.mockClear();
  click(modifier);
  expect(edit).toHaveBeenCalledTimes(1);
  expect(activate).not.toHaveBeenCalled();

  // Full-note sandboxes and disposed blocks leave controls alone.
  enabled = false;
  click(modifier);
  enabled = true;
  dispose();
  click(modifier);
  expect(activate).toHaveBeenCalledTimes(2);
  expect(edit).toHaveBeenCalledTimes(1);
});
