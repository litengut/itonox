import { readFileSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { prettifyError, ZodError } from "zod";
import type { HostClient } from "@nox/core/hostClient";
import type { MainExtension, MainLogger } from "@nox/core/mainExtensions";
import {
  assertAssetName,
  assertNoteId,
  createLibrary,
  moveLibrary,
} from "@nox/library";
import {
  channels,
  type ChannelArgs,
  type ChannelName,
  type ChannelResult,
  type HostRequestChannel,
  type InvokeChannel,
  type SendChannel,
  type SyncChannel,
} from "./channels";
import { channelSchemas } from "./schemas";
import { createAgentRuns, type AgentRunner } from "./agent";
import { createExtensionHost } from "./extensions";
import { createWriteQueue } from "./queue";
import { createSemanticIndex } from "./semantic";

/**
 * What the host needs from the program that runs it: the desktop app today,
 * a web server next. Everything with a `?` is a feature a platform may lack;
 * a request for one that is missing fails with a clear error.
 */
export type HostPlatform = {
  /** Settings, tokens and library state (not the notes themselves). */
  userData: string;
  /** Where the semantic index lives and spawned command-line tools start. */
  profileDir: string;
  /** Whether this is the installed app rather than a development checkout. */
  packaged: boolean;
  /** The notes folder to use until the user picks another. */
  defaultLibraryFolder: string;
  logger: { scope: (name: string) => MainLogger };
  /** The address of the preview page `token` (`ext.servePreview`). */
  previewUrl: (token: string) => string;
  /** The desktop app's window of a client (see `MainExtensionContext`). */
  nativeWindow?: (client: HostClient) => unknown;
  /** Asks the user for a folder; resolves to its path, or undefined if they cancel. */
  chooseFolder?: (
    client: HostClient,
    options: { title: string; buttonLabel: string; defaultPath: string },
  ) => Promise<string | undefined>;
  /** Shows a file or folder to the user; resolves to an error message, or "". */
  openPath?: (path: string) => Promise<string>;
  /** A PNG of part of the client's window, as base64. */
  capture?: (
    client: HostClient,
    rect: { x: number; y: number; width: number; height: number },
  ) => Promise<string>;
  /** macOS: shows or hides the traffic lights of the client's window. */
  setWindowButtonsVisible?: (client: HostClient, visible: boolean) => void;
};

export type HostOptions = {
  platform: HostPlatform;
  /** The built-in extensions' main halves. */
  extensions: readonly MainExtension[];
  /** Replaces the AI providers (tests). */
  agentRunner?: AgentRunner;
};

type Library = ReturnType<typeof createLibrary>;
type LibraryMethod = {
  [K in keyof Library]: Library[K] extends (...args: never[]) => Promise<unknown>
    ? K
    : never;
}[keyof Library];

/** Request channels that go straight to a library method, through the write queue. */
const libraryChannels = {
  "notes:load": "load",
  "notes:migrate": "migrateNotes",
  "notes:save": "save",
  "notes:save-changes": "saveChanges",
  "spaces:load": "loadSpaces",
  "spaces:save": "saveSpaces",
  "properties:migrate": "migrateProperties",
  "properties:load": "loadPropertyConfig",
  "properties:save": "savePropertyConfig",
  "preferences:save": "savePreferences",
} as const satisfies Partial<Record<InvokeChannel, LibraryMethod>>;

type Handlers = {
  [C in HostRequestChannel]: (
    client: HostClient,
    ...args: ChannelArgs<C>
  ) => C extends InvokeChannel | SyncChannel
    ? ChannelResult<C> | Promise<ChannelResult<C>>
    : C extends SendChannel
      ? void
      : never;
};

/** The error a failed argument check throws: readable, not a JSON dump. */
function invalid(channel: string, error: ZodError) {
  return new Error(`Invalid arguments for ${channel}: ${prettifyError(error)}`);
}

/**
 * The host: owns the notes library, the write queue, the agent, the semantic
 * index and the extensions' main halves, and answers a client's calls. It
 * never imports Electron; a transport (Electron IPC, a WebSocket) calls
 * `invoke`, `send` and `sync` with the `HostClient` the call came from.
 */
export function createHost({ platform, extensions, agentRunner }: HostOptions) {
  const queue = createWriteQueue();
  const locationFile = path.join(platform.userData, "library-location.json");

  /** The notes folder the user chose in Settings, or the default. */
  function loadLibraryFolder() {
    try {
      const saved: unknown = JSON.parse(readFileSync(locationFile, "utf8"));
      const folder = (saved as { path?: unknown } | null)?.path;
      if (typeof folder === "string" && path.isAbsolute(folder)) return folder;
    } catch {}
    return platform.defaultLibraryFolder;
  }
  let libraryFolder = loadLibraryFolder();
  let library = createLibrary(platform.userData, libraryFolder);

  const clients = new Set<HostClient>();
  const semantic = createSemanticIndex(platform.profileDir);
  const agent = createAgentRuns({
    cwd: platform.profileDir,
    packaged: platform.packaged,
    runner: agentRunner,
  });
  const extensionHost = createExtensionHost(extensions, {
    userData: platform.userData,
    workingDirectory: platform.profileDir,
    packaged: platform.packaged,
    library: () => library,
    queue,
    logger: platform.logger,
    clients: () => clients,
    previewUrl: platform.previewUrl,
    nativeWindow: platform.nativeWindow,
  });

  const unavailable = (what: string) =>
    new Error(`${what} is not available on this host.`);

  const handlers = {
    "preferences:load-sync": () => library.loadPreferencesSync(),
    "library:location": () => libraryFolder,
    "library:reveal": () => {
      if (!platform.openPath) throw unavailable("Showing the notes folder");
      return platform.openPath(libraryFolder);
    },
    "library:choose": async (client) => {
      if (!platform.chooseFolder) throw unavailable("Choosing a notes folder");
      const target = await platform.chooseFolder(client, {
        title: "Choose notes folder",
        buttonLabel: "Use folder",
        defaultPath: path.dirname(libraryFolder),
      });
      if (!target) return { canceled: true as const };
      return queue(async () => {
        const result = await moveLibrary(libraryFolder, target);
        if (result !== "unchanged") {
          await fs.writeFile(
            locationFile,
            JSON.stringify({ path: target }, null, 2) + "\n",
            { mode: 0o600 },
          );
          libraryFolder = target;
          library = createLibrary(platform.userData, libraryFolder);
        }
        return { canceled: false as const, path: libraryFolder, result };
      });
    },
    "interactive:compile": async (_, request) => {
      const { compileInteractive } = await import("@nox/interactive/compile");
      return compileInteractive(request);
    },
    "interactive:write-asset": (_, noteId, name, data) =>
      queue(() =>
        library.writeAsset(assertNoteId(noteId), assertAssetName(name), data),
      ),
    "interactive:remove-asset": (_, noteId, name) =>
      queue(() => library.removeAsset(assertNoteId(noteId), assertAssetName(name))),
    "interactive:docs": async (_, topic, query) => {
      const { readUiDocs } = await import("@nox/interactive/docs");
      return readUiDocs(topic ?? undefined, query ?? undefined);
    },
    "interactive:capture": (client, rect) => {
      if (!platform.capture) throw unavailable("Capturing the window");
      return platform.capture(client, rect);
    },
    "agent:run": (client, request) => agent.run(client, request),
    "agent:index": (client, notes, vocabulary, model) =>
      agent.index(client, notes, vocabulary, model),
    "agent:stop": (client) => agent.stop(client),
    "agent:reply": (client, reply) => agent.deliverReply(client, reply),
    "semantic:status": () => semantic.status(),
    "semantic:plan": (_, entries) => semantic.plan(entries as never),
    "semantic:embed": (_, items) => semantic.embed(items as never),
    "semantic:search": (_, query, options) => semantic.search(query, options),
    "semantic:pull": (client) =>
      semantic.pull((progress) => {
        if (!client.isClosed()) client.send("semantic:pull-progress", progress);
      }),
    "semantic:clear": () => semantic.clear(),
    "window:buttons": (client, visible) =>
      platform.setWindowButtonsVisible?.(client, !!visible),
  } as Omit<Handlers, keyof typeof libraryChannels>;
  const table = handlers as Record<
    string,
    (client: HostClient, ...args: unknown[]) => unknown
  >;
  /**
   * The library method is looked up on each call, because choosing another
   * notes folder replaces `library`.
   */
  for (const [channel, method] of Object.entries(libraryChannels))
    table[channel] = (_, data) =>
      queue(() => (library[method] as (data: unknown) => Promise<unknown>)(data));

  /** Checks `args` against the channel's schema, then runs its handler. */
  function dispatch(client: HostClient, channel: string, args: unknown[]) {
    const known = Object.hasOwn(channels, channel)
      ? channels[channel as ChannelName]
      : undefined;
    const handler = Object.hasOwn(table, channel) ? table[channel] : undefined;
    if (!known || known.kind === "event" || !handler)
      throw new Error(`Unknown channel: ${channel}`);
    const parsed = channelSchemas[channel as keyof typeof channelSchemas].safeParse(args);
    if (!parsed.success) throw invalid(channel, parsed.error);
    return { kind: known.kind, run: () => handler(client, ...(parsed.data as unknown[])) };
  }

  return {
    /** Registers a client (a window, a browser session) so it receives events, until it closes. */
    attach(client: HostClient) {
      clients.add(client);
      const detach = client.onClose(() => clients.delete(client));
      return () => {
        detach();
        clients.delete(client);
      };
    },
    /** Answers a request-and-reply call. Rejects when the arguments are invalid. */
    async invoke(client: HostClient, channel: string, args: unknown[]) {
      const call = dispatch(client, channel, args);
      if (call.kind !== "invoke") throw new Error(`${channel} is not an invoke channel.`);
      return call.run();
    },
    /** Handles a fire-and-forget call. Invalid calls are dropped, like a failed `ipcMain.on`. */
    send(client: HostClient, channel: string, args: unknown[]) {
      const call = dispatch(client, channel, args);
      if (call.kind !== "send") throw new Error(`${channel} is not a send channel.`);
      void call.run();
    },
    /** Answers a blocking call (`sendSync`; Electron only). */
    sync(client: HostClient, channel: string, args: unknown[]) {
      const call = dispatch(client, channel, args);
      if (call.kind !== "sync") throw new Error(`${channel} is not a sync channel.`);
      return call.run();
    },
    /** The extensions' dynamic `ext:<id>:<method>` channels. */
    extensions: extensionHost,
    /** The open notes library (replaced when the user picks another folder). */
    library: () => library,
    /** The write queue every library change goes through. */
    queue,
    /** Finishes the extensions' last work and the semantic index before quitting. */
    shutdown() {
      return Promise.allSettled([extensionHost.runBeforeQuit(), semantic.dispose()]);
    },
  };
}

export type Host = ReturnType<typeof createHost>;
