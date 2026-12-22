import { createSignal, untrack, type Accessor, type Setter } from "solid-js";
import type { CoreServices } from "@nox/core/extensions";
import type { SolidFence } from "@nox/interactive/blocks/fence";
import type { PropertySource } from "@nox/interactive/properties";

/** What the editor does for a block's toolbar. */
export type BlockActions = {
  /** Show the block's code in the editor, with the cursor at `line` (1-based, in the block). */
  edit: (key: string, line?: number) => void;
  copy: (key: string) => void;
  duplicate: (key: string) => void;
  remove: (key: string) => void;
};

export type BlockError = { line?: number; message: string };

export type Host = {
  key: string;
  el: HTMLDivElement;
  dispose: () => void;
  docSource: Accessor<string>;
  setDocSource: Setter<string>;
  runSource: Accessor<string>;
  setRunSource: Setter<string>;
  /** Set once the block was near the viewport: it compiles and mounts from then on. */
  visible: Accessor<boolean>;
  setVisible: Setter<boolean>;
  reload: Accessor<number>;
  setReload: Setter<number>;
  editing: Accessor<boolean>;
  setEditing: Setter<boolean>;
  inline: boolean;
  width: number;
  slot?: HTMLElement;
  height: number;
};

/** What a block's view gets (see BlockView.tsx). */
export type BlockViewProps = {
  services: CoreServices;
  noteId: string;
  host: Host;
  properties: PropertySource;
  actions: BlockActions;
  run: () => void;
  onWidth: (width: number) => void;
  onError: (error: BlockError | null) => void;
};

export const minHeight = 30;

/** `parent.moveBefore` keeps an iframe's document (and state) when it moves. */
function moveInto(parent: HTMLElement, child: HTMLElement) {
  if (child.parentElement === parent) return;
  const move = (
    parent as HTMLElement & {
      moveBefore?: (node: Node, before: Node | null) => void;
    }
  ).moveBefore;
  if (move && child.isConnected && parent.isConnected) {
    try {
      move.call(parent, child, null);
      return;
    } catch {}
  }
  parent.appendChild(child);
}

/**
 * The running `solid` blocks of one Markdown note. Each block gets its own
 * sandbox, kept by block key: editing the Markdown around a block, or
 * switching between Live, Source and Preview, never restarts it. Blocks live
 * in an overlay layer over the editor (or the preview) and are positioned
 * over placeholder slots, so the editor redrawing its lines can't reload them.
 */
export class BlockManager {
  readonly hosts = new Map<string, Host>();
  private errors = new Map<string, BlockError>();
  private resize = new ResizeObserver((entries) => {
    let changed = false;
    for (const entry of entries) {
      const host = [...this.hosts.values()].find(
        (item) => item.el === entry.target,
      );
      if (!host || host.el.style.display === "none") continue;
      const height = Math.max(minHeight, Math.ceil(host.el.offsetHeight));
      if (height === host.height) continue;
      host.height = height;
      changed = true;
      if (host.slot) host.slot.style.height = `${height}px`;
    }
    if (changed) this.options.onHeight();
  });

  constructor(
    private options: {
      services: CoreServices;
      noteId: string;
      properties: PropertySource;
      actions: BlockActions;
      /** A block changed height: lay the blocks out again. */
      onHeight: () => void;
      /** Compile errors changed: show them at their lines. */
      onErrors: (errors: ReadonlyMap<string, BlockError>) => void;
      /** Renders a block into its element (BlockView.tsx; tests use a stub). */
      mount: (host: Host, view: BlockViewProps) => () => void;
    },
  ) {}

  widthOf(key: string) {
    return this.hosts.get(key)?.width ?? 240;
  }

  heightOf(key: string) {
    return this.hosts.get(key)?.height ?? minHeight;
  }

  /**
   * Matches the hosts to the note's blocks. A block runs its code as written,
   * except the one being edited: it keeps running its last code until the
   * user runs it (Cmd/Ctrl+Enter) or leaves it.
   */
  sync(fences: readonly SolidFence[], editing?: string) {
    const keys = new Set<string>();
    for (const fence of fences) {
      keys.add(fence.key);
      let host = this.hosts.get(fence.key);
      if (host && host.inline !== !!fence.inline) {
        host.dispose();
        host = undefined;
      }
      if (!host) host = this.create(fence.key, fence.source, !!fence.inline);
      host.setDocSource(fence.source);
      host.setEditing(fence.key === editing);
      if (fence.key !== editing) host.setRunSource(fence.source);
    }
    for (const [key, host] of this.hosts)
      if (!keys.has(key)) {
        host.dispose();
        this.hosts.delete(key);
        this.setError(key, null);
      }
  }

  /** Runs the block's current code, or runs it again when unchanged. */
  run(key: string) {
    const host = this.hosts.get(key);
    if (!host) return;
    const source = untrack(host.docSource);
    if (untrack(host.runSource) === source)
      host.setReload((value) => value + 1);
    else host.setRunSource(source);
  }

  /**
   * Places the blocks whose slots are in `root` over those slots, inside
   * `layer`, and hides the blocks of `layer` without a slot.
   */
  layout(root: HTMLElement, layer: HTMLElement) {
    // A note without blocks has nothing to place (and nothing to hide).
    if (!this.hosts.size) return;
    const base = layer.getBoundingClientRect();
    const placed: [Host, DOMRect][] = [];
    for (const slot of root.querySelectorAll<HTMLElement>(
      "[data-solid-slot]",
    )) {
      const host = this.hosts.get(slot.dataset.solidSlot!);
      if (!host || placed.some(([item]) => item === host)) continue;
      host.slot = slot;
      if (host.inline) slot.style.width = `${host.width}px`;
      placed.push([host, slot.getBoundingClientRect()]);
      if (slot.style.height !== `${host.height}px`)
        slot.style.height = `${host.height}px`;
    }
    // Blocks start compiling and mounting once they come near the viewport.
    const margin = window.innerHeight;
    for (const [host, rect] of placed) {
      moveInto(layer, host.el);
      host.el.style.display = "";
      host.el.style.transform = `translate(${rect.left - base.left}px, ${
        rect.top - base.top
      }px)`;
      host.el.style.width = `${rect.width}px`;
      if (rect.bottom > -margin && rect.top < window.innerHeight + margin)
        host.setVisible(true);
    }
    for (const host of this.hosts.values())
      if (
        host.el.parentElement === layer &&
        !placed.some(([item]) => item === host)
      )
        host.el.style.display = "none";
  }

  /** Hides every block in `layer` (its surface is hidden or has no slots). */
  hide(layer: HTMLElement) {
    for (const host of this.hosts.values())
      if (host.el.parentElement === layer) host.el.style.display = "none";
  }

  dispose() {
    this.resize.disconnect();
    for (const host of this.hosts.values()) host.dispose();
    this.hosts.clear();
  }

  private setError(key: string, error: BlockError | null) {
    const previous = this.errors.get(key);
    if (
      error
        ? previous?.line === error.line && previous?.message === error.message
        : !previous
    )
      return;
    if (error) this.errors.set(key, error);
    else this.errors.delete(key);
    this.options.onErrors(new Map(this.errors));
  }

  private create(key: string, source: string, inline: boolean) {
    const el = document.createElement("div");
    el.className = "pointer-events-auto absolute left-0 top-0";
    el.style.display = "none";
    el.dataset.solidBlock = key;
    const [docSource, setDocSource] = createSignal(source);
    const [runSource, setRunSource] = createSignal(source);
    const [visible, setVisible] = createSignal(false);
    const [reload, setReload] = createSignal(0);
    const [editing, setEditing] = createSignal(false);
    const host: Host = {
      key,
      el,
      dispose: () => {},
      docSource,
      setDocSource,
      runSource,
      setRunSource,
      visible,
      setVisible,
      reload,
      setReload,
      editing,
      setEditing,
      inline,
      width: 240,
      height: minHeight,
    };
    const dispose = this.options.mount(host, {
      services: this.options.services,
      noteId: this.options.noteId,
      host,
      properties: this.options.properties,
      actions: this.options.actions,
      run: () => this.run(key),
      onWidth: (width) => {
        if (
          !inline ||
          !Number.isFinite(width) ||
          width <= 0 ||
          width === host.width
        )
          return;
        host.width = width;
        if (host.slot) host.slot.style.width = `${width}px`;
        this.options.onHeight();
      },
      onError: (error) => this.setError(key, error),
    });
    host.dispose = () => {
      this.resize.unobserve(el);
      dispose();
      el.remove();
    };
    this.hosts.set(key, host);
    this.resize.observe(el);
    return host;
  }
}
