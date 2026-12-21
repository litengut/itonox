import { points } from "@nox/core/extensions";
import { canvasDataKind } from "@nox/canvas/dataKind";
import { markdownDataKind } from "@nox/workspace/dataKind";
import { interactiveDataKind } from "@nox/interactive/dataKind";

// The isolated frame needs the same search and preview functions, without editor views.
for (const kind of [canvasDataKind, markdownDataKind, interactiveDataKind])
  points.noteKinds.register({ ...kind, view: () => null });
