import { publishingCredentials } from "./credentials";
import { defineMainExtension } from "@nox/core/mainExtensions";
import type { HostClient } from "@nox/core/hostClient";
import { assertAssetName, assertNoteId } from "@nox/library";
import { pathToFileURL } from "node:url";
import {
  type BrowserWindow,
  dialog,
  net,
  shell,
} from "electron";
import { cloudflareSignIn, publishingAccount } from "./cloudflareSignIn";
import { provision, updateWorker } from "./setupPublishing";
import { zipSync, strToU8 } from "fflate";
import fs from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";

let provisioning = false;
export const publishingMainExtension = defineMainExtension({
  id: "publishing",
  activateMain(ext) {
    const credentials = publishingCredentials(ext.userData);
    const focusWindow = (client: HostClient) =>
      (ext.nativeWindow?.(client) as BrowserWindow | null | undefined)?.focus();
    ext.handle(
      "assets",
      async (id: string, names: string[]) => {
        const library = ext.library();
        assertNoteId(id);
        const files = await Promise.all(
          names.map(async (name) => {
            const file = library.assetPath(id, assertAssetName(name));
            const response = await net.fetch(pathToFileURL(file).href);
            if (!response.ok) throw Error("Cannot read " + name);
            const mime =
              response.headers.get("content-type") ||
              "application/octet-stream";
            const data = Buffer.from(await response.arrayBuffer()).toString(
              "base64",
            );
            return [name, `data:${mime};base64,${data}`];
          }),
        );
        return Object.fromEntries(files);
      },
      { queued: true },
    );
    ext.handle(
      "action",
      async (client: HostClient, input: Record<string, string>) => {
        const { action, html } = input;
        if (action === "visit") {
          const url = new URL(input.url);
          if (url.protocol !== "https:") throw Error("Invalid website");
          await shell.openExternal(url.href);
          return "Opened website";
        }
        if (action === "export") {
          const { filePath } = await dialog.showSaveDialog({
            defaultPath: "website.zip",
            filters: [{ name: "Website", extensions: ["zip"] }],
          });
          if (!filePath) return "Cancelled";
          const temp = filePath + "." + randomUUID();
          try {
            await fs.writeFile(
              temp,
              zipSync({ "index.html": strToU8(html) }, { level: 4 }),
            );
            await fs.rename(temp, filePath);
          } finally {
            await fs.rm(temp, { force: true });
          }
          shell.showItemInFolder(filePath);
          return "Exported website";
        }
        if (action === "preview") return ext.servePreview(html);
        const saved = await credentials.read();
        if (action === "connection" && !(saved && "endpoint" in saved))
          return "null";
        if (action === "sign-in") {
          // Connected already, e.g. from another window: nothing to approve.
          if (saved && "endpoint" in saved)
            return JSON.stringify({
              endpoint: saved.endpoint,
              account: saved.account,
            });
          if (provisioning)
            throw Error("Cloudflare setup is already in progress.");
          provisioning = true;
          try {
            const token = await cloudflareSignIn();
            focusWindow(client);
            const account = await publishingAccount(token);
            const endpoint = await provision(
              account.id,
              token,
              (endpoint, secret) =>
                credentials.save({ endpoint, secret, account }),
            );
            return JSON.stringify({ endpoint, account });
          } finally {
            provisioning = false;
          }
        }
        if (!saved || !("endpoint" in saved))
          throw Error(
            "Finish Cloudflare setup in Settings → Publishing first.",
          );
        const { endpoint, secret, account } = saved;
        if (action === "connection")
          return JSON.stringify({ endpoint, account });
        if (action === "update-worker") {
          const token = await cloudflareSignIn();
          focusWindow(client);
          const id = account?.id ?? (await publishingAccount(token)).id;
          return updateWorker(id, token, endpoint, secret);
        }
        if (action === "check") {
          const res = await fetch(endpoint + "/_publish", {
            method: "POST",
            redirect: "error",
            headers: { Authorization: "Bearer " + secret },
            body: JSON.stringify({ action: "history", id: randomUUID() }),
          });
          if (!res.ok || (await res.text()) !== "[]")
            throw Error(
              "Worker is not ready yet. Check Domains & Routes in Cloudflare and try again.",
            );
          return "Connected. Open an interactive note and choose Publish.";
        }
        if (input.endpoint !== endpoint)
          throw Error("Worker connection changed. Review the destination.");
        if (action === "publish" || action === "settings") {
          const target = new URL(input.url);
          if (target.origin !== endpoint) {
            if (
              target.protocol !== "https:" ||
              !/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(target.host)
            )
              throw Error("Enter a connected HTTPS domain");
            const nonce = randomUUID();
            const proof = await fetch(target.origin + "/_verify/" + nonce, {
              redirect: "error",
            });
            if (
              !proof.ok ||
              (await proof.text()) !==
                createHash("sha256")
                  .update(secret + ":verify:" + nonce)
                  .digest("hex")
            )
              throw Error(
                "Domain verification failed. Check DNS and HTTPS activation.",
              );
          }
        }
        const res = await fetch(endpoint + "/_publish", {
          method: "POST",
          redirect: "error",
          headers: {
            Authorization: "Bearer " + secret,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(
            action === "version" ? { ...input, action: "preview" } : input,
          ),
        });
        const result = await res.text();
        if (!res.ok)
          throw Error(
            /^\s*</.test(result)
              ? "The Worker failed (HTTP " +
                  res.status +
                  "). It may be outdated: choose Update Worker under Hosting."
              : result.slice(0, 200),
          );
        return result;
      },
      { client: true },
    );
  },
});
