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
  const [available, setAvailable] = createSignal(false);
  const [manual, setManual] = createSignal(false);
  const oauth = () => available() && !manual();
  void invoke({ action: "oauth-ready" })
    .then((v) => setAvailable(v === "yes"))
    .catch(() => {});
  const visit = (url: string) =>
    void invoke({ action: "visit", url }).catch((e) => setStatus(String(e)));
  async function connect() {
    const id = account().trim();
    if (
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
        ? "Approve the request in your browser. Nox will then set up hosting."
        : "Creating storage and deploying your shared Worker…",
    );
    try {
      const origin = await invoke(
        existing()
          ? {
              action: "connect",
              endpoint: endpoint().trim().replace(/\/$/, ""),
              secret: secret().trim(),
            }
          : {
              action: oauth() ? "sign-in" : "setup",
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
      <strong>Connect Cloudflare</strong>
      <p>
        Set up hosting once for all your notes. You can export a ZIP without
        connecting.
      </p>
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
        <Button size="sm" onClick={() => visit("https://dash.cloudflare.com/")}>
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
        <Show when={oauth()}>
          <strong>2. Authorize Nox</strong>
          <p>
            Sign in through your browser and approve access to Workers and R2.
            Nox uses that authorization once to create hosting and stores the
            publishing key encrypted on this device.
          </p>
        </Show>
        <Show when={!oauth()}>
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
        <Show when={available()}>
          <Button variant="ghost" onClick={() => setManual(!manual())}>
            {oauth() ? "Use an API token instead" : "Use browser sign-in"}
          </Button>
        </Show>
      </Show>
      <Button
        variant="primary"
        disabled={
          existing()
            ? !endpoint() || !secret()
            : !account() || (!oauth() && !token())
        }
        onClick={() => void connect()}
      >
        {existing()
          ? "Connect existing Worker"
          : oauth()
          ? "Sign in with Cloudflare"
          : "Set up Cloudflare"}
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
      <Show when={status()}>
        <div role="status">{status()}</div>
      </Show>
    </fieldset>
  );
}
