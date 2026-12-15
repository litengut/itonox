/** @jsxImportSource @solidjs/web */
import type { NoteKindSpec } from "@itonox/core/notes";
import { Canvas } from "./Canvas";
import { canvasDataKind } from "./dataKind";

export const canvasKind: NoteKindSpec<"canvas"> = {
  ...canvasDataKind,
  view: (props) => <Canvas active={props.active} />,
};
