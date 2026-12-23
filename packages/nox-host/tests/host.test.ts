import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defineMainExtension } from "@nox/core/mainExtensions";
import { channels, channelsOfKind } from "../src/channels";
import { channelSchemas } from "../src/schemas";
import { createHost, type HostPlatform } from "../src/host";
import { fakeClient } from "./fakeClient";

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), "nox-host-"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const logger = {
  scope: () => ({ info() {}, warn() {}, error() {} }),
};
function platform(extra: Partial<HostPlatform> = {}): HostPlatform {
  return {
    userData: path.join(folder, "data"),
    profileDir: path.join(folder, "profile"),
    packaged: false,
    defaultLibraryFolder: path.join(folder, "notes"),
    logger,
    previewUrl: (token) => `test://preview/${token}/`,
    ...extra,
  };
}

describe("channel definitions", () => {
  it("has a schema for every request channel and none for events", () => {
    const requests = Object.keys(channels).filter(
      (name) => channels[name as keyof typeof channels].kind !== "event",
    );
    expect(Object.keys(channelSchemas).sort()).toEqual(requests.sort());
    expect(channelsOfKind("event").sort()).toEqual([
      "agent:event",
      "agent:tool",
      "semantic:pull-progress",
    ]);
  });
});

describe("host", () => {
  it("answers calls and validates their arguments", async () => {
    const host = createHost({ platform: platform(), extensions: [] });
    const client = fakeClient("1");
    expect(await host.invoke(client, "library:location", [])).toBe(
      path.join(folder, "notes"),
    );
    await expect(
      host.invoke(client, "interactive:remove-asset", [42, "a.png"]),
    ).rejects.toThrow(/Invalid arguments for interactive:remove-asset/);
    await expect(
      host.invoke(client, "interactive:write-asset", ["note", "a.png", "not bytes"]),
    ).rejects.toThrow(/Asset data must be bytes/);
    await expect(host.invoke(client, "no:such", [])).rejects.toThrow("Unknown channel");
    // An event is not a request, and a request of one kind is not another.
    await expect(host.invoke(client, "agent:event", [])).rejects.toThrow("Unknown channel");
    await expect(host.invoke(client, "agent:stop", [])).rejects.toThrow("not an invoke channel");
    await host.shutdown();
  });

  it("fails clearly for a feature its platform lacks", async () => {
    const host = createHost({ platform: platform(), extensions: [] });
    await expect(host.invoke(fakeClient("1"), "library:choose", [])).rejects.toThrow(
      "not available on this host",
    );
    await host.shutdown();
  });

  it("gives extension handlers the calling client, and emits to attached clients only", async () => {
    const seen: string[] = [];
    let emit!: (event: string, payload?: unknown) => void;
    const extension = defineMainExtension({
      id: "demo",
      activateMain(ext) {
        emit = ext.emit;
        ext.handle("who", (client: { id: string }, name: string) => {
          seen.push(client.id);
          return `${client.id}:${name}`;
        }, { client: true });
        ext.handle("plain", (name: string) => name);
      },
    });
    const host = createHost({ platform: platform(), extensions: [extension] });
    expect(host.extensions.channels().sort()).toEqual(["ext:demo:plain", "ext:demo:who"]);
    const a = fakeClient("a");
    const b = fakeClient("b");
    const outsider = fakeClient("c");
    host.attach(a);
    host.attach(b);
    expect(await host.extensions.invoke(a, "ext:demo:who", ["x"])).toBe("a:x");
    expect(await host.extensions.invoke(b, "ext:demo:plain", ["y"])).toBe("y");
    emit("changed", 1);
    b.close();
    emit("changed", 2);
    expect(a.sent.map((m) => m.payload)).toEqual([1, 2]);
    expect(b.sent.map((m) => m.payload)).toEqual([1]);
    expect(outsider.sent).toEqual([]);
    await expect(host.extensions.invoke(a, "ext:demo:nope", [])).rejects.toThrow("Unknown channel");
    await host.shutdown();
  });

  it("knows which extensions the user turned off", async () => {
    const demo = defineMainExtension({ id: "demo", activateMain() {} });
    const host = createHost({ platform: platform(), extensions: [demo] });
    expect(host.extensions.enabled("demo")).toBe(true);
    expect(host.extensions.enabled("unknown")).toBe(false);
    await host.invoke(fakeClient("1"), "preferences:save", [{ extensions: { demo: false } }]);
    expect(host.extensions.enabled("demo")).toBe(false);
    await host.shutdown();
  });

  it("rejects two handlers on one extension channel", () => {
    const duplicate = defineMainExtension({
      id: "dup",
      activateMain(ext) {
        ext.handle("m", () => 1);
        ext.handle("m", () => 2);
      },
    });
    // The failure is logged, not thrown: one extension never stops the app.
    expect(() => createHost({ platform: platform(), extensions: [duplicate] })).not.toThrow();
  });
});
