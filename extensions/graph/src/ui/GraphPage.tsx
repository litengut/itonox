/** @jsxImportSource @solidjs/web */
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from "d3-force";
import { Crosshair, Network, Search, X } from "lucide";
import { points, useServices } from "@nox/core/extensions";
import { readPreference, writePreference } from "@nox/core/preferences";
import { Button } from "@nox/ui/Button";
import { Icon } from "@nox/ui/Icon";
import { buildGraph, graphShape, type GraphNode } from "../graph";

type SimNode = GraphNode & SimulationNodeDatum;
type SimLink = SimulationLinkDatum<SimNode>;
type Camera = { x: number; y: number; k: number };

const optionsKey = "graph.options";
const kindHues = ["#8b5cf6", "#0ea5e9", "#f59e0b", "#10b981", "#f43f5e", "#ec4899", "#14b8a6"];
const minZoom = 0.05;
const maxZoom = 8;

const radius = (node: GraphNode) => 3.5 + Math.sqrt(node.degree) * 1.8;

function readOptions() {
  const raw = readPreference(optionsKey);
  const stored = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    orphans: stored.orphans !== false,
    unresolved: stored.unresolved === true,
  };
}

/** Obsidian-style graph of every note and the `[[links]]` between them. */
export function GraphPage(props: { active: boolean }) {
  const services = useServices();
  const initial = readOptions();
  const [orphans, setOrphans] = createSignal(initial.orphans);
  const [unresolved, setUnresolved] = createSignal(initial.unresolved);
  const [query, setQuery] = createSignal("");
  const [hovered, setHovered] = createSignal<SimNode>();

  createEffect(
    () => ({ orphans: orphans(), unresolved: unresolved() }),
    (options) => writePreference(optionsKey, options),
  );

  const data = createMemo(() =>
    buildGraph(services.notes.all(), { orphans: orphans(), unresolved: unresolved() }),
  );

  const kindLabels = createMemo(() => {
    const labels = new Map<string, string>();
    for (const spec of points.noteKinds.items()) labels.set(spec.kind, spec.label);
    return labels;
  });
  /** Kinds in the graph (other than Markdown) → their color. */
  const kindColors = createMemo(() => {
    const kinds = [...new Set(data().nodes.map((node) => node.kind))]
      .filter((kind) => kind && kind !== "markdown")
      .sort();
    return new Map(kinds.map((kind, i) => [kind, kindHues[i % kindHues.length]!]));
  });

  const matches = createMemo(() => {
    const text = query().trim().toLowerCase();
    if (!text) return undefined;
    return new Set(
      data()
        .nodes.filter((node) => node.label.toLowerCase().includes(text))
        .map((node) => node.id),
    );
  });

  let canvas!: HTMLCanvasElement;
  let host!: HTMLDivElement;
  let width = 0;
  let height = 0;
  let camera: Camera = { x: 0, y: 0, k: 1 };
  let fitted = false;
  let shape = "";
  let nodes: SimNode[] = [];
  let links: SimLink[] = [];
  let neighbors = new Map<string, Set<string>>();
  let colors = { fg: "#888", muted: "#888", line: "#8884", accent: "#3b82f6", surface: "#fff" };
  let frame = 0;

  const simulation: Simulation<SimNode, SimLink> = forceSimulation<SimNode, SimLink>()
    .force("charge", forceManyBody<SimNode>().strength(-90).distanceMax(600))
    .force(
      "link",
      forceLink<SimNode, SimLink>()
        .id((node) => node.id)
        .distance(48)
        .strength(0.5),
    )
    .force("collide", forceCollide<SimNode>((node) => radius(node) + 3))
    .force("x", forceX<SimNode>(0).strength(0.04))
    .force("y", forceY<SimNode>(0).strength(0.04))
    .force("center", forceCenter(0, 0))
    .alphaDecay(0.03)
    .stop();
  simulation.on("tick", () => draw());

  const readColors = () => {
    const style = getComputedStyle(canvas);
    const read = (name: string, fallback: string) =>
      style.getPropertyValue(name).trim() || fallback;
    colors = {
      fg: read("--surface-fg", colors.fg),
      muted: read("--fg-muted", colors.muted),
      line: read("--border", colors.line),
      accent: read("--accent", colors.accent),
      surface: read("--surface", colors.surface),
    };
  };

  const draw = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      paint();
    });
  };

  function paint() {
    const ctx = canvas?.getContext("2d");
    if (!ctx || !width || !height) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.translate(camera.x, camera.y);
    ctx.scale(camera.k, camera.k);

    const focus = hovered();
    const near = focus ? neighbors.get(focus.id) : undefined;
    const found = matches();
    const lit = (node: SimNode) =>
      focus ? node === focus || !!near?.has(node.id) : found ? found.has(node.id) : true;

    // Links
    ctx.lineWidth = 1 / Math.max(camera.k, 0.5);
    for (const link of links) {
      const a = link.source as SimNode;
      const b = link.target as SimNode;
      const active = focus && (a === focus || b === focus);
      ctx.globalAlpha = active ? 0.9 : focus || found ? 0.12 : 0.55;
      ctx.strokeStyle = active ? colors.accent : colors.line;
      ctx.beginPath();
      ctx.moveTo(a.x!, a.y!);
      ctx.lineTo(b.x!, b.y!);
      ctx.stroke();
    }

    // Nodes
    for (const node of nodes) {
      const r = radius(node);
      ctx.globalAlpha = lit(node) ? 1 : 0.18;
      ctx.beginPath();
      ctx.arc(node.x!, node.y!, r, 0, Math.PI * 2);
      if (node.unresolved) {
        ctx.lineWidth = 1.2 / Math.max(camera.k, 0.5);
        ctx.strokeStyle = colors.muted;
        ctx.stroke();
        continue;
      }
      ctx.fillStyle =
        node === focus || (found?.has(node.id) && !focus)
          ? colors.accent
          : (kindColors().get(node.kind) ?? colors.muted);
      ctx.fill();
    }

    // Labels: constant on-screen size, fading in as you zoom closer.
    const zoomAlpha = Math.min(1, Math.max(0, (camera.k - 0.55) / 0.5));
    ctx.font = `${12 / camera.k}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (const node of nodes) {
      const emphasized = node === focus || !!near?.has(node.id) || !!found?.has(node.id);
      const alpha = emphasized ? 1 : focus || found ? zoomAlpha * 0.25 : zoomAlpha;
      if (alpha <= 0.02) continue;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = node === focus ? colors.fg : colors.muted;
      const label = node.label.length > 40 ? node.label.slice(0, 39) + "…" : node.label;
      ctx.fillText(label, node.x!, node.y! + radius(node) + 3 / camera.k);
    }
    ctx.globalAlpha = 1;
  }

  /** Zooms and centers so every node fits. */
  function fit(animate = false) {
    if (!nodes.length || !width || !height) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const node of nodes) {
      minX = Math.min(minX, node.x!);
      minY = Math.min(minY, node.y!);
      maxX = Math.max(maxX, node.x!);
      maxY = Math.max(maxY, node.y!);
    }
    const pad = 60;
    const k = Math.min(
      2,
      Math.max(
        minZoom,
        Math.min((width - pad * 2) / (maxX - minX || 1), (height - pad * 2) / (maxY - minY || 1)),
      ),
    );
    const target = {
      k,
      x: width / 2 - ((minX + maxX) / 2) * k,
      y: height / 2 - ((minY + maxY) / 2) * k,
    };
    if (!animate) {
      camera = target;
      draw();
      return;
    }
    const start = { ...camera };
    const began = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / 300);
      const e = 1 - (1 - t) ** 3;
      camera = {
        k: start.k + (target.k - start.k) * e,
        x: start.x + (target.x - start.x) * e,
        y: start.y + (target.y - start.y) * e,
      };
      paint();
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // Feed the simulation: keep the positions of nodes that stay, and only
  // re-run the layout when the graph's shape changed (not on every keystroke).
  createEffect(data, (graph) => {
    const next = graphShape(graph);
    const old = new Map(nodes.map((node) => [node.id, node]));
    nodes = graph.nodes.map((node) => {
      const previous = old.get(node.id);
      return previous ? Object.assign(previous, node) : ({ ...node } as SimNode);
    });
    const byId = new Map(nodes.map((node) => [node.id, node]));
    links = graph.edges
      .filter((edge) => byId.has(edge.source) && byId.has(edge.target))
      .map((edge) => ({ source: edge.source, target: edge.target }));
    neighbors = new Map();
    for (const edge of links) {
      const a = edge.source as string;
      const b = edge.target as string;
      if (!neighbors.has(a)) neighbors.set(a, new Set());
      if (!neighbors.has(b)) neighbors.set(b, new Set());
      neighbors.get(a)!.add(b);
      neighbors.get(b)!.add(a);
    }
    // New nodes start next to a linked node, so they don't fly in from afar.
    for (const node of nodes) {
      if (node.x !== undefined) continue;
      const friend = [...(neighbors.get(node.id) ?? [])]
        .map((id) => byId.get(id))
        .find((other) => other?.x !== undefined);
      if (friend) {
        node.x = friend.x! + (Math.random() - 0.5) * 30;
        node.y = friend.y! + (Math.random() - 0.5) * 30;
      }
    }
    simulation.nodes(nodes);
    simulation.force<ReturnType<typeof forceLink<SimNode, SimLink>>>("link")!.links(links);
    if (hovered() && !byId.has(hovered()!.id)) setHovered(undefined);

    if (next === shape) {
      draw();
      return;
    }
    const first = !shape;
    shape = next;
    if (first) {
      // Lay out up front so the graph opens settled and framed.
      simulation.alpha(1);
      for (let i = 0; i < Math.min(300, 30 + 40000 / Math.max(1, nodes.length)); i++)
        simulation.tick();
      simulation.alpha(0.1);
    } else {
      simulation.alpha(Math.max(simulation.alpha(), 0.4));
    }
    if (props.active) simulation.restart();
    if (!fitted && width) {
      fitted = true;
      fit();
    }
    draw();
  });

  // Pause the layout while another tab is showing.
  createEffect(
    () => props.active,
    (active) => {
      if (!active) {
        simulation.stop();
        return;
      }
      readColors();
      if (simulation.alpha() > simulation.alphaMin()) simulation.restart();
      draw();
    },
  );

  createEffect(
    () => services.ui.appearance(),
    () => {
      if (!canvas) return;
      // Theme classes apply on the next frame.
      requestAnimationFrame(() => {
        readColors();
        draw();
      });
    },
  );

  createEffect(
    () => ({ hovered: hovered(), matches: matches(), kinds: kindColors() }),
    () => draw(),
  );

  // --------------------------------------------------------------- input
  const toWorld = (clientX: number, clientY: number) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left - camera.x) / camera.k,
      y: (clientY - rect.top - camera.y) / camera.k,
    };
  };
  const nodeAt = (clientX: number, clientY: number) => {
    const point = toWorld(clientX, clientY);
    let best: SimNode | undefined;
    let bestDistance = Infinity;
    const slop = 4 / camera.k;
    for (const node of nodes) {
      const distance = Math.hypot(node.x! - point.x, node.y! - point.y);
      if (distance <= radius(node) + slop && distance < bestDistance) {
        best = node;
        bestDistance = distance;
      }
    }
    return best;
  };

  type Drag =
    | { type: "pan"; startX: number; startY: number; camera: Camera; moved: boolean }
    | { type: "node"; node: SimNode; startX: number; startY: number; moved: boolean };
  let drag: Drag | undefined;

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    const node = nodeAt(event.clientX, event.clientY);
    if (node) {
      drag = { type: "node", node, startX: event.clientX, startY: event.clientY, moved: false };
      node.fx = node.x;
      node.fy = node.y;
    } else {
      drag = {
        type: "pan",
        startX: event.clientX,
        startY: event.clientY,
        camera: { ...camera },
        moved: false,
      };
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!drag) {
      const node = nodeAt(event.clientX, event.clientY);
      if (node !== hovered()) setHovered(node);
      canvas.style.cursor = node && !node.unresolved ? "pointer" : "default";
      return;
    }
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    if (drag.type === "pan") {
      drag.moved = true;
      camera = { ...drag.camera, x: drag.camera.x + dx, y: drag.camera.y + dy };
      canvas.style.cursor = "grabbing";
      draw();
      return;
    }
    if (!drag.moved) {
      drag.moved = true;
      setHovered(drag.node);
      simulation.alphaTarget(0.3).restart();
    }
    const point = toWorld(event.clientX, event.clientY);
    drag.node.fx = point.x;
    drag.node.fy = point.y;
  };

  const onPointerUp = (event: PointerEvent) => {
    const current = drag;
    drag = undefined;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    canvas.style.cursor = "default";
    if (current?.type !== "node") return;
    current.node.fx = null;
    current.node.fy = null;
    simulation.alphaTarget(0);
    if (!current.moved && !current.node.unresolved) services.spaces.open({ type: "note", id: current.node.id });
  };

  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    const scale = event.deltaMode === 1 ? 20 : 1;
    // Trackpad pinches come as wheel events with ctrlKey and small deltas.
    const factor = Math.exp(-event.deltaY * scale * (event.ctrlKey ? 0.01 : 0.0015));
    const k = Math.min(maxZoom, Math.max(minZoom, camera.k * factor));
    camera = {
      k,
      x: px - ((px - camera.x) / camera.k) * k,
      y: py - ((py - camera.y) / camera.k) * k,
    };
    draw();
  };

  onSettled(() => {
    readColors();
    const resize = () => {
      const rect = host.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dpr = window.devicePixelRatio || 1;
      // Keep the graph's center where it was.
      if (width && height) {
        camera = {
          ...camera,
          x: camera.x + (rect.width - width) / 2,
          y: camera.y + (rect.height - height) / 2,
        };
      }
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      if (!fitted && nodes.length) {
        fitted = true;
        fit();
      }
      paint();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      observer.disconnect();
      canvas.removeEventListener("wheel", onWheel);
      simulation.stop();
      cancelAnimationFrame(frame);
    };
  });

  const linkCount = () => data().edges.length;
  const noteCount = () => data().nodes.filter((node) => !node.unresolved).length;

  return (
    <section class="relative flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-surface text-surface-fg">
      <header class="box-border flex min-h-[46px] flex-none flex-wrap items-center gap-2.5 border-b border-border py-2 pr-3.5 pl-5">
        <Icon icon={Network} size={15} />
        <span class="text-[13.5px] font-semibold">Graph</span>
        <span class="text-[12px] text-fg-muted tabular-nums">
          {noteCount()} {noteCount() === 1 ? "note" : "notes"} · {linkCount()}{" "}
          {linkCount() === 1 ? "link" : "links"}
        </span>
        <label class="ml-auto flex h-7 w-56 min-w-36 items-center gap-1.5 rounded-sm bg-field px-2 text-[12.5px] focus-within:ring-1 focus-within:ring-accent">
          <Icon icon={Search} size={13} class="flex-none text-fg-muted" />
          <input
            class="min-w-0 flex-1 bg-transparent outline-none placeholder:text-fg-faint"
            placeholder="Find a note"
            value={query()}
            onInput={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setQuery("");
              if (event.key === "Enter") {
                const found = matches();
                const first = nodes.find((node) => found?.has(node.id) && !node.unresolved);
                if (first) services.spaces.open({ type: "note", id: first.id });
              }
            }}
          />
          <Show when={query()}>
            <button
              type="button"
              class="flex-none text-fg-muted hover:text-surface-fg"
              aria-label="Clear search"
              onClick={() => setQuery("")}
            >
              <Icon icon={X} size={12} />
            </button>
          </Show>
        </label>
        <Button
          size="sm"
          aria-pressed={orphans() ? "true" : "false"}
          title="Show notes without links"
          onClick={() => setOrphans((on) => !on)}
        >
          Orphans
        </Button>
        <Button
          size="sm"
          aria-pressed={unresolved() ? "true" : "false"}
          title="Show links to notes that don't exist yet"
          onClick={() => setUnresolved((on) => !on)}
        >
          Unresolved
        </Button>
        <Button
          size="icon-sm"
          title="Fit graph to view"
          aria-label="Fit graph to view"
          onClick={() => fit(true)}
        >
          <Icon icon={Crosshair} size={15} />
        </Button>
      </header>
      <div ref={host} class="relative min-h-0 flex-1">
        <canvas
          ref={canvas}
          class="absolute inset-0 block touch-none select-none"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onPointerLeave={() => {
            if (!drag) setHovered(undefined);
          }}
          onDblClick={(event) => {
            if (!nodeAt(event.clientX, event.clientY)) fit(true);
          }}
        />
        <Show when={data().nodes.length === 0}>
          <div class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-[13px] text-fg-muted">
            <Icon icon={Network} size={28} />
            <span>No linked notes yet. Type [[ in a note to link another one.</span>
          </div>
        </Show>
        <Show when={kindColors().size > 0}>
          <div class="pointer-events-none absolute bottom-3 left-4 flex flex-wrap gap-3 text-[11.5px] text-fg-muted">
            <span class="flex items-center gap-1.5">
              <span class="size-2 rounded-full bg-fg-muted" />
              {kindLabels().get("markdown") ?? "Markdown"}
            </span>
            <For each={[...kindColors()]}>
              {([kind, color]) => (
                <span class="flex items-center gap-1.5">
                  <span class="size-2 rounded-full" style={{ background: color }} />
                  {kindLabels().get(kind) ?? kind}
                </span>
              )}
            </For>
          </div>
        </Show>
      </div>
    </section>
  );
}
