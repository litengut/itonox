/// <reference path="../../../docs/markdown.d.ts" />
// Explicit imports bundle only the published guides. Tool input never forms
// a file path, and the installed app needs no source checkout.
import help from "../../../docs/README.md" with { type: "text" };
import assistant from "../../../docs/assistant.md" with { type: "text" };
import canvas from "../../../docs/canvas.md" with { type: "text" };
import components from "../../../docs/component-library.md" with { type: "text" };
import interactiveNotes from "../../../docs/interactive-notes.md" with { type: "text" };
import sdk from "../../../docs/interactive-sdk.md" with { type: "text" };
import markdown from "../../../docs/markdown.md" with { type: "text" };
import properties from "../../../docs/properties.md" with { type: "text" };
import previews from "../../../docs/property-previews.md" with { type: "text" };
import publishing from "../../../docs/publishing.md" with { type: "text" };
import shortcuts from "../../../docs/shortcuts.md" with { type: "text" };
import blocks from "../../../docs/solid-blocks.md" with { type: "text" };
import sync from "../../../docs/sync.md" with { type: "text" };
import templates from "../../../docs/templates.md" with { type: "text" };
import workspace from "../../../docs/workspace.md" with { type: "text" };

export const handbook = new Map([
  ["help", help],
  ["assistant", assistant],
  ["canvas", canvas],
  ["component-library", components],
  ["interactive-notes", interactiveNotes],
  ["interactive-sdk", sdk],
  ["markdown", markdown],
  ["properties", properties],
  ["property-previews", previews],
  ["publishing", publishing],
  ["shortcuts", shortcuts],
  ["solid-blocks", blocks],
  ["sync", sync],
  ["templates", templates],
  ["workspace", workspace],
]);

