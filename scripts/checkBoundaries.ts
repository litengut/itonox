// Keeps the package graph honest: `bun scripts/checkBoundaries.ts` (run by `bun run lint:nox`).
//
// Checks, with file:line messages:
//   1. every non-relative @nox/* and @excalidraw/* import is declared in the importing package's
//      package.json (tests may use devDependencies; production code needs dependencies/peerDependencies),
//   2. @nox imports in production code only go down the layer table below (PACKAGES.md §4),
//   3. the @nox import graph (non-test code) has no cycles,
//   4. extensions import other extensions only where listed in EXTENSION_LINKS,
//   5. packages/nox-* never import `electron`.
// Test files only take part in check 1 (they may import any package they declare as a devDependency).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const root = join(import.meta.dir, "..");

/**
 * The one layer table. A package may import only from a strictly lower layer (same layer is an
 * error too), so this order is also the dependency order. Keep PACKAGES.md §4 in step.
 */
const LAYERS: Record<string, number> = {
  "@nox/ui": 0,
  "@nox/core": 1,
  "@nox/library": 2,
  "@nox/property-types": 2,
  "@nox/ai": 2,
  "@nox/query": 3,
  "@nox/properties": 4,
  "@nox/interactive": 5,
  "@nox/canvas": 6,
  "@nox/workspace": 7,
  "@nox/sidebar": 7,
  "@nox/agent": 7,
  "@nox/ext-git": 7,
  "@nox/ext-graph": 7,
  "@nox/ext-pdf": 7,
  "@nox/ext-instagram": 8,
  "@nox/ext-map": 8,
  "@nox/ext-publishing": 8,
  "@nox/ext-onenote": 8,
  "@nox/store": 9,
  "@nox/app": 10,
  "@nox/host": 11,
  nox: 12,
};

/** Extension -> extensions it may import (they run behind `requires`). */
const EXTENSION_LINKS: Record<string, string[]> = {
  "@nox/ext-onenote": ["@nox/ext-pdf"],
};

/**
 * Known exceptions still pending. `from` and `to` are package names, `reason` says why. An entry
 * that no longer matches any import fails the check, so delete it when the exception is gone.
 * Allowed edges are exempt from the layer check and from the cycle check.
 */
const ALLOWED: { from: string; to: string; reason: string }[] = [];

const dirs = ["packages", "extensions", "apps"];
type Pkg = { name: string; dir: string; deps: Set<string>; devDeps: Set<string> };
const pkgs: Pkg[] = [];
for (const d of dirs) {
  for (const entry of readdirSync(join(root, d))) {
    const dir = join(root, d, entry);
    let json: Record<string, Record<string, string> | string>;
    try {
      json = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    } catch {
      continue;
    }
    const name = json.name as string;
    const keys = (k: string) => Object.keys((json[k] as Record<string, string>) ?? {});
    pkgs.push({
      name,
      dir,
      deps: new Set([...keys("dependencies"), ...keys("peerDependencies"), ...keys("optionalDependencies")]),
      devDeps: new Set(keys("devDependencies")),
    });
  }
}
// Only packages/nox*, extensions/* and apps/electron are checked.
const checked = pkgs.filter((p) => {
  const rel = relative(root, p.dir).split(sep).join("/");
  return rel.startsWith("packages/nox") || rel.startsWith("extensions/") || rel === "apps/electron";
});

const problems: string[] = [];
const fail = (msg: string) => problems.push(msg);

const SKIP_DIRS = new Set(["node_modules", "dist", "build", "out", ".git", "coverage"]);
const CODE = /\.(ts|tsx|js|jsx|mjs|mts|cjs|cts)$/;
function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) yield* walk(full);
    else if (CODE.test(entry) && !entry.endsWith(".d.ts")) yield full;
  }
}
const isTest = (rel: string) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(rel) || /(^|\/)(tests|__tests__)\//.test(rel);

const IMPORT_RE =
  /(?:^|[\s;}])(?:import|export)\s+(?:type\s+)?(?:[^'"`;]*?\sfrom\s+)?["']([^"']+)["']|\b(?:import|require|mock|doMock|importActual|importMock|resolve)\s*\(\s*["']([^"']+)["']/g;

function* importsOf(text: string): Generator<{ spec: string; line: number }> {
  // Blank out comments, keeping newlines, so line numbers stay right.
  const clean = text.replace(/\/\*[\s\S]*?\*\/|(?<![:"'`\\])\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, " "));
  for (const m of clean.matchAll(IMPORT_RE)) {
    const spec = m[1] ?? m[2];
    if (!spec) continue;
    yield { spec, line: clean.slice(0, m.index! + m[0].length - spec.length).split("\n").length };
  }
}

const packageOf = (spec: string) => (spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0]);

const usage = new Map<string, Map<string, "prod" | "test">>();
type Edge = { from: string; to: string; file: string; test: boolean };
const edges: Edge[] = [];

for (const pkg of checked) {
  for (const file of walk(pkg.dir)) {
    const rel = relative(root, file).split(sep).join("/");
    const test = isTest(relative(pkg.dir, file).split(sep).join("/"));
    const text = readFileSync(file, "utf8");
    for (const { spec, line } of importsOf(text)) {
      if (spec.startsWith(".") || spec.startsWith("/")) continue;
      const target = packageOf(spec);
      const where = `${rel}:${line}`;
      if (spec === "electron" && relative(root, pkg.dir).startsWith(`packages${sep}nox-`)) {
        fail(`${where}: packages/nox-* must not import "electron" (main-process code belongs in apps/electron)`);
      }
      if (!usage.has(pkg.name)) usage.set(pkg.name, new Map());
      const used = usage.get(pkg.name)!;
      if (test ? !used.has(target) : used.get(target) !== "prod") used.set(target, test ? "test" : "prod");
      const nox = target.startsWith("@nox/");
      if (!nox && !target.startsWith("@excalidraw/")) continue;
      if (target === pkg.name) continue;
      const declared = pkg.deps.has(target) || (test && pkg.devDeps.has(target));
      if (!declared) {
        fail(`${where}: "${spec}" is not declared in ${relative(root, pkg.dir)}/package.json${test ? "" : " dependencies"}`);
      }
      if (nox) edges.push({ from: pkg.name, to: target, file: where, test });
    }
  }
}

// Layers, extension links, allow list.
const used = new Set<number>();
const allowedIndex = (e: Edge) => ALLOWED.findIndex((a) => a.from === e.from && a.to === e.to);
for (const e of edges) {
  const fromLayer = LAYERS[e.from];
  const toLayer = LAYERS[e.to];
  if (fromLayer === undefined) fail(`${e.file}: ${e.from} is missing from the layer table in scripts/checkBoundaries.ts`);
  if (toLayer === undefined) fail(`${e.file}: ${e.to} is missing from the layer table in scripts/checkBoundaries.ts`);
  if (fromLayer === undefined || toLayer === undefined) continue;
  const ai = allowedIndex(e);
  if (ai >= 0) used.add(ai);
  if (e.from.startsWith("@nox/ext-") && e.to.startsWith("@nox/ext-") && !(EXTENSION_LINKS[e.from] ?? []).includes(e.to)) {
    fail(`${e.file}: extension ${e.from} imports extension ${e.to}; list it in EXTENSION_LINKS if that is intended`);
    continue;
  }
  if (ai >= 0 || e.test) continue;
  if (toLayer >= fromLayer) {
    fail(`${e.file}: ${e.from} (layer ${fromLayer}) imports ${e.to} (layer ${toLayer}); imports must go to a lower layer`);
  }
}
ALLOWED.forEach((a, i) => {
  if (!used.has(i)) fail(`scripts/checkBoundaries.ts: allow-list entry ${a.from} -> ${a.to} (${a.reason}) matches no import; remove it`);
});
for (const [from, tos] of Object.entries(EXTENSION_LINKS)) {
  for (const to of tos) {
    if (!edges.some((e) => e.from === from && e.to === to)) {
      fail(`scripts/checkBoundaries.ts: EXTENSION_LINKS entry ${from} -> ${to} matches no import; remove it`);
    }
  }
}

// Cycles (production code, allowed edges excluded).
const graph = new Map<string, Map<string, Edge>>();
for (const e of edges) {
  if (e.test || allowedIndex(e) >= 0) continue;
  if (!graph.has(e.from)) graph.set(e.from, new Map());
  if (!graph.get(e.from)!.has(e.to)) graph.get(e.from)!.set(e.to, e);
}
const state = new Map<string, 1 | 2>();
const stack: string[] = [];
const seenCycles = new Set<string>();
function visit(n: string) {
  state.set(n, 1);
  stack.push(n);
  for (const [to, e] of graph.get(n) ?? []) {
    if (state.get(to) === 1) {
      const cycle = [...stack.slice(stack.indexOf(to)), to];
      const key = [...cycle.slice(0, -1)].sort().join(",");
      if (!seenCycles.has(key)) {
        seenCycles.add(key);
        fail(`${e.file}: import cycle ${cycle.join(" -> ")}`);
      }
    } else if (!state.has(to)) visit(to);
  }
  stack.pop();
  state.set(n, 2);
}
for (const n of graph.keys()) if (!state.has(n)) visit(n);

if (process.argv.includes("--usage")) {
  for (const [name, used] of usage) {
    console.log(name, JSON.stringify(Object.fromEntries([...used].sort())));
  }
}
if (process.argv.includes("--graph")) {
  for (const [from, tos] of graph) console.log(from, "->", [...tos.keys()].join(" "));
}
if (problems.length) {
  console.error(problems.join("\n"));
  console.error(`\n${problems.length} boundary problem(s).`);
  process.exit(1);
}
console.log(`boundaries ok (${checked.length} packages, ${edges.length} @nox imports)`);
