import { safeStorage } from "electron";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

type Account = { name: string; id: string };
type Credential =
  | { endpoint: string; secret: string; account?: Account }
  // Left by the old R2 setup flow; treated as not connected.
  | { needsR2: true; account: Account };

export function publishingCredentials(profile: string) {
  const file = path.join(profile, "publishing.bin");
  const user = createHash("sha256").update(profile).digest("hex").slice(0, 16);
  async function keychain() {
    const { AsyncEntry } = await import("@napi-rs/keyring");
    return new AsyncEntry("Nox Cloudflare Publishing", user);
  }
  function checkEncryption() {
    if (
      !safeStorage.isEncryptionAvailable() ||
      (process.platform === "linux" &&
        safeStorage.getSelectedStorageBackend() === "basic_text")
    )
      throw Error("Unlock secure storage to connect Cloudflare.");
  }
  async function save(value: Credential) {
    const json = JSON.stringify(value);
    if (process.platform === "darwin") {
      await (await keychain()).setPassword(json);
    } else {
      checkEncryption();
      await fs.writeFile(file, safeStorage.encryptString(json), {
        mode: 0o600,
      });
    }
  }
  async function read(): Promise<Credential | undefined> {
    const entry = process.platform === "darwin" ? await keychain() : undefined;
    const saved = await entry?.getPassword();
    if (saved) return JSON.parse(saved);
    const raw = await fs
      .readFile(file)
      .catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
        return undefined;
      });
    if (!raw) return;
    checkEncryption();
    const json = safeStorage.decryptString(raw);
    const value: Credential = JSON.parse(json);
    if (entry) {
      await entry.setPassword(json);
      if ((await entry.getPassword()) === json)
        await fs.rm(file, { force: true });
    }
    return value;
  }
  return { read, save };
}
