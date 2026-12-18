import { Menu, shell } from "electron";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";

// Public registration data supplied by the app distributor. No client secret.
declare const NOX_CF_CLIENT: string;
declare const NOX_CF_SCOPES: string;
const redirect = "http://127.0.0.1:49173/cloudflare/callback";
const issuer = "https://dash.cloudflare.com/oauth2/";
export const oauthReady = Boolean(NOX_CF_CLIENT && NOX_CF_SCOPES);
const nonce = () => randomBytes(32).toString("base64url");

export async function cloudflareSignIn() {
  if (!oauthReady)
    throw Error("This build has no Cloudflare OAuth registration.");
  const state = nonce();
  const verifier = nonce();
  const params = new URLSearchParams({
    client_id: NOX_CF_CLIENT,
    response_type: "code",
    redirect_uri: redirect,
    scope: NOX_CF_SCOPES,
    state,
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  const server = createServer();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const code = await new Promise<string>((resolve, reject) => {
      timeout = setTimeout(
        () => reject(Error("Sign-in timed out. Try again.")),
        180000,
      );
      server.on("error", () =>
        reject(
          Error(
            "Cannot start sign-in. Close any other sign-in window and try again.",
          ),
        ),
      );
      server.on("request", (req, res) => {
        const url = new URL("http://127.0.0.1:49173/" + req.url?.slice(1));
        if (
          req.method !== "GET" ||
          req.headers.host !== "127.0.0.1:49173" ||
          url.origin + url.pathname !== redirect ||
          url.searchParams.get("state") !== state
        ) {
          res.writeHead(400).end();
          return;
        }
        const value = url.searchParams.get("code");
        res
          .writeHead(200, {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "no-store",
            "Referrer-Policy": "no-referrer",
            Connection: "close",
          })
          .end("Return to Nox to finish setup. You can close this tab.");
        if (value) resolve(value);
        else reject(Error("Cloudflare sign-in was cancelled or denied."));
      });
      server.listen(
        49173,
        "127.0.0.1",
        () => void shell.openExternal(issuer + "auth?" + params).catch(reject),
      );
    });
    server.close();
    const res = await fetch(issuer + "token", {
      method: "POST",
      redirect: "error",
      body: new URLSearchParams({
        client_id: NOX_CF_CLIENT,
        grant_type: "authorization_code",
        code,
        redirect_uri: redirect,
        code_verifier: verifier,
      }),
    });
    const data = (await res.json()) as { access_token?: string };
    if (!res.ok || !data.access_token)
      throw Error("Cloudflare could not complete sign-in. Please try again.");
    return data.access_token;
  } finally {
    clearTimeout(timeout);
    if (server.listening) server.close();
  }
}

/** Keep the OAuth bearer token and account discovery in the main process. */
export async function publishingAccount(token: string) {
  const accounts: { id: string; name: string }[] = [];
  for (let page = 1; ; page++) {
    const response = await fetch(
      "https://api.cloudflare.com/client/v4/accounts?per_page=50&page=" + page,
      { headers: { Authorization: "Bearer " + token }, redirect: "error" },
    );
    const data = (await response.json()) as {
      success: boolean;
      result: { id: string; name: string }[];
      result_info?: { total_pages: number };
    };
    if (!response.ok || !data.success || !Array.isArray(data.result))
      throw Error(
        "Cloudflare could not list your accounts. Check your account permissions and sign in again.",
      );
    accounts.push(...data.result);
    if (page >= (data.result_info?.total_pages ?? 1)) break;
  }
  if (!accounts.length)
    throw Error(
      "No Cloudflare account is available for this login. Try another account.",
    );
  if (accounts.length === 1) return accounts[0];

  return new Promise<{ id: string; name: string }>((resolve, reject) => {
    const menu = Menu.buildFromTemplate(
      accounts.map(({ id, name }) => ({
        label: name + " · " + id.slice(-6),
        click: () => resolve({ id, name }),
      })),
    );
    menu.popup({
      callback: () =>
        setImmediate(() => reject(Error("Account selection cancelled."))),
    });
  });
}
