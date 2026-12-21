/** @jsxImportSource @solidjs/web */
import { createSignal, Show } from "solid-js";
import { Cloud, TriangleAlert, CircleCheck } from "lucide";
import { Icon } from "@itonox/ui/Icon";
import { invoke } from "../client";
import { Button } from "@itonox/ui/Button";

type Account = { id: string; name: string };
type Hosting = { endpoint: string; account?: Account };
const [hosting, setHosting] = createSignal<Hosting | undefined>(undefined, {
  ownedWrite: true,
});
export const connectedAccount = () => hosting()?.account;
const [lookupError, setLookupError] = createSignal("", { ownedWrite: true });
const message = (error: unknown) => String(error).replace(/^.*Error: /, "");

export async function loadConnection(
  action: "connection" | "sign-in" = "connection",
) {
  setLookupError("");
  const result = await invoke({ action }).catch((error) => {
    if (action === "connection") setLookupError(message(error));
    throw error;
  });
  const value: Hosting | null = JSON.parse(result);
  setHosting(value ?? undefined);
  return hosting()?.endpoint ?? "";
}

export function ConnectedAccount() {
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
        <span class="text-[12px] text-fg-muted">
          Cloudflare
          {account() ? " · Account ending in " + account()!.id.slice(-6) : ""}
        </span>
      </div>
      <span
        class="flex flex-wrap items-center gap-[5px] text-[12px] font-medium text-warning data-[ready=true]:text-success"
        data-ready={!!hosting()}>
        <Icon icon={hosting() ? CircleCheck : TriangleAlert} size={14} />
        {hosting() ? "Connected" : "Setup incomplete"}
      </span>
    </div>
  );
}

export function HostingDetails() {
  return (
    <section class="overflow-hidden rounded-md border border-(--publish-line) bg-current/3 leading-[1.5] [--publish-line:color-mix(in_srgb,currentColor_12%,transparent)]">
      <ConnectedAccount />
      <Show when={hosting()?.endpoint}>
        <div class="border-t border-(--publish-line) px-4 py-2.5 text-[12px] text-fg-muted">{hosting()?.endpoint}</div>
      </Show>
    </section>
  );
}

export function Connection(props: { connected: (origin: string) => void }) {
  const [busy, setBusy] = createSignal(false);
  const [status, setStatus] = createSignal("");
  async function connect() {
    setBusy(true);
    setStatus("Approve access in your browser to continue.");
    try {
      const endpoint = await loadConnection("sign-in");
      setStatus("");
      if (endpoint) props.connected(endpoint);
    } catch (error) {
      setStatus(message(error));
    } finally {
      setBusy(false);
    }
  }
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
          disabled={busy()}
          onClick={() => void connect()}
        >
          {busy() ? "Connecting…" : "Sign in with Cloudflare"}
        </Button>
      </div>
      <Show when={status() || lookupError()}>
        <div role="status" class="border-t border-(--publish-line) px-4 py-2.5 text-[12px] text-fg-muted">
          {status() || lookupError()}
        </div>
      </Show>
    </section>
  );
}
