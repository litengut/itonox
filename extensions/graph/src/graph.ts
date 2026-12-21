import { noteTitle, type Note } from "@itonox/core/notes";
import { buildLinkIndex, titleKey } from "./links";

export type GraphNode = {
  /** A note id, or `unresolved:<title>` for a link to a missing note. */
  id: string;
  label: string;
  kind: string;
  unresolved: boolean;
  /** Number of links to and from it. */
  degree: number;
};

export type GraphEdge = { source: string; target: string };

export type GraphData = { nodes: GraphNode[]; edges: GraphEdge[] };

export type GraphOptions = {
  /** Show notes with no links. */
  orphans: boolean;
  /** Show links to notes that don't exist as their own nodes. */
  unresolved: boolean;
};

const unresolvedId = (title: string) => `unresolved:${titleKey(title)}`;

/** The notes and the links between them, as nodes and (undirected, de-duplicated) edges. */
export function buildGraph(
  notes: readonly Note[],
  options: GraphOptions,
): GraphData {
  const index = buildLinkIndex(notes);
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  const connect = (a: string, b: string) => {
    const key = a < b ? `${a}\n${b}` : `${b}\n${a}`;
    if (edges.has(key)) return;
    edges.set(key, { source: a, target: b });
    nodes.get(a)!.degree++;
    nodes.get(b)!.degree++;
  };

  for (const note of notes) {
    nodes.set(note.id, {
      id: note.id,
      label: noteTitle(note) || "Untitled",
      kind: String(note.properties.kind ?? ""),
      unresolved: false,
      degree: 0,
    });
  }
  for (const [source, targets] of index.outgoing) {
    for (const target of targets) connect(source, target);
  }
  if (options.unresolved) {
    for (const [source, titles] of index.unresolved) {
      for (const title of titles) {
        const id = unresolvedId(title);
        if (!nodes.has(id))
          nodes.set(id, {
            id,
            label: title,
            kind: "",
            unresolved: true,
            degree: 0,
          });
        connect(source, id);
      }
    }
  }
  const shown = [...nodes.values()].filter(
    (node) => options.orphans || node.degree > 0,
  );
  return { nodes: shown, edges: [...edges.values()] };
}

/** A string that changes only when the graph's shape does (not on every keystroke). */
export function graphShape(data: GraphData): string {
  return (
    data.nodes.map((node) => node.id + node.label).join("|") +
    "#" +
    data.edges.map((edge) => edge.source + edge.target).join("|")
  );
}
