import { createMemo, type Accessor } from "solid-js";
import { points } from "@itonox/core/extensions";
import {
  candidatesFor,
  eventToKeyCombo,
  keyLabelFor,
  resolveKeybindings,
  type CommandContext,
  type CommandService,
  type ContextReader,
  type KeybindingOverride,
  type WhenEvaluator,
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
  evaluateWhen: WhenEvaluator;
};

/**
 * The `CommandService`: commands, context keys and keybindings are all
 * contributions (`points.commands`, `points.contextKeys`, `points.keybindings`);
 * this reads them. `installKeys` adds the one keydown listener.
 */
export function createCommandService(options: CommandServiceOptions) {
  // Read directly from the signal so newly contributed context keys are visible
  // immediately without waiting for a memo flush.
  const read: ContextReader = (key) =>
    points.contextKeys.items().find((spec) => (spec.key as string) === key)?.value();
  const holds = (when?: string) => options.evaluateWhen(when, read);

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
    const parsedArgs = spec.args ? spec.args.parse(args ?? {}) : args;
    if (ctx.source === "key" && !keepsPalette.has(id)) options.setPaletteOpen(false);
    return spec.run(parsedArgs, ctx);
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
   * inputs): key → combo → first runnable binding whose `when` and target
   * command hold → execute.
   */
  function installKeys(): () => void {
    function keydown(event: KeyboardEvent) {
      // AltGr is reported as Ctrl+Alt on Windows and Linux; it types characters.
      if (event.isComposing || event.getModifierState("AltGraph")) return;
      // Let the Shortcuts panel's "Record Keys" / rebind inputs capture any combo.
      if (document.querySelector('[data-recording-keys="true"]')) return;
      const combo = eventToKeyCombo(event);
      if (!combo) return;
      const modalOpen = !!read("modalOpen");
      const commands = points.commands.items();
      const hit = candidatesFor(combo, [...bindings()]).find((binding) => {
        if (!holds(binding.when)) return false;
        const allow = binding.allow ?? [];
        if (modalOpen && !allow.includes("modal")) return false;
        const spec = commands.find((item) => item.id === binding.command);
        return !!spec && holds(spec.when) && holds(spec.enabled);
      });
      if (!hit) return;
      const allow = hit.allow ?? [];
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
