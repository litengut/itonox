/** @jsxImportSource @solidjs/web */
import { createSignal, Show } from "solid-js";
import { itonox } from "@itonox/core/bridge";
import { Button } from "@itonox/ui/Button";

type Hosting = { endpoint: string; account?: { id: string; name: string } };
const [hosting, setHosting] = createSignal<Hosting | undefined>(undefined, {
  ownedWrite: true,
});
export const connectedAccount = () => hosting()?.account;

export async function loadConnection(
  action: "connection" | "sign-in" = "connection",
) {
  const value: Hosting = JSON.parse(
    await itonox.interactive.website({ action }),
  );
  setHosting(value);
  return value.endpoint;
}

export function ConnectedAccount() {
  return (
    <div class="publish-account">
      <span>Cloudflare · Connected</span>
      <strong>{connectedAccount()?.name || hosting()?.endpoint}</strong>
      <Show when={connectedAccount()}>
        {(account) => (
          <p>
            {hosting()?.endpoint} · Account ending in {account().id.slice(-6)}
          </p>
        )}
      </Show>
    </div>
  );
}

export function Connection(props: { connected: (origin: string) => void }) {
  const [busy, setBusy] = createSignal(false);
  const [status, setStatus] = createSignal("");
  async function connect() {
    setBusy(true);
    setStatus(
      "Approve in your browser, then choose an account if prompted. Nox will set up hosting automatically.",
    );
    try {
      props.connected(await loadConnection("sign-in"));
    } catch (e) {
      setStatus(String(e).replace(/^.*Error: /, ""));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div class="publish-fields">
      <Button
        variant="primary"
        disabled={busy()}
        onClick={() => void connect()}
      >
        {busy() ? "Connecting…" : "Sign in with Cloudflare"}
      </Button>
      <p>
        Signing in sets up one shared Worker and private R2 storage for your
        notes. Cloudflare usage charges may apply. Nothing is published until
        you choose Publish.
      </p>
      <Show when={status()}>
        <div role="status">{status()}</div>
      </Show>
    </div>
  );
}
