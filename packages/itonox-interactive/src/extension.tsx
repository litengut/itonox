/** @jsxImportSource @solidjs/web */
import { Component } from "lucide";
import { defineExtension, points } from "@itonox/core/extensions";
import { interactiveCommands } from "./agentTools";
import { ComponentLibraryDialog } from "./components/ComponentLibrary";
import { provideComponentNotes } from "./components/library";
import "./augment";
import { interactiveKind } from "./kind";
import { componentLibraryRequest, openComponentLibrary } from "./components/open";

/**
 * Interactive notes and `solid` blocks use library components: interactive
 * notes marked as components. This hands the library the app's notes and adds
 * the component library dialog and its command.
 */
export const interactiveExtension = defineExtension({
  id: "interactive",
  name: "Component library",
  locked: true,
  description:
    "Reusable components for interactive notes and solid blocks, edited in the component library.",
  activate(ext) {
    ext.contribute(points.noteKinds, interactiveKind);
    ext.track(provideComponentNotes(ext.services.notes.all));
    ext.contribute(points.commands, {
      id: "interactive.componentLibrary",
      category: "Workspace",
      title: "Component library",
      icon: Component,
      run: () => openComponentLibrary(),
    });
    for (const command of interactiveCommands(ext.services))
      ext.contribute(points.commands, command);
    ext.contribute(points.dialogs, {
      component: ComponentLibraryDialog,
      open: () => !!componentLibraryRequest(),
    });
  },
});
