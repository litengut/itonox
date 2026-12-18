import { safeStorage, shell } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import type { GitHubSignIn } from "../types";

/**
 * Public client id of the Nox GitHub OAuth App (device flow enabled). Device
 * flow needs no client secret and no redirect, so it is safe to ship.
 */
const clientId = process.env.NOX_GITHUB_CLIENT ?? "Ov23li79ChreaQzbfLT6";
/** The private repository notes sync to, created on first sign-in. */
const repoName = "nox-notes";

type Saved = { token: string; login: string };

async function api<T>(url: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  const { token, ...rest } = init;
  const response = await fetch(url, {
    ...rest,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": "Nox",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error_description?: string;
      message?: string;
    } | null;
    const detail = body?.error_description ?? body?.message;
    const error = Error(
      detail ? `GitHub: ${detail}` : `GitHub answered ${response.status}.`,
    ) as Error & { status: number };
    error.status = response.status;
    throw error;
  }
  return (await response.json()) as T;
}

/** GitHub sign-in for Git sync: device flow, token kept in secure storage. */
export function createGitHub(userData: string) {
  const file = path.join(userData, "github.bin");
  let pending: { deviceCode: string; interval: number; expires: number } | undefined;

  async function read(): Promise<Saved | undefined> {
    const raw = await fs.readFile(file).catch(() => undefined);
    if (!raw || !safeStorage.isEncryptionAvailable()) return;
    try {
      return JSON.parse(safeStorage.decryptString(raw)) as Saved;
    } catch {
      return;
    }
  }

  /** Asks GitHub for a code, opens the browser, and returns the code to show. */
  async function start(): Promise<GitHubSignIn> {
    if (!clientId) throw Error("This build has no GitHub sign-in registration.");
    if (!safeStorage.isEncryptionAvailable())
      throw Error("Unlock secure storage to sign in with GitHub.");
    const code = await api<{
      device_code: string;
      user_code: string;
      verification_uri: string;
      interval: number;
      expires_in: number;
    }>("https://github.com/login/device/code", {
      method: "POST",
      body: JSON.stringify({ client_id: clientId, scope: "repo" }),
    });
    pending = {
      deviceCode: code.device_code,
      interval: code.interval,
      expires: Date.now() + code.expires_in * 1000,
    };
    void shell.openExternal(code.verification_uri);
    return { userCode: code.user_code, url: code.verification_uri };
  }

  /** Waits until the code is approved in the browser, then saves the token. */
  async function finish(): Promise<string> {
    const flow = pending;
    if (!flow) throw Error("Start signing in with GitHub first.");
    let interval = flow.interval;
    while (pending === flow) {
      if (Date.now() > flow.expires) throw Error("Sign-in timed out. Try again.");
      await new Promise((resolve) => setTimeout(resolve, interval * 1000));
      const result = await api<{ access_token?: string; error?: string; interval?: number }>(
        "https://github.com/login/oauth/access_token",
        {
          method: "POST",
          body: JSON.stringify({
            client_id: clientId,
            device_code: flow.deviceCode,
            grant_type: "urn:ietf:params:oauth:grant-type:device_code",
          }),
        },
      );
      if (result.access_token) {
        pending = undefined;
        const token = result.access_token;
        const { login } = await api<{ login: string }>("https://api.github.com/user", { token });
        await fs.mkdir(userData, { recursive: true, mode: 0o700 });
        await fs.writeFile(file, safeStorage.encryptString(JSON.stringify({ token, login })), {
          mode: 0o600,
        });
        return login;
      }
      if (result.error === "slow_down") interval = result.interval ?? interval + 5;
      else if (result.error === "access_denied") throw Error("GitHub sign-in was cancelled.");
      else if (result.error === "expired_token") throw Error("Sign-in timed out. Try again.");
      else if (result.error !== "authorization_pending")
        throw Error(`GitHub sign-in failed: ${result.error}`);
    }
    throw Error("GitHub sign-in was cancelled.");
  }

  /** Finds or creates the private notes repository and returns its URL. */
  async function repository(): Promise<string> {
    const saved = await read();
    if (!saved) throw Error("Sign in with GitHub first.");
    const { token, login } = saved;
    try {
      await api(`https://api.github.com/repos/${login}/${repoName}`, { token });
    } catch (error) {
      if ((error as { status?: number }).status !== 404) throw error;
      await api("https://api.github.com/user/repos", {
        method: "POST",
        token,
        body: JSON.stringify({
          name: repoName,
          private: true,
          description: "Notes synced by Nox",
        }),
      });
    }
    return `https://github.com/${login}/${repoName}.git`;
  }

  /** Git config that authenticates HTTPS requests to GitHub, kept out of argv. */
  async function gitEnv(): Promise<Record<string, string>> {
    const saved = await read();
    if (!saved) return {};
    const basic = Buffer.from(`x-access-token:${saved.token}`).toString("base64");
    return {
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "http.https://github.com/.extraheader",
      GIT_CONFIG_VALUE_0: `Authorization: Basic ${basic}`,
    };
  }

  return {
    start,
    finish,
    cancel: () => void (pending = undefined),
    repository,
    gitEnv,
    account: async () => (await read())?.login ?? null,
    signOut: () => fs.rm(file, { force: true }),
  };
}
