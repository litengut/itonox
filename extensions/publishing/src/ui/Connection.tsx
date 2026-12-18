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
    <div class="publish-identity">
      <div class="publish-cloud">
        <Icon icon={Cloud} size={23} />
      </div>
      <div class="publish-account-name">
        <strong>
          {account()?.name || hosting()?.endpoint || "Cloudflare"}
        </strong>
        <span>
          Cloudflare
          {account() ? " · Account ending in " + account()!.id.slice(-6) : ""}
        </span>
      </div>
      <span class="publish-state" data-ready={!!hosting()}>
        <Icon icon={hosting() ? CircleCheck : TriangleAlert} size={14} />
        {hosting() ? "Connected" : "Setup incomplete"}
      </span>
    </div>
  );
}

export function HostingDetails() {
  return (
    <section class="publish-account">
      <ConnectedAccount />
      <Show when={hosting()?.endpoint}>
        <div class="publish-address">{hosting()?.endpoint}</div>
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
    <section class="publish-account">
      <div class="publish-welcome">
        <div class="publish-cloud">
          <Icon icon={Cloud} size={23} />
        </div>
        <div class="publish-account-name">
          <strong>Cloudflare</strong>
          <span>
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
        <div role="status" class="publish-feedback">
          {status() || lookupError()}
        </div>
      </Show>
    </section>
  );
}
