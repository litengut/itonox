/**
 * Every fixed channel between a client (the UI) and the host, defined once:
 * its name (the key), its kind, and its signature from `NoxBridge`.
 *
 * Both the Electron preload script and the host's dispatcher read this file,
 * so it imports no runtime code at all (no zod, no Node): the sandboxed
 * preload bundles it. The matching Zod argument schemas are in `schemas.ts`,
 * which must have one entry per request channel here (the compiler checks).
 *
 * Extension channels (`ext:<id>:<method>`) are dynamic; see
 * `extensionChannel` in `@nox/core/mainExtensions`.
 */
import type { NoxBridge } from "@nox/app/bridge";

export type ChannelKind =
  /** Request and reply (`ipcRenderer.invoke`). */
  | "invoke"
  /** Fire and forget from the client. */
  | "send"
  /** Blocking request from the client; Electron only (`sendSync`). */
  | "sync"
  /** Pushed from the host to the client. */
  | "event";

/** Who answers a request channel. */
type Handler = "host" | "app";

type Signature = (...args: never[]) => unknown;

type Def<K extends ChannelKind, S, H extends Handler = "host"> = {
  readonly kind: K;
  readonly handler: H;
  /** Type-only: the signature of the call, or the payload of an event. */
  readonly signature?: S;
};

const invoke = <S extends Signature>() =>
  ({ kind: "invoke", handler: "host" }) as Def<"invoke", S>;
const send = <S extends Signature>() =>
  ({ kind: "send", handler: "host" }) as Def<"send", S>;
const sync = <S extends Signature>() =>
  ({ kind: "sync", handler: "host" }) as Def<"sync", S>;
const event = <Payload>() =>
  ({ kind: "event", handler: "host" }) as Def<"event", Payload>;
/** A request the desktop app answers itself (it needs the Electron event). */
const appInvoke = <S extends Signature>() =>
  ({ kind: "invoke", handler: "app" }) as Def<"invoke", S, "app">;
const appSend = <S extends Signature>() =>
  ({ kind: "send", handler: "app" }) as Def<"send", S, "app">;

type Bridge = NoxBridge;

export const channels = {
  "notes:load": invoke<Bridge["load"]>(),
  "notes:migrate": invoke<Bridge["migrateNotes"]>(),
  "notes:save": invoke<Bridge["save"]>(),
  "notes:save-changes": invoke<Bridge["saveChanges"]>(),
  "spaces:load": invoke<Bridge["loadSpaces"]>(),
  "spaces:save": invoke<Bridge["saveSpaces"]>(),
  "properties:migrate": invoke<Bridge["migrateProperties"]>(),
  "properties:load": invoke<Bridge["loadPropertyConfig"]>(),
  "properties:save": invoke<Bridge["savePropertyConfig"]>(),
  "preferences:load-sync": sync<Bridge["loadPreferencesSync"]>(),
  "preferences:save": invoke<Bridge["savePreferences"]>(),
  "library:location": invoke<Bridge["libraryFolder"]>(),
  "library:choose": invoke<Bridge["chooseLibraryFolder"]>(),
  "library:reveal": invoke<Bridge["revealLibraryFolder"]>(),
  "interactive:compile": invoke<Bridge["interactive"]["compile"]>(),
  "interactive:write-asset": invoke<Bridge["interactive"]["writeAsset"]>(),
  "interactive:remove-asset": invoke<Bridge["interactive"]["removeAsset"]>(),
  "interactive:docs": invoke<Bridge["interactive"]["docs"]>(),
  "interactive:capture": invoke<Bridge["interactive"]["capture"]>(),
  "agent:run": invoke<Bridge["agent"]>(),
  "agent:index": invoke<Bridge["index"]>(),
  "agent:stop": send<Bridge["stopAgent"]>(),
  "agent:reply": send<Bridge["reply"]>(),
  "agent:event": event<Parameters<Parameters<Bridge["onAgentEvent"]>[0]>[0]>(),
  "agent:tool": event<Parameters<Parameters<Bridge["onTool"]>[0]>[0]>(),
  "semantic:status": invoke<Bridge["semantic"]["status"]>(),
  "semantic:plan": invoke<Bridge["semantic"]["plan"]>(),
  "semantic:embed": invoke<Bridge["semantic"]["embed"]>(),
  "semantic:search": invoke<Bridge["semantic"]["search"]>(),
  "semantic:pull": invoke<Bridge["semantic"]["pull"]>(),
  "semantic:pull-progress": event<
    Parameters<Parameters<Bridge["semantic"]["onPullProgress"]>[0]>[0]
  >(),
  "semantic:clear": invoke<Bridge["semantic"]["clear"]>(),
  "window:buttons": send<Bridge["setWindowButtonsVisible"]>(),
  "log:write": appSend<Bridge["log"]>(),
  "logs:reveal": appInvoke<Bridge["revealLogs"]>(),
} as const;

export type Channels = typeof channels;
export type ChannelName = keyof Channels;

type NamesOf<K extends ChannelKind, H extends Handler = Handler> = {
  [C in ChannelName]: Channels[C] extends Def<K, infer _S, H> ? C : never;
}[ChannelName];

export type InvokeChannel = NamesOf<"invoke">;
export type SendChannel = NamesOf<"send">;
export type SyncChannel = NamesOf<"sync">;
export type EventChannel = NamesOf<"event">;
/** Request channels (not events). */
export type RequestChannel = InvokeChannel | SendChannel | SyncChannel;
/** Request channels the host answers (the rest, the desktop app answers). */
export type HostRequestChannel = NamesOf<"invoke" | "send" | "sync", "host">;

type SignatureOf<C extends ChannelName> = NonNullable<Channels[C]["signature"]>;

/** The arguments of a request channel's call. */
export type ChannelArgs<C extends RequestChannel> = Parameters<
  Extract<SignatureOf<C>, Signature>
>;
/** What an invoke or sync channel's call resolves to. */
export type ChannelResult<C extends InvokeChannel | SyncChannel> = Awaited<
  ReturnType<Extract<SignatureOf<C>, Signature>>
>;
/** The payload of an event channel. */
export type EventPayload<C extends EventChannel> = SignatureOf<C>;

/** Channel names of one kind, for registering them by loop. */
export function channelsOfKind<K extends ChannelKind>(kind: K) {
  return (Object.keys(channels) as ChannelName[]).filter(
    (name) => channels[name].kind === kind,
  );
}

export function isRequestChannel(name: string): name is RequestChannel {
  return (
    Object.hasOwn(channels, name) &&
    channels[name as ChannelName].kind !== "event"
  );
}
