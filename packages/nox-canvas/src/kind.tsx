/** @jsxImportSource @solidjs/web */
import type { NoteKindSpec } from "@nox/core/notes";
import { lazy } from "solid-js";
import { canvasDataKind } from "./dataKind";

const Canvas = lazy(() => import("./Canvas"), { export: "Canvas" });

export const canvasKind: NoteKindSpec<"canvas"> = {
  ...canvasDataKind,
  view: (props) => <Canvas active={props.active} />,
};
