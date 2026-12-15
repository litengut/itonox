import { createMemo, type Accessor } from "solid-js";
import { points } from "@itonox/core/extensions";
import {
  dispatchKey,
  evaluateWhen,
  eventToKeyCombo,
  keyLabelFor,
  resolveKeybindings,
  type CommandContext,
  type CommandService,
  type ContextReader,
  type KeybindingOverride,
} from "@itonox/core/commands";
import { readableError } from "@itonox/ui/errors";

/** Commands that leave the palette open when a key runs them. */
const keepsPalette = new Set([
  "workbench.palette",
  "sidebar.toggleCompact",
  "sidebar.toggleCollapsed",
]);

export type CommandServiceOptions = {
  overrides: Accessor<KeybindingOverride[]>;
  syncing: Accessor<boolean>;
  setPaletteOpen: (open: boolean) => void;
  showMessage: (text: string) => void;
};

/**
 * The `CommandService`: commands, context keys and keybindings are all
 * contributions (`points.commands`, `points.contextKeys`, `points.keybindings`);
 * this reads them. `installKeys` adds the one keydown listener.
 */
export function createCommandService(options: CommandServiceOptions) {
  const contextKeys = createMemo(
    () => new Map(points.contextKeys.items().map((spec) => [spec.key as string, spec.value])),
  );
  const read: ContextReader = (key) => contextKeys().get(key)?.();
  const holds = (when?: string) => evaluateWhen(when, read);

  const bindings = createMemo(() =>
    resolveKeybindings([...points.keybindings.items()], options.overrides()),
  );

  async function execute(
    id: string,
    args?: unknown,
    ctx: CommandContext = { source: "api" },
  ): Promise<unknown> {
    const spec = points.commands.items().find((item) => item.id === id);
    if (!spec) {
      // A key bound to a command whose extension is off does nothing.
      if (ctx.source === "key") return undefined;
      throw new Error(`No command "${id}".`);
    }
    if (!holds(spec.when) || !holds(spec.enabled)) {
      // The agent (and API callers) must hear that nothing ran; keys and
      // menus just do nothing, as a disabled item does.
      if (ctx.source === "agent" || ctx.source === "api")
        throw new Error(`"${spec.title}" isn't available right now.`);
      return undefined;
    }
    if (ctx.source === "key" && !keepsPalette.has(id)) options.setPaletteOpen(false);
    return spec.run(args, ctx);
  }

  const service: CommandService = {
    all: points.commands.items,
    execute,
    isEnabled: (id) => {
      const spec = points.commands.items().find((item) => item.id === id);
      return !!spec && holds(spec.when) && holds(spec.enabled);
    },
    holds,
    bindings,
    keyLabel: (id) => keyLabelFor(id, [...bindings()]) ?? "",
  };

  /**
   * One keydown listener (capture phase, so it wins over Excalidraw and the
   * inputs): key → combo → binding whose `when` holds → command.
   */
  function installKeys(): () => void {
    function keydown(event: KeyboardEvent) {
      // AltGr is reported as Ctrl+Alt on Windows and Linux; it types characters.
      if (event.isComposing || event.getModifierState("AltGraph")) return;
      // Let the Shortcuts panel's "Record Keys" / rebind inputs capture any combo.
      if (document.querySelector('[data-recording-keys="true"]')) return;
      const combo = eventToKeyCombo(event);
      if (!combo) return;
      const hit = dispatchKey(combo, [...bindings()], holds);
      if (!hit) return;
      const allow = hit.allow ?? [];
      if (!allow.includes("modal") && read("modalOpen")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!allow.includes("syncing") && options.syncing()) return;
      if (event.repeat && !allow.includes("repeat")) return;
      execute(hit.command, hit.args, { source: "key", key: combo }).catch((error) =>
        options.showMessage(readableError(error)),
      );
    }
    window.addEventListener("keydown", keydown, true);
    return () => window.removeEventListener("keydown", keydown, true);
  }

  return { service, installKeys };
}
