import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

export class R2ActivationRequired extends Error {}

function cloudflare(account: string, token: string) {
  async function api(
    route: string,
    step: string,
    method = "GET",
    body?: FormData | object,
  ) {
    const multipart = body instanceof FormData;
    const res = await fetch(
      "https://api.cloudflare.com/client/v4/accounts/" + account + route,
      {
        method,
        redirect: "error",
        headers: {
          Authorization: "Bearer " + token,
          ...(multipart ? {} : { "Content-Type": "application/json" }),
        },
        body: multipart ? body : JSON.stringify(body),
      },
    );
    const data = (await res.json()) as {
      success: boolean;
      result: { subdomain?: string };
      errors?: { message: string }[];
    };
    if (
      route === "/r2/buckets" &&
      data.errors?.some(({ message }) =>
        /enable R2 through the Cloudflare dashboard/i.test(message),
      )
    ) {
      throw new R2ActivationRequired();
    }
    if (!res.ok || !data.success)
      throw Error(
        step +
          ". " +
          (data.errors?.[0]?.message ||
            "Check account ID and token permissions."),
      );
    return data.result;
  }
  return api;
}

/** Uploads the bundled Worker with its bindings, keeping the publishing key. */
async function uploadWorker(
  api: ReturnType<typeof cloudflare>,
  name: string,
  secret: string,
  step: string,
) {
  const source = await readFile(
    resolve(import.meta.dirname, "publishing-worker.mjs"),
  );
  const form = new FormData();
  form.set(
    "metadata",
    JSON.stringify({
      main_module: "worker.mjs",
      compatibility_date: "2026-01-01",
      bindings: [
        { type: "r2_bucket", name: "SITES", bucket_name: name },
        { type: "secret_text", name: "PUBLISH_KEY", text: secret },
        {
          type: "ratelimit",
          name: "LOGIN",
          namespace_id: "1001",
          simple: { limit: 5, period: 60 },
        },
      ],
    }),
  );
  form.set(
    "worker.mjs",
    new Blob([new Uint8Array(source)], {
      type: "application/javascript+module",
    }),
    "worker.mjs",
  );
  await api("/workers/scripts/" + name, step, "PUT", form);
}

/** Replaces the deployed Worker code with the version bundled in this app. */
export async function updateWorker(
  account: string,
  token: string,
  endpoint: string,
  secret: string,
) {
  const name = new URL(endpoint).hostname.split(".")[0];
  if (!/^nox-notes-[a-f0-9]+$/.test(name))
    throw Error("This connection was not created by Nox.");
  await uploadWorker(
    cloudflare(account, token),
    name,
    secret,
    "Worker update failed. Check Workers Scripts edit permission",
  );
  return "Worker updated.";
}

export async function provision(
  account: string,
  token: string,
  remember: (endpoint: string, secret: string) => Promise<void>,
) {
  if (!/^[a-f0-9]{32}$/.test(account) || !token.trim())
    throw Error(
      "Enter the 32-character account ID and a Cloudflare API token.",
    );
  const name = "nox-notes-" + randomBytes(5).toString("hex");
  const secret = randomBytes(32).toString("hex");
  const api = cloudflare(account, token);
  const { subdomain } = await api(
    "/workers/subdomain",
    "Open Workers & Pages in Cloudflare and activate your workers.dev subdomain",
  );
  if (!subdomain || !/^[a-z0-9-]+$/.test(subdomain))
    throw Error(
      "Activate your workers.dev subdomain in Workers & Pages first.",
    );
  const endpoint = "https://" + name + "." + subdomain + ".workers.dev";
  await api(
    "/r2/buckets",
    "Cloudflare could not create the private storage bucket",
    "POST",
    { name },
  );
  await uploadWorker(
    api,
    name,
    secret,
    "Storage " +
      name +
      " was created. Worker upload failed. Check Workers Scripts edit permission",
  );
  await remember(endpoint, secret);
  await api(
    "/workers/scripts/" + name + "/subdomain",
    "Worker created. Enable its workers.dev address under Settings → Domains & Routes, then check the connection",
    "POST",
    { enabled: true, previews_enabled: false },
  );
  return endpoint;
}
