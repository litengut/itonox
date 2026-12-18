/** @jsxImportSource @solidjs/web */
import { createSignal, Show } from "solid-js";
import { itonox } from "@itonox/core/bridge";
import { Button } from "@itonox/ui/Button";

type Hosting = { endpoint: string; account?: { id: string; name: string } };
const [activation, setActivation] = createSignal<Hosting["account"]>(
  undefined,
  { ownedWrite: true },
);
const [hosting, setHosting] = createSignal<Hosting | undefined>(undefined, {
  ownedWrite: true,
});
export const connectedAccount = () => hosting()?.account;

export async function loadConnection(
  action: "connection" | "sign-in" | "retry-r2" = "connection",
) {
  const value:
    | Hosting
    | { needsR2: true; account: NonNullable<Hosting["account"]> } = JSON.parse(
    await itonox.interactive.website({ action }),
  );
  if ("needsR2" in value) {
    setActivation(value.account);
    return "";
  }
  setActivation(undefined);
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
      activation()
        ? "Checking R2 activation…"
        : "Approve in your browser, then choose an account if prompted. Nox will set up hosting automatically.",
    );
    try {
      const retry = !!activation();
      const endpoint = await loadConnection(retry ? "retry-r2" : "sign-in");
      if (endpoint) props.connected(endpoint);
      else
        setStatus(
          retry
            ? "Cloudflare still reports R2 is inactive. Finish checkout, then try again."
            : "",
        );
    } catch (e) {
      setStatus(String(e).replace(/^.*Error: /, ""));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div class="publish-fields">
      <Show when={activation()}>
        {(account) => (
          <div class="publish-account">
            <span>Signed in to Cloudflare</span>
            <strong>{account().name}</strong>
            <p>
              Enable R2 storage to finish setup. Cloudflare requires a one-time
              checkout and may ask for a payment method. Usage above the free
              allowance is billed.
            </p>
            <Button
              disabled={busy()}
              onClick={() =>
                void itonox.interactive
                  .website({
                    action: "visit",
                    url:
                      "https://dash.cloudflare.com/" +
                      account().id +
                      "/r2/overview",
                  })
                  .catch((e) => setStatus(String(e)))
              }
            >
              Open Cloudflare R2 ↗
            </Button>
            <p>
              After checkout, return here. Nox will create the bucket for you.
            </p>
          </div>
        )}
      </Show>
      <Button
        variant="primary"
        disabled={busy()}
        onClick={() => void connect()}
      >
        {busy()
          ? "Connecting…"
          : activation()
          ? "Continue setup"
          : "Sign in with Cloudflare"}
      </Button>
      <Show when={!activation()}>
        <p>
          Signing in sets up one shared Worker and private R2 storage for your
          notes. Cloudflare usage charges may apply. Nothing is published until
          you choose Publish.
        </p>
      </Show>
      <Show when={status()}>
        <div role="status">{status()}</div>
      </Show>
    </div>
  );
}
