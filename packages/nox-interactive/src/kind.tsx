/** @jsxImportSource @solidjs/web */
import type { NoteKindSpec } from "@nox/core/notes";
import { lazy, Loading } from "solid-js";
import { interactiveDataKind } from "./dataKind";

const InteractiveView = lazy(() => import("./renderer/InteractiveView"), {
  export: "InteractiveView",
});

export { parseInteractiveData } from "./dataKind";

export const interactiveKind: NoteKindSpec<"interactive"> = {
  ...interactiveDataKind,
  view: (props) => (
    <Loading fallback={null}>
      <InteractiveView active={props.active} />
    </Loading>
  ),
};
