/** @jsxImportSource @solidjs/web */
import { createSignal, Show } from "solid-js";
import { Cloud, TriangleAlert, CircleCheck } from "lucide";
import { Icon } from "@nox/ui/Icon";
import { invoke } from "../client";
import { Button } from "@nox/ui/Button";

type Account = { id: string; name: string };
type Hosting = { endpoint: string; account?: Account };
const [hosting, setHosting] = createSignal<Hosting | undefined>(undefined, {
  ownedWrite: true,
});
const connectedAccount = () => hosting()?.account;
/** Address of the connected Worker, or "" while Cloudflare is not connected. */
export const connectedEndpoint = () => hosting()?.endpoint ?? "";
// Shared, so a sign-in started in the publish dialog or in Settings shows in
// both and keeps its progress when either one is closed and opened again.
const [working, setWorking] = createSignal(false);
/** Whether a Cloudflare request, such as a sign-in in the browser, is running. */
export const connecting = working;
const [status, setStatus] = createSignal("");
/** An error's text without the wrapping Electron adds. */
export const message = (error: unknown) => String(error).replace(/^.*Error: /, "");

/** Runs a sign-in or the lookup of a saved connection; returns its endpoint. */
async function connect(action: "connection" | "sign-in") {
  const value: Hosting | null = JSON.parse(await invoke({ action }));
  setHosting(value ?? undefined);
  // Not read back from hosting(): Solid applies the write after this returns.
  return value?.endpoint ?? "";
}

/** Looks up the saved connection; returns its endpoint, or "" without one. */
export async function loadConnection() {
  try {
    const endpoint = await connect("connection");
    if (!working()) setStatus("");
    return endpoint;
  } catch (error) {
    setStatus(message(error));
    return connectedEndpoint();
  }
}

/** Runs a Cloudflare request, showing its progress and result in the card. */
async function work(progress: string, task: () => Promise<string>) {
  setWorking(true);
  setStatus(progress);
  try {
    setStatus(await task());
  } catch (error) {
    setStatus(message(error));
  } finally {
    setWorking(false);
  }
}
const approve = "Approve access in your browser to continue.";
const signIn = () =>
  work(approve, async () => {
    await connect("sign-in");
    return "Connected. A new address can take a minute to start working.";
  });
const updateWorker = () =>
  work(approve, () => invoke({ action: "update-worker" }));
const checkConnection = () =>
  work("Checking the connection…", () =>
    invoke({ action: "check" }).catch(() => {
      throw Error(
        "Could not reach the Worker. Wait a minute, then check that its workers.dev address is enabled in Cloudflare.",
      );
    }),
  );

function Status() {
  return (
    <Show when={status()}>
      <div role="status" class="border-t border-(--publish-line) px-4 py-2.5 text-[12px] text-fg-muted wrap-anywhere">
        {status()}
      </div>
    </Show>
  );
}

function ConnectedAccount() {
  const account = connectedAccount;
  return (
    <div class="flex flex-wrap items-center gap-3 p-4">
      <div class="grid size-10 place-items-center rounded-[11px] bg-[color-mix(in_srgb,#f6821f_15%,transparent)] text-[color:light-dark(#bc5200,#ffa64e)]">
        <Icon icon={Cloud} size={23} />
      </div>
      <div class="grid min-w-0 flex-[1_1_190px] gap-0.5">
        <strong class="text-[14px] font-semibold">
          {account()?.name || hosting()?.endpoint || "Cloudflare"}
        </strong>
        <span class="flex flex-wrap items-center gap-x-1.5 text-[12px] text-fg-muted">
          <span
            class="flex items-center gap-1 font-medium text-warning data-[ready=true]:text-success"
            data-ready={hosting() ? "true" : "false"}
          >
            <Icon icon={hosting() ? CircleCheck : TriangleAlert} size={13} />
            {hosting() ? "Connected" : "Setup incomplete"}
          </span>
          <Show when={account()}>
            <span>· Account ending in {account()!.id.slice(-6)}</span>
          </Show>
        </span>
      </div>
    </div>
  );
}

export function HostingDetails() {
  return (
    <section class="overflow-hidden rounded-md border border-(--publish-line) bg-current/3 leading-[1.5] [--publish-line:color-mix(in_srgb,currentColor_12%,transparent)]">
      <ConnectedAccount />
      <Show when={hosting()?.endpoint}>
        <div class="flex flex-wrap items-center gap-2 border-t border-(--publish-line) px-4 py-2.5 text-[12px] text-fg-muted">
          <span class="min-w-0 basis-full wrap-anywhere">{hosting()?.endpoint}</span>
          <Button size="xs" variant="ghost" class="-ml-2" disabled={working()} onClick={() => void checkConnection()}>
            Check connection
          </Button>
          <Button size="xs" variant="ghost" disabled={working()} onClick={() => void updateWorker()}>
            Update Worker
          </Button>
        </div>
      </Show>
      <Status />
    </section>
  );
}

export function Connection() {
  return (
    <section class="overflow-hidden rounded-md border border-(--publish-line) bg-current/3 leading-[1.5] [--publish-line:color-mix(in_srgb,currentColor_12%,transparent)]">
      <div class="flex flex-wrap items-center gap-3 p-4">
        <div class="grid size-10 place-items-center rounded-[11px] bg-[color-mix(in_srgb,#f6821f_15%,transparent)] text-[color:light-dark(#bc5200,#ffa64e)]">
          <Icon icon={Cloud} size={23} />
        </div>
        <div class="grid min-w-0 flex-[1_1_190px] gap-0.5">
          <strong class="text-[14px] font-semibold">Cloudflare</strong>
          <span class="text-[12px] text-fg-muted">
            Host your notes with one Worker and Workers KV storage. Works on
            the free plan.
          </span>
        </div>
        <Button
          variant="primary"
          disabled={working()}
          onClick={() => void signIn()}
        >
          {working() ? "Connecting…" : "Sign in with Cloudflare"}
        </Button>
      </div>
      <Status />
    </section>
  );
}
