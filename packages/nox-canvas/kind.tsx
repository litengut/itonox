/** @jsxImportSource @solidjs/web */
import type { NoteKindSpec } from "@nox/core/notes";
import { Canvas } from "./Canvas";
import { canvasDataKind } from "./dataKind";

export const canvasKind: NoteKindSpec<"canvas"> = {
  ...canvasDataKind,
  view: (props) => <Canvas active={props.active} />,
};
