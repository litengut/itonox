/**
 * The globals every interactive note sees, loaded as one lazy chunk the first
 * time an interactive note opens (see sandbox.tsx). Everything here is the
 * app's own module instance: one Solid runtime, one ui-sdk, one theme.
 *
 * Documented for Claude in docs/interactive-sdk.md; keep the two in sync.
 */
import * as Web from "@solidjs/web";
import * as Solid from "solid-js";
import * as UI from "@ui-sdk/solid";
import * as dateFns from "date-fns";
import { icons } from "lucide";
import { Button, buttonClass } from "@nox/ui/Button";
import { cn } from "@nox/ui/cn";
import { Segmented, Switch, ToggleRow } from "@nox/ui/Controls";
import { createDragDrop, Draggable, DropZone } from "@nox/ui/DragDrop";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@nox/ui/Dialog";
import { Icon } from "@nox/ui/Icon";
import { Kbd } from "@nox/ui/Kbd";
import { Markdown, markdownToHtml } from "@nox/ui/Markdown";
import {
  Menu,
  MenuContent,
  MenuContextTrigger,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from "@nox/ui/Menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@nox/ui/Popover";
import { OptionCards } from "@nox/ui/OptionCards";
import { Select } from "@nox/ui/Select";
import * as styles from "@nox/ui/styles";

import { NotePreview, NotePreviewCard } from "./previews";
export { provideNotePreview } from "./previews";

/** Solid's public API, without its internal `$`-prefixed and DEV exports. */
const solid = Object.fromEntries(
  Object.entries(Solid).filter(
    ([name]) => /^[A-Za-z]/.test(name) && name !== "DEV",
  ),
);

/** The app's styled components (see docs/interactive-sdk.md). */
const Kit = Object.freeze({
  Button,
  buttonClass,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Menu,
  MenuContent,
  MenuContextTrigger,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Markdown,
  markdownToHtml,
  NotePreview,
  NotePreviewCard,
  createDragDrop,
  Draggable,
  DropZone,
  Kbd,
  Select,
  OptionCards,
  Switch,
  ToggleRow,
  Segmented,
  styles,
});

/** What the compiled JSX helpers resolve against (`__web`). */
export const web: Record<string, unknown> = Object.freeze({ ...solid, ...Web });

/** Globals shared by every note. Per-note ones are added in sandbox.tsx. */
export const shared: Record<string, unknown> = Object.freeze({
  ...solid,
  Portal: Web.Portal,
  Dynamic: Web.Dynamic,
  Solid,
  Web,
  UI,
  Kit,
  Icons: icons,
  Icon,
  cn,
  lib: Object.freeze({ dateFns }),
});

/** Globals each note gets its own copy of (see sandbox.tsx). */
export const perNote = [
  "nox",
  // The SDK's name before Nox was renamed; existing notes still call it.
  "itonox",
  "properties",
  "setProperty",
  "console",
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval",
  "requestAnimationFrame",
  "cancelAnimationFrame",
] as const;

/** Every global name, sent to the compiler. */
export const globalNames = [...Object.keys(shared), ...perNote];
