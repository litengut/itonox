/** @jsxImportSource @solidjs/web */
import type { ComponentProps } from "@solidjs/web";
import { lazy, Loading } from "solid-js";
import type { NotePreview as NotePreviewComponent, NotePreviewCard as NotePreviewCardComponent } from "@nox/workspace/NotePreview";

// The previews reach the canvas code (Excalidraw), so they load when a note
// first renders one. Until then a preview shows what it wraps.
const NotePreview = lazy(() => import("@nox/workspace/NotePreview"), {
  export: "NotePreview",
});
const NotePreviewCard = lazy(() => import("@nox/workspace/NotePreview"), {
  export: "NotePreviewCard",
});

export const lazyNotePreviews = {
  NotePreview: (props: ComponentProps<typeof NotePreviewComponent>) => (
    <Loading fallback={props.children}>
      <NotePreview {...props} />
    </Loading>
  ),
  NotePreviewCard: (props: ComponentProps<typeof NotePreviewCardComponent>) => (
    <Loading fallback={null}>
      <NotePreviewCard {...props} />
    </Loading>
  ),
};
