import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  safeStorage,
  shell,
} from "electron";
import {
  cloudflareSignIn,
  publishingAccount,
} from "./cloudflareSignIn";
import { provision } from "./setupPublishing";
import { zipSync, strToU8 } from "fflate";
import fs from "node:fs/promises";
import path from "node:path";
import { connectDomain } from "./publishingDomain";
import { createHash, randomUUID } from "node:crypto";

ipcMain.handle(
  "website:action",
  async (event, input: Record<string, string>) => {
    if (event.senderFrame !== event.sender.mainFrame)
      throw Error("Invalid caller");
    const config = path.join(app.getPath("userData"), "publishing.bin");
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
        webPreferences: { sandbox: true, partition: "preview-" + randomUUID() },
      });
      win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      win.webContents.on("will-navigate", (e) => e.preventDefault());
      win.on("closed", () => void fs.rm(dir, { recursive: true, force: true }));
      try {
        await fs.writeFile(file, html);
        await win.loadFile(file);
      } catch (e) {
        win.destroy();
        throw e;
      }
      return "Preview opened";
    }
    if (
      !safeStorage.isEncryptionAvailable() ||
      (process.platform === "linux" &&
        safeStorage.getSelectedStorageBackend() === "basic_text")
    )
      throw Error("OS secure storage unavailable");
    const remember = async (endpoint: string, secret: string) => {
      await fs.writeFile(
        config,
        safeStorage.encryptString(JSON.stringify({ endpoint, secret })),
        { mode: 0o600 },
      );
    };
    if (action === "setup" || action === "sign-in") {
      if (await fs.stat(config).catch(() => null))
        throw Error(
          "A Worker is already connected. Reopen Publishing to view it.",
        );
      if (action === "sign-in") {
        const token = await cloudflareSignIn();
        BrowserWindow.fromWebContents(event.sender)?.focus();
        const account = await publishingAccount(token);
        return provision(account, token, remember);
      }
      return provision(input.account, input.token, remember);
    }
    if (action === "connect") {
      const url = new URL(input.endpoint);
      if (
        url.protocol !== "https:" ||
        url.origin !== input.endpoint ||
        input.secret.length < 32
      )
        throw Error(
          "Enter the HTTPS Worker origin and a key of at least 32 characters.",
        );
      const res = await fetch(url.origin + "/_publish", {
        method: "POST",
        redirect: "error",
        headers: { Authorization: "Bearer " + input.secret },
        body: JSON.stringify({ action: "history", id: randomUUID() }),
      });
      if (!res.ok || (await res.text()) !== "[]")
        throw Error("Check Worker address and publishing key");
      await remember(url.origin, input.secret);
      return url.origin;
    }
    const raw = await fs.readFile(config).catch(() => null);
    if (!raw) throw Error("Connect a Worker in Settings → Publishing first.");
    const { endpoint, secret } = JSON.parse(safeStorage.decryptString(raw));
    if (action === "endpoint") return endpoint;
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
    if (action === "domain") return connectDomain(input, endpoint);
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
    if (!res.ok) throw Error(result.slice(0, 200));
    return result;
  },
);
