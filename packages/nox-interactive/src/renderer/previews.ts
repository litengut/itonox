import type { JSX } from "@solidjs/web";
import type { Component } from "solid-js";

/**
 * The note previews interactive notes can use. They live apart from the globals
 * so the app window can provide them without loading the globals (and the whole
 * UI kit they gather) at startup.
 */
type NotePreviewCardProps = {
  noteId: string;
  class?: string;
  onOpen?: () => void;
};
type NotePreviewProps = {
  noteId: string;
  children: JSX.Element;
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  delay?: number;
  closeDelay?: number;
  disabled?: boolean;
  class?: string;
  contentClass?: string;
};
type PreviewComponents = {
  NotePreview: Component<NotePreviewProps>;
  NotePreviewCard: Component<NotePreviewCardProps>;
};
let previews: PreviewComponents | undefined;
/** The shell provides its note previews (they depend on canvas code that depends on this package). */
export function provideNotePreview(components: PreviewComponents) {
  previews = components;
}
export const NotePreview: Component<NotePreviewProps> = (props) => previews!.NotePreview(props);
export const NotePreviewCard: Component<NotePreviewCardProps> = (props) =>
  previews!.NotePreviewCard(props);
