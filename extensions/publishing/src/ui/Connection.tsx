/** @jsxImportSource @solidjs/web */
import { createSignal, Show } from "solid-js";
import { Cloud, TriangleAlert, ExternalLink, CircleCheck } from "lucide";
import { Icon } from "@itonox/ui/Icon";
import { invoke } from "../client";
import { Button } from "@itonox/ui/Button";

type Account = { id: string; name: string };
type Hosting = { endpoint: string; account?: Account };
type Activation = { needsR2: true; account: Account; canRetry: boolean };
const [activation, setActivation] = createSignal<Activation | undefined>(
  undefined,
  { ownedWrite: true },
);
const [hosting, setHosting] = createSignal<Hosting | undefined>(undefined, {
  ownedWrite: true,
});
export const connectedAccount = () => hosting()?.account;
const [lookupError, setLookupError] = createSignal("", { ownedWrite: true });
const message = (error: unknown) => String(error).replace(/^.*Error: /, "");

export async function loadConnection(
  action: "connection" | "sign-in" | "retry-r2" = "connection",
) {
  setLookupError("");
  const result = await invoke({ action }).catch((error) => {
    if (action === "connection") setLookupError(message(error));
    throw error;
  });
  const value: Hosting | Activation | null = JSON.parse(result);
  setActivation(value && "needsR2" in value ? value : undefined);
  setHosting(value && "endpoint" in value ? value : undefined);
  return hosting()?.endpoint ?? "";
}

export function ConnectedAccount() {
  const account = () => activation()?.account ?? connectedAccount();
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
      <span
        class="publish-state"
        data-ready={!!hosting() || activation()?.canRetry}
      >
        <Icon
          icon={
            hosting() || activation()?.canRetry ? CircleCheck : TriangleAlert
          }
          size={14}
        />
        {hosting()
          ? "Connected"
          : activation()?.canRetry
          ? "Signed in"
          : "Setup incomplete"}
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
    const retry = !!activation();
    setBusy(true);
    setStatus(
      retry && activation()?.canRetry
        ? "Checking R2 storage…"
        : "Approve access in your browser to continue.",
    );
    try {
      const endpoint = await loadConnection(retry ? "retry-r2" : "sign-in");
      if (endpoint) props.connected(endpoint);
      else
        setStatus(
          retry
            ? "Cloudflare still reports that R2 is disabled. Try again after activation."
            : "",
        );
    } catch (error) {
      setStatus(message(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section class="publish-account">
      <Show
        when={activation()}
        fallback={
          <div class="publish-welcome">
            <div class="publish-cloud">
              <Icon icon={Cloud} size={23} />
            </div>
            <div class="publish-account-name">
              <strong>Cloudflare</strong>
              <span>
                Host your notes with one Worker and private R2 storage. Usage
                charges may apply.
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
        }
      >
        {(pending) => (
          <>
            <ConnectedAccount />
            <div class="publish-warning" role="alert">
              <Icon icon={TriangleAlert} size={17} />
              <div>
                <strong>R2 storage is not enabled</strong>
                <p>
                  Enable R2 for this account to publish websites. Cloudflare may
                  ask for a payment method. Usage above the free allowance is
                  billed.
                </p>
                <div class="publish-actions">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      void invoke({
                        action: "visit",
                        url:
                          "https://dash.cloudflare.com/" +
                          pending().account.id +
                          "/r2/overview",
                      }).catch((e) => setStatus(message(e)))
                    }
                  >
                    Enable R2 in Cloudflare{" "}
                    <Icon icon={ExternalLink} size={13} />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy()}
                    onClick={() => void connect()}
                  >
                    {busy()
                      ? "Checking…"
                      : pending().canRetry
                      ? "Continue setup"
                      : "Sign in to continue"}
                  </Button>
                </div>
              </div>
            </div>
          </>
        )}
      </Show>
      <Show when={status() || lookupError()}>
        <div role="status" class="publish-feedback">
          {status() || lookupError()}
        </div>
      </Show>
    </section>
  );
}
