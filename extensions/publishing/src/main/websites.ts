import { publishingCredentials } from "./credentials";
import { defineMainExtension } from "@itonox/core/mainExtensions";
import { assertAssetName, assertNoteId } from "@itonox/library";
import { pathToFileURL } from "node:url";
import {
  app,
  BrowserWindow,
  dialog,
  net,
  type WebContents,
  shell,
} from "electron";
import { cloudflareSignIn, publishingAccount } from "./cloudflareSignIn";
import {
  provision,
  R2ActivationRequired,
  updateWorker,
} from "./setupPublishing";
import { zipSync, strToU8 } from "fflate";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";

// Keep sign-in available briefly while the user completes Cloudflare checkout.
let pending:
  | { account: { id: string; name: string }; token: string }
  | undefined;
let expiry: ReturnType<typeof setTimeout> | undefined;
let provisioning = false;
export const publishingMainExtension = defineMainExtension({
  id: "publishing",
  activateMain(ext) {
    const credentials = publishingCredentials(ext.userData);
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
      async (sender: WebContents, input: Record<string, string>) => {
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
        if (action === "preview") {
          const dir = await fs.mkdtemp(
            path.join(app.getPath("temp"), "nox-preview-"),
          );
          const file = path.join(dir, "index.html");
          const win = new BrowserWindow({
            width: 980,
            height: 740,
            webPreferences: {
              sandbox: true,
              partition: "preview-" + randomUUID(),
            },
          });
          win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
          win.webContents.on("will-navigate", (e) => e.preventDefault());
          win.on(
            "closed",
            () => void fs.rm(dir, { recursive: true, force: true }),
          );
          try {
            await fs.writeFile(file, html);
            await win.loadFile(file);
          } catch (e) {
            win.destroy();
            throw e;
          }
          return "Preview opened";
        }
        const saved = await credentials.read();
        if (action === "connection" && !saved) return "null";
        if (action === "connection" && saved && "needsR2" in saved)
          return JSON.stringify({
            ...saved,
            canRetry: pending?.account.id === saved.account.id,
          });
        if (action === "sign-in" || action === "retry-r2") {
          if (provisioning)
            throw Error("Cloudflare setup is already in progress.");
          provisioning = true;
          try {
            if (saved && "endpoint" in saved)
              throw Error(
                "A Worker is already connected. Reopen Publishing to view it.",
              );
            const session = action === "retry-r2" ? pending : undefined;
            clearTimeout(expiry);
            pending = undefined;
            const token = session?.token ?? (await cloudflareSignIn());
            BrowserWindow.fromWebContents(sender)?.focus();
            const account =
              session?.account ?? (await publishingAccount(token));
            try {
              const endpoint = await provision(
                account.id,
                token,
                (endpoint, secret) =>
                  credentials.save({ endpoint, secret, account }),
              );
              return JSON.stringify({ endpoint, account });
            } catch (error) {
              if (!(error instanceof R2ActivationRequired)) throw error;
              await credentials.save({ account, needsR2: true });
              pending = { account, token };
              expiry = setTimeout(() => {
                pending = undefined;
              }, 10 * 60_000);
              return JSON.stringify({ needsR2: true, account, canRetry: true });
            }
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
          BrowserWindow.fromWebContents(sender)?.focus();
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
                  "). It may be outdated: choose Update Worker in Settings → Publishing."
              : result.slice(0, 200),
          );
        return result;
      },
      { sender: true },
    );
  },
});
