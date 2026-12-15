/**
 * Entry point of the extension system. The engine lives in `./extensions/`
 * (points, host, services); this file re-exports it and keeps the transitional
 * pieces that later phases replace: the agent tools registry and the command
 * factories (phase 3/6), and the IPC bridge to an extension's main half.
 */
import { createSignal, type Accessor } from "solid-js";
import { itonox } from "./bridge";
import type { AppStore } from "./register";
import type { AppNote, ExtensionApp } from "./extensions/app";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { z } from "zod";

export * from "./extensions/points";
export * from "./extensions/contributions";
export * from "./extensions/services";
export * from "./extensions/extension";
export * from "./extensions/app";

export type Disposer = () => void;

// -------------------------------------------------------------- IPC bridge

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ApiMethods = Record<string, (...args: any[]) => Promise<unknown>>;

/**
 * Calls an extension's main-process handlers (`ext.handle` in its
 * `activateMain`) and listens to its events, over `ext:<id>:<name>` channels.
 */
export function extensionBridge<Api extends ApiMethods>(id: string) {
  return {
    invoke<K extends keyof Api & string>(
      method: K,
      ...args: Parameters<Api[K]>
    ): ReturnType<Api[K]> {
      return itonox.ext.invoke(id, method, ...args) as ReturnType<Api[K]>;
    },
    on<T>(event: string, listener: (payload: T) => void): Disposer {
      return itonox.ext.on(id, event, listener as (payload: unknown) => void);
    },
  };
}

// ------------------------------------------------------------------ registry

/** A reactive list that `register` adds to and whose disposer removes the entry again. */
export function createRegistry<T>() {
  // App setup and teardown register and dispose entries inside Solid owners.
  const [items, setItems] = createSignal<readonly T[]>([], { ownedWrite: true });
  function register(item: T): Disposer {
    // Wrap so registering the same value twice yields two removable entries.
    const entry = { item };
    entries.push(entry);
    setItems(() => entries.map((e) => e.item));
    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      const index = entries.indexOf(entry);
      if (index >= 0) entries.splice(index, 1);
      setItems(() => entries.map((e) => e.item));
    };
  }
  const entries: { item: T }[] = [];
  return { items: items as Accessor<readonly T[]>, register };
}

type AppCommand = AppStore extends { commands: () => readonly (infer C)[] } ? C : never;
/** Command palette entries; the factory runs inside the commands memo. */
export type CommandFactory = () => readonly AppCommand[];
const commandRegistry = createRegistry<CommandFactory>();
export const commandFactories = commandRegistry.items;
export const registerCommands = commandRegistry.register;

/** What an agent tool's handler may use besides the narrow app API. */
export type AgentToolContext = {
  app: ExtensionApp;
  /** Runs `task` once the agent's reply has finished (e.g. work that pauses editing). */
  afterTurn: (task: () => void) => void;
  /** The note with this ID, else the open note; throws when there is none. Marks it as used by the chat. */
  note: (id?: string) => AppNote;
  /** Marks a note the tool created or changed as used by the chat. */
  touch: (noteId: string) => void;
  /** Opens a canvas if needed and resolves with its live API. */
  canvas: (noteId: string) => Promise<ExcalidrawImperativeAPI>;
  /** Applies property values (by property ID or key) to a note, as create_note does. */
  withProperties: (note: AppNote, values?: Record<string, unknown>) => AppNote;
};

/**
 * A tool the AI agent can call. The schema and texts also travel to the main
 * process with each agent request (as JSON Schema, see `agentToolSpecs`) so it
 * can build the MCP server; the handler stays here and runs on a tool call.
 */
export type AgentTool<Shape extends z.ZodRawShape = z.ZodRawShape> = {
  name: string;
  description: string;
  /** Past-tense step label, e.g. "Created note". */
  label: string;
  /** Arguments shown next to the label: the first string one, else counts of the list ones. */
  detail?: readonly string[];
  /** A command-palette command ID this tool does instead when `run_command` runs that command. */
  commandId?: string;
  inputSchema: Shape;
  run: (args: z.output<z.ZodObject<Shape>>, ctx: AgentToolContext) => unknown;
};

/** Defines an agent tool with its handler's arguments typed by the schema. */
export function defineAgentTool<Shape extends z.ZodRawShape>(tool: AgentTool<Shape>): AgentTool {
  return tool as unknown as AgentTool;
}

/** Parses `args` with the tool's schema and runs it; throws for an unknown tool. */
export function callAgentTool(name: string, args: unknown, ctx: AgentToolContext) {
  const tool = agentTools().find((item) => item.name === name);
  if (!tool) throw new Error(`No tool named ${name}.`);
  return tool.run(z.object(tool.inputSchema).parse(args ?? {}), ctx);
}

/** A tool as the main process receives it: texts plus the schema as JSON Schema. */
export type AgentToolSpec = Pick<AgentTool, "name" | "description" | "label" | "detail"> & {
  inputSchema: Record<string, unknown>;
};

const agentToolRegistry = createRegistry<AgentTool>();
export const agentTools = agentToolRegistry.items;
export function registerAgentTools(tools: readonly AgentTool[]): Disposer {
  const disposers = tools.map((tool) => agentToolRegistry.register(tool));
  return () => disposers.forEach((dispose) => dispose());
}

/** The registered tools in a form that can cross to the main process. */
export function agentToolSpecs(tools = agentTools()): AgentToolSpec[] {
  return tools.map(({ name, description, label, detail, inputSchema }) => ({
    name,
    description,
    label,
    detail,
    inputSchema: (({ $schema: _, ...schema }) => schema)(
      z.toJSONSchema(z.object(inputSchema), { io: "input" }) as Record<string, unknown>,
    ),
  }));
}

