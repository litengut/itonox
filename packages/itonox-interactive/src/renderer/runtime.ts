import { createSignal, onCleanup, type Component } from "solid-js";
import { itonox } from "@itonox/core/bridge";
import type { AppStore } from "@itonox/core/register";
import themeCss from "@itonox/ui/theme.css?raw";
import { createNodeSdk } from "./sdk";
import {
  capitalizedNames,
  missingComponent,
  referencedComponents,
  type ComponentFile,
} from "../components/model";

/**
 * Runs interactive notes in the app window. A note's `index.jsx` is compiled
 * in the main process into a factory module (packages/itonox-interactive/src/compile.ts), loaded
 * from a blob URL, and called with the globals: the shared ones from
 * globals.ts plus per-note ones (the `itonox` SDK, a recording console, and
 * timers that stop when the note unmounts).
 */

type Globals = typeof import("./globals");
type Factory = (
  globals: Record<string, unknown>,
  web: Record<string, unknown>,
  guard: () => void,
) => Component;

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

export type Build =
  | { component: Component; css: string; noteId: string }
  | { error: string; line?: number; column?: number };

const maxLogs = 50;
const loopBudgetMs = 3000;

// ---------------------------------------------------------------- globals

let globalsPromise: Promise<Globals> | undefined;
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

function formatLogArgs(args: unknown[]) {
  return args
    .map((value) => {
      if (typeof value === "string") return value;
      if (value instanceof Error) return describeError(value);
      try {
        return JSON.stringify(value);
      } catch {
        return String(value);
      }
    })
    .join(" ")
    .slice(0, 2000);
}

// --------------------------------------------------------------- loading

/** Blob URL of each loaded module → note, to attribute uncaught errors. */
const moduleNotes = new Map<string, string>();
const modules = new Map<string, Promise<Factory>>();

const maxCachedModules = 64;

function loadModule(noteId: string, code: string) {
  const key = noteId + "\0" + code;
  let loaded = modules.get(key);
  if (!loaded) {
    if (modules.size >= maxCachedModules) {
      const oldestKey = modules.keys().next().value;
      if (oldestKey !== undefined) modules.delete(oldestKey);
    }
    const url = URL.createObjectURL(
      new Blob([code], { type: "text/javascript" }),
    );
    moduleNotes.set(url, noteId);
    if (moduleNotes.size > maxCachedModules) {
      const oldestUrl = moduleNotes.keys().next().value;
      if (oldestUrl !== undefined) moduleNotes.delete(oldestUrl);
    }
    loaded = import(/* @vite-ignore */ url)
      .then((module: { default: Factory }) => module.default)
      .catch((error) => {
        modules.delete(key);
        throw error;
      })
      .finally(() => {
        URL.revokeObjectURL(url);
      });
    modules.set(key, loaded);
  }
  return loaded;
}

/** Errors thrown later (event handlers, timers) carry the module's URL. */
function noteOfError(error: unknown) {
  const stack = error instanceof Error ? error.stack ?? "" : "";
  for (const [url, noteId] of moduleNotes)
    if (stack.includes(url)) return noteId;
  return undefined;
}

if (typeof window !== "undefined") {
  window.addEventListener("error", (event) => {
    const noteId = noteOfError(event.error);
    if (noteId) reportRuntimeError(noteId, event.error);
  });
  window.addEventListener("unhandledrejection", (event) => {
    const noteId = noteOfError(event.reason);
    if (noteId) reportRuntimeError(noteId, event.reason);
  });
}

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

/** Whether a compile for this input is cached (or in flight). */
export function isCompileCached(
  source: string,
  mode: CompileMode = "module",
  components: readonly string[] = [],
) {
  return compileCache.has(compileCacheKey(source, mode, components));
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

// ------------------------------------------------------- per-note globals

/** Throws from a loop that has run too long in one task. */
function createLoopGuard() {
  let count = 0;
  let start = 0;
  return () => {
    if ((++count & 1023) !== 0) return;
    const now = performance.now();
    if (!start) {
      start = now;
      // Microtasks run once the current task yields: the budget is per task.
      queueMicrotask(() => {
        start = 0;
      });
      return;
    }
    if (now - start > loopBudgetMs) {
      start = 0;
      throw new Error(
        `A loop ran for more than ${
          loopBudgetMs / 1000
        } seconds without yielding, so Nox stopped it.`,
      );
    }
  };
}

/**
 * Timers that stop when the owner (the mounted note) is cleaned up. Errors in
 * their callbacks go to the note's error panel instead of the console.
 */
function createScopedTimers(noteId: string) {
  const guarded =
    <A extends unknown[]>(callback: (...args: A) => void) =>
    (...args: A) => {
      try {
        callback(...args);
      } catch (error) {
        reportRuntimeError(noteId, error);
      }
    };
  const timeouts = new Set<ReturnType<typeof setTimeout>>();
  const intervals = new Set<ReturnType<typeof setInterval>>();
  const frames = new Set<number>();
  onCleanup(() => {
    for (const id of timeouts) clearTimeout(id);
    for (const id of intervals) clearInterval(id);
    for (const id of frames) cancelAnimationFrame(id);
  });
  return {
    setTimeout: (
      handler: (...args: unknown[]) => void,
      delay?: number,
      ...args: unknown[]
    ) => {
      const run = guarded(handler);
      const id = setTimeout(() => {
        timeouts.delete(id);
        run(...args);
      }, delay);
      timeouts.add(id);
      return id;
    },
    clearTimeout: (id: ReturnType<typeof setTimeout>) => {
      timeouts.delete(id);
      clearTimeout(id);
    },
    setInterval: (
      handler: (...args: unknown[]) => void,
      delay?: number,
      ...args: unknown[]
    ) => {
      const id = setInterval(guarded(handler), delay, ...args);
      intervals.add(id);
      return id;
    },
    clearInterval: (id: ReturnType<typeof setInterval>) => {
      intervals.delete(id);
      clearInterval(id);
    },
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      const run = guarded(callback);
      const id = requestAnimationFrame((time) => {
        frames.delete(id);
        run(time);
      });
      frames.add(id);
      return id;
    },
    cancelAnimationFrame: (id: number) => {
      frames.delete(id);
      cancelAnimationFrame(id);
    },
  };
}

function createConsole(noteId: string) {
  const record =
    (level: LogEntry["level"]) =>
    (...args: unknown[]) => {
      console[level](`[${noteId.slice(0, 8)}]`, ...args);
      changeDiagnostics(noteId, (entry) => {
        entry.logs = [
          ...entry.logs,
          { level, text: formatLogArgs(args), at: Date.now() },
        ].slice(-maxLogs);
      });
    };
  return Object.freeze({
    ...console,
    log: record("log"),
    info: record("info"),
    warn: record("warn"),
    error: record("error"),
    debug: record("log"),
  });
}

/**
 * Builds a note's component: compile, load, and call the factory with its
 * globals. Call inside the reactive owner the component will live in, so the
 * SDK's memos and the timers are cleaned up with it.
 */
export async function buildNote(
  app: AppStore,
  noteId: string,
  source: string,
): Promise<Build> {
  const result = await compileSource(noteId, source);
  if ("error" in result) return result;
  const [{ shared, web }, factory] = await Promise.all([
    loadGlobals(),
    loadModule(noteId, result.code),
  ]);
  return {
    noteId,
    css: result.css,
    component: (props: Record<string, unknown>) => {
      const component = factory(
        {
          ...shared,
          ...createScopedTimers(noteId),
          itonox: createNodeSdk(app, noteId),
          console: createConsole(noteId),
        },
        web,
        createLoopGuard(),
      );
      if (typeof component !== "function")
        throw new Error(
          "index.jsx's default export must be a component function.",
        );
      return component(props);
    },
  };
}
