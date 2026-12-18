import type { Component } from "solid-js";
import { defineExtensionPoint } from "@itonox/core/extensions";

export const interactiveToolbar = defineExtensionPoint<Component<{ id: string }>>(
  "interactive.toolbar",
);
