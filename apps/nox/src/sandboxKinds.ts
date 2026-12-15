import { points } from "@itonox/core/extensions";
import { canvasDataKind } from "@itonox/canvas/dataKind";
import { markdownDataKind } from "@itonox/workspace/dataKind";
import { interactiveDataKind } from "@itonox/interactive/dataKind";

// The isolated frame needs the same search and preview functions, without editor views.
for (const kind of [canvasDataKind, markdownDataKind, interactiveDataKind])
  points.noteKinds.register({ ...kind, view: () => null });
