/** @jsxImportSource @solidjs/web */
import { createSignal, Show } from "solid-js";
import { itonox } from "@itonox/core/bridge";
import { Button } from "@itonox/ui/Button";

const invoke = (request: Record<string, string>) =>
  itonox.interactive.website(request);
export function Connection(props: { connected: (origin: string) => void }) {
  const [account, setAccount] = createSignal("");
  const [token, setToken] = createSignal("");
  const [endpoint, setEndpoint] = createSignal("");
  const [secret, setSecret] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [status, setStatus] = createSignal("");
  const [existing, setExisting] = createSignal(false);
  const [advanced, setAdvanced] = createSignal(false);
  const oauth = () => !advanced();
  const visit = (url: string) =>
    void invoke({ action: "visit", url }).catch((e) => setStatus(String(e)));
  async function connect() {
    const id = account().trim();
    if (
      !oauth() &&
      !existing() &&
      !confirm(
        "Create one shared Worker and one private R2 bucket in account " +
          id +
          "? Cloudflare usage charges may apply. This does not publish any notes.",
      )
    )
      return;
    setBusy(true);
    setStatus(
      existing()
        ? "Checking your publishing key…"
        : oauth()
        ? "Approve in your browser, then choose an account if prompted. Nox will set up hosting automatically."
        : "Creating storage and deploying your shared Worker…",
    );
    try {
      const origin = await invoke(
        oauth()
          ? { action: "sign-in" }
          : existing()
          ? {
              action: "connect",
              endpoint: endpoint().trim().replace(/\/$/, ""),
              secret: secret().trim(),
            }
          : {
              action: "setup",
              account: id,
              token: token().trim(),
            },
      );
      props.connected(origin);
    } catch (e) {
      setStatus(String(e).replace(/^.*Error: /, ""));
    } finally {
      setBusy(false);
      setToken("");
      setSecret("");
    }
  }
  return (
    <fieldset class="publish-fields publish-connect" disabled={busy()}>
      <Show when={oauth()}>
        <Button
          variant="primary"
          disabled={busy()}
          onClick={() => void connect()}
        >
          Sign in with Cloudflare
        </Button>
        <p>
          Signing in sets up one shared Worker and private R2 storage for your
          notes. Cloudflare usage charges may apply. Nothing is published until
          you choose Publish.
        </p>
      </Show>
      <Show when={advanced()}>
        <Show
          when={!existing()}
          fallback={
            <>
              <label>
                Worker address
                <input
                  type="url"
                  placeholder="https://nox-notes.example.workers.dev"
                  value={endpoint()}
                  onInput={(e) => setEndpoint(e.currentTarget.value)}
                />
              </label>
              <label>
                Publishing key
                <input
                  type="password"
                  value={secret()}
                  onInput={(e) => setSecret(e.currentTarget.value)}
                />
              </label>
              <p>
                Use the PUBLISH_KEY you set when deploying the Nox Worker. Nox
                encrypts this key on this device.
              </p>
            </>
          }
        >
          <strong>1. Choose your account</strong>
          <p>
            Open Cloudflare, select your account and copy its account ID. Enable
            R2 storage and activate your workers.dev address under Workers &amp;
            Pages.
          </p>
          <Button
            size="sm"
            onClick={() => visit("https://dash.cloudflare.com/")}
          >
            Open Cloudflare dashboard ↗
          </Button>
          <label>
            Account ID
            <input
              placeholder="32 characters"
              value={account()}
              onInput={(e) => setAccount(e.currentTarget.value)}
            />
          </label>
          <strong>2. Create a setup token</strong>
          <p>
            Choose Create Token → Custom token. Under Account, grant Edit for
            Workers Scripts and Workers R2 Storage. Limit access to the account
            above. Create the token and paste it here.
          </p>
          <Button
            size="sm"
            onClick={() =>
              visit("https://dash.cloudflare.com/profile/api-tokens")
            }
          >
            Open API tokens ↗
          </Button>
          <label>
            API token
            <input
              type="password"
              autocomplete="off"
              placeholder="Used once for setup"
              value={token()}
              onInput={(e) => setToken(e.currentTarget.value)}
            />
          </label>
          <p>
            Nox creates a Worker and a private bucket. Only the generated
            publishing key is saved, encrypted on this device. You can revoke
            the setup token afterward.
          </p>
        </Show>
        <Button
          variant="primary"
          disabled={
            existing() ? !endpoint() || !secret() : !account() || !token()
          }
          onClick={() => void connect()}
        >
          {existing() ? "Connect existing Worker" : "Set up Cloudflare"}
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            setExisting(!existing());
            setStatus("");
          }}
        >
          {existing() ? "Create a new Worker" : "I already have a Nox Worker"}
        </Button>
      </Show>
      <Show when={status() || advanced()}>
        <Button
          variant="ghost"
          onClick={() => {
            setAdvanced(!advanced());
            setExisting(false);
            setStatus("");
          }}
        >
          {advanced() ? "Back to sign-in" : "Other connection options"}
        </Button>
      </Show>
      <Show when={status()}>
        <div role="status">{status()}</div>
      </Show>
    </fieldset>
  );
}
