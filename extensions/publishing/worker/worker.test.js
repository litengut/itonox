import { it, expect } from "vitest";
import { webcrypto } from "node:crypto";
import worker from "./worker.js";

function fixture() {
  const files = new Map();
  const env = {
    PUBLISH_KEY: "a".repeat(48),
    SITES: {
      async get(key) {
        const file = files.get(key);
        return (
          file && {
            ...file,
            text: async () => file.body,
            json: async () => JSON.parse(file.body),
          }
        );
      },
      async put(key, body, options) {
        const check = options?.onlyIf;
        if (check?.etagDoesNotMatch === "*" && files.has(key)) return null;
        if (check?.etagMatches && files.get(key)?.etag !== check.etagMatches)
          return null;
        const file = {
          body,
          etag: webcrypto.randomUUID(),
          customMetadata: options?.customMetadata,
        };
        files.set(key, file);
        return file;
      },
      async delete(key) {
        files.delete(key);
      },
      async list({ prefix }) {
        return {
          truncated: false,
          objects: [...files]
            .filter(([key]) => key.startsWith(prefix))
            .map(([key, file]) => ({ key, customMetadata: file.customMetadata })),
        };
      },
    },
    LOGIN: { limit: async () => ({ success: true }) },
  };
  const origin = "https://notes.example.com";
  const read = (path, init) =>
    worker.fetch(new Request(new URL(path, origin), init), env);
  const id = webcrypto.randomUUID();
  const send = (extra = {}) =>
    read("/_publish", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.PUBLISH_KEY },
      body: JSON.stringify({
        id,
        action: "publish",
        access: "Public",
        url: origin + "/demo/",
        html: "first",
        title: "Demo",
        expected: "",
        ...extra,
      }),
    });
  return { send, read };
}
it("switches versions conditionally, rolls back and unpublishes", async () => {
  const { send, read } = fixture();
  const first = await (await send()).json();
  expect(await (await read("/demo/")).text()).toBe("first");
  expect((await send({ id: webcrypto.randomUUID() })).status).toBe(409);
  const next = await (
    await send({ expected: first.revision, html: "second" })
  ).json();
  expect((await send({ expected: first.revision })).status).toBe(409);
  expect(await (await read("/demo/")).text()).toBe("second");
  const restored = await (
    await send({
      action: "restore",
      expected: next.revision,
      version: first.revision,
    })
  ).json();
  expect(await (await read("/demo/")).text()).toBe("first");
  await send({ action: "remove", expected: restored.revision });
  expect((await read("/demo/")).status).toBe(404);
});
it("denies alternate hosts, predictable links and unauthorized writes", async () => {
  const { send, read } = fixture();
  expect((await read("/_publish", { method: "POST" })).status).toBe(401);
  expect((await send({ access: "Private" })).status).toBe(400);
  expect((await send({ access: "Unlisted" })).status).toBe(400);
  const site = await (
    await send({ access: "Unlisted", url: "https://notes.example.com/" })
  ).json();
  expect(site.url).toMatch(/^https:\/\/notes\.example\.com\/[a-f0-9-]{36}\/$/);
  expect((await read("/demo/")).status).toBe(404);
  expect((await read(site.url.replace("notes.", "other."))).status).toBe(404);
  expect(await (await read(site.url)).text()).toBe("first");
});
it("lists Public notes on the index page but not Link notes", async () => {
  const { send, read } = fixture();
  const first = await (await send()).json();
  expect(await (await read("/")).text()).toContain("/demo/");
  await send({ action: "settings", access: "Link", expected: first.revision });
  expect(await (await read("/")).text()).not.toContain("/demo/");
  expect(await (await read("/demo/")).text()).toBe("first");
});
it("requires a password before returning the bundle", async () => {
  const { send, read } = fixture();
  const password = "long enough password";
  const { url } = await (
    await send({
      access: "Password",
      password,
      url: "https://notes.example.com/",
    })
  ).json();
  expect(await (await read(url)).text()).not.toContain("first");
  const login = (value) =>
    read(url, {
      method: "POST",
      body: new URLSearchParams({ password: value }),
    });
  expect((await login("wrong")).status).toBe(403);
  expect(await (await login(password)).text()).toBe("first");
});
