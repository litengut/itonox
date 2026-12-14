import { createSignal } from "solid-js";

/**
 * Opens the component library dialog (registered by the interactive
 * extension), on a component when `name` is given.
 */
const [libraryOpen, setLibraryOpen] = createSignal<{ name?: string } | null>(
  null,
);

export const componentLibraryRequest = libraryOpen;

export function openComponentLibrary(name?: string) {
  setLibraryOpen(name ? { name } : {});
}

export function closeComponentLibrary() {
  setLibraryOpen(null);
}
