import { createSignal } from "solid-js";
import { itonox } from "@itonox/core/bridge";
import themeCss from "@itonox/ui/theme.css?raw";
import {
  capitalizedNames,
  missingComponent,
  referencedComponents,
  type ComponentFile,
} from "../components/model";

/**
 * Compiling and diagnostics for interactive notes and blocks. Code compiles in
 * the main process (packages/itonox-interactive/src/compile.ts) and runs in the
 * sandbox iframe (sandbox.tsx); this keeps the compile cache and each note's
 * compile errors, runtime errors and logs for the editor and the agent.
 */

export type LogEntry = {
  level: "log" | "info" | "warn" | "error";
  text: string;
  at: number;
};

export type Diagnostics = {
  compileError?: { message: string; line?: number; column?: number };
  runtimeError?: string;
  logs: LogEntry[];
  /** When the component last mounted without a render error. */
  mountedAt?: number;
};

const maxLogs = 50;

// ---------------------------------------------------------------- globals

let globalsPromise: Promise<typeof import("./globals")> | undefined;
export function loadGlobals() {
  return (globalsPromise ??= import("./globals"));
}

// ------------------------------------------------------------ diagnostics

const diagnostics = new Map<string, Diagnostics>();
const [diagnosticsVersion, setDiagnosticsVersion] = createSignal(0);

function diagnosticsOf(noteId: string) {
  let entry = diagnostics.get(noteId);
  if (!entry) diagnostics.set(noteId, (entry = { logs: [] }));
  return entry;
}

function changeDiagnostics(
  noteId: string,
  change: (entry: Diagnostics) => void,
) {
  change(diagnosticsOf(noteId));
  setDiagnosticsVersion((version) => version + 1);
}

/** The latest compile error, render error and console output of a note. */
export function readDiagnostics(noteId: string): Diagnostics {
  diagnosticsVersion();
  const entry = diagnosticsOf(noteId);
  return { ...entry, logs: [...entry.logs] };
}

export function recordDiagnosticLog(
  noteId: string,
  level: LogEntry["level"],
  text: string,
) {
  changeDiagnostics(noteId, (entry) => {
    entry.logs = [...entry.logs, { level, text, at: Date.now() }].slice(
      -maxLogs,
    );
  });
}

export function reportRuntimeError(noteId: string, error: unknown) {
  const text = describeError(error);
  changeDiagnostics(noteId, (entry) => {
    entry.runtimeError = text;
    entry.logs = [
      ...entry.logs,
      { level: "error" as const, text, at: Date.now() },
    ].slice(-maxLogs);
  });
}

export function clearRuntimeError(noteId: string) {
  changeDiagnostics(noteId, (entry) => {
    delete entry.runtimeError;
    entry.mountedAt = Date.now();
  });
}

export function describeError(error: unknown) {
  if (error instanceof Error) {
    const frames = (error.stack ?? "")
      .split("\n")
      .slice(1)
      .filter((line) => line.includes("blob:"))
      .slice(0, 4)
      .map((line) => line.trim().replace(/blob:[^)\s]+/g, "index.js"));
    return [`${error.name}: ${error.message}`, ...frames].join("\n");
  }
  return String(error);
}

// --------------------------------------------------------------- compiling

type CompileOutput = Awaited<ReturnType<typeof itonox.interactive.compile>>;

export type CompileMode = "module" | "block";

/**
 * Compiled output keyed by mode, component names and source, most recently
 * used last. Compiling is pure (same input gives the same module), so a note
 * or block that was compiled before shows without another round trip to the
 * main process: only changed blocks compile again.
 */
const compileCache = new Map<string, Promise<CompileOutput>>();
const maxCompiled = 128;

export function compileCacheKey(
  source: string,
  mode: CompileMode = "module",
  components: readonly string[] = [],
) {
  return `${mode}\0${components.join(",")}\0${source}`;
}

/** Stub for tests and plain browsers, where there is no main process. */
let compileOverride:
  | ((
      request: Parameters<typeof itonox.interactive.compile>[0],
    ) => Promise<CompileOutput>)
  | undefined;
export function setCompiler(compile: typeof compileOverride) {
  compileOverride = compile;
  compileCache.clear();
}

function compileCached(
  source: string,
  mode: CompileMode = "module",
  components: readonly string[] = [],
) {
  const key = compileCacheKey(source, mode, components);
  const hit = compileCache.get(key);
  if (hit) {
    compileCache.delete(key);
    compileCache.set(key, hit);
    return hit;
  }
  // A test compiler gets only the component globals (the UI globals need a browser).
  const pending = (
    compileOverride
      ? Promise.resolve([])
      : loadGlobals().then((g) => g.globalNames)
  ).then((globalNames) =>
    (compileOverride ?? itonox.interactive.compile)({
      source,
      globals: [...globalNames, ...components],
      theme: themeCss,
      mode,
    }),
  );
  compileCache.set(key, pending);
  pending.catch(() => {
    if (compileCache.get(key) === pending) compileCache.delete(key);
  });
  while (compileCache.size > maxCompiled) {
    compileCache.delete(compileCache.keys().next().value!);
  }
  return pending;
}

/** Compiles a note's source ahead of time so opening it is instant. */
export function preloadSource(source: string) {
  if (!source.trim()) return Promise.resolve();
  return compileCached(source).then(
    () => undefined,
    () => undefined,
  );
}

function recordCompile(noteId: string, result: CompileOutput) {
  changeDiagnostics(noteId, (entry) => {
    if ("error" in result)
      entry.compileError = {
        message: result.error,
        ...(result.line !== undefined && { line: result.line }),
        ...(result.column !== undefined && { column: result.column }),
      };
    else delete entry.compileError;
  });
}

/** Compiles a note's source; reports compile errors to its diagnostics. */
export async function compileSource(noteId: string, source: string) {
  const result = await compileCached(source);
  recordCompile(noteId, result);
  return result;
}

export type Bundle = {
  code: string;
  css: string;
  /** Compiled library components the code uses (also indirectly), by name. */
  components: Record<string, string>;
};
export type BundleError = {
  error: string;
  line?: number;
  column?: number;
  /** Set when the error is in a library component, not the code itself. */
  component?: string;
};

/** Names from the library a source refers to directly (its component globals). */
export function componentGlobals(
  source: string,
  library: ReadonlyMap<string, ComponentFile>,
) {
  return [...capitalizedNames(source)]
    .filter((name) => library.has(name))
    .sort();
}

/**
 * Compiles a note or block with the library components it uses. Each part is
 * compiled (and cached) on its own, so editing a block doesn't recompile its
 * components and editing a component recompiles only what uses it.
 */
export async function compileBundle(
  scope: string,
  source: string,
  mode: CompileMode,
  library: ReadonlyMap<string, ComponentFile>,
): Promise<Bundle | BundleError> {
  const names = referencedComponents(source, library);
  // The test compiler has no UI globals to check names against.
  const missing = compileOverride
    ? undefined
    : missingComponent(source, library, (await loadGlobals()).globalNames);
  if (missing) {
    const result: BundleError = {
      error: missing.suggestion
        ? `There's no ${missing.name} component. Did you mean <${missing.suggestion} />? The library names it ${missing.suggestion}.`
        : `There's no ${missing.name} component. Create it in the component library, or check the name.`,
      line: missing.line,
    };
    recordCompile(scope, result);
    return result;
  }
  const [main, ...parts] = await Promise.all([
    compileCached(source, mode, componentGlobals(source, library)),
    ...names.map((name) => {
      const component = library.get(name)!;
      return compileCached(
        component.source,
        "module",
        componentGlobals(component.source, library),
      );
    }),
  ]);
  let result: Bundle | BundleError;
  if ("error" in main) result = main;
  else {
    const failed = parts.findIndex((part) => "error" in part);
    if (failed >= 0) {
      const part = parts[failed] as BundleError;
      result = {
        error: `The ${names[failed]} component doesn't compile: ${part.error}`,
        component: names[failed],
      };
    } else {
      const compiled = parts as Extract<CompileOutput, { code: string }>[];
      result = {
        code: main.code,
        css: [main.css, ...compiled.map((part) => part.css)].join("\n"),
        components: Object.fromEntries(
          names.map((name, index) => [name, compiled[index].code]),
        ),
      };
    }
  }
  recordCompile(scope, result);
  return result;
}
