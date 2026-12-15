/** @jsxImportSource @solidjs/web */
import type { NoteKindSpec } from "@itonox/core/notes";
import { InteractiveView } from "./renderer/InteractiveView";
import { interactiveDataKind } from "./dataKind";

export { parseInteractiveData } from "./dataKind";

export const interactiveKind: NoteKindSpec<"interactive"> = {
  ...interactiveDataKind,
  view: (props) => <InteractiveView active={props.active} />,
};
