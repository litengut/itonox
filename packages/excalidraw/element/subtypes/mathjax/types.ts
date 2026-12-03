import { getShortcutKey } from "../../../shortcut";
import type { SubtypeRecord } from "../";

// Exports
export const getMathSubtypeRecord = () => mathSubtype;

// Use `getMathSubtype` so we don't have to export this
const mathSubtype: SubtypeRecord = {
  subtype: "math",
  parents: ["text"],
  // changeMathMode = 3-way toggle (Text only / Math only / Mixed)
  // No SubtypeButton action — no separate toolbar toggle
  actionNames: [
    "useTexTrue",
    "useTexFalse",
    "resetUseTex",
    "changeMathMode",
    "toggleRespectElements",
  ],
  disabledNames: ["changeFontFamily"],
  shortcutMap: {
    resetUseTex: [getShortcutKey("Shift+R")],
  },
  alwaysEnabledNames: ["useTexTrue", "useTexFalse"],
};
