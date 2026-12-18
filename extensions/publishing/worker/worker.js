const encoder = new TextEncoder();
const bytes = (s) => encoder.encode(s);
const hex = (b) =>
  Array.from(new Uint8Array(b), (n) => n.toString(16).padStart(2, "0")).join(
    "",
  );
const digest = async (s) =>
  hex(await crypto.subtle.digest("SHA-256", bytes(s)));
const response = (body, status = 200, headers = {}) =>
  new Response(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      ...headers,
    },
  });
async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey(
    "raw",
    bytes(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  return hex(
    await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt: bytes(salt),
        iterations: 100000,
      },
      key,
      256,
    ),
  );
}
const ACCESS = ["Public", "Link", "Unlisted", "Password"];
const UUID = /^[a-f0-9-]{36}$/;
const escape = (t) =>
  String(t).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
/** One small storage interface over Workers KV (new setups) or R2 (older setups). */
function storage(env) {
  const s = env.SITES;
  const r2 = typeof s.head === "function";
  return {
    async get(key) {
      if (!r2) return s.get(key);
      const file = await s.get(key);
      return file ? file.text() : null;
    },
    put: (key, value, meta) =>
      s.put(key, value, meta && (r2 ? { customMetadata: meta } : { metadata: meta })),
    delete: (key) => s.delete(key),
    async list(prefix) {
      const items = [];
      let cursor;
      do {
        const page = await s.list(
          r2 ? { prefix, cursor, include: ["customMetadata"] } : { prefix, cursor },
        );
        if (r2) {
          for (const o of page.objects) items.push(o.customMetadata || {});
          cursor = page.truncated ? page.cursor : undefined;
        } else {
          for (const k of page.keys) items.push(k.metadata || {});
          cursor = page.list_complete ? undefined : page.cursor;
        }
      } while (cursor);
      return items;
    },
  };
}
const json = async (store, key) => {
  const text = await store.get(key);
  return text ? JSON.parse(text) : undefined;
};
/** Lists this host's Public notes. Link, Unlisted and Password stay out. */
async function index(origin, env) {
  const sites = (await storage(env).list("public/")).filter((m) =>
    m.url?.startsWith(origin + "/"),
  );
  sites.sort((x, y) => (x.title || "").localeCompare(y.title || ""));
  const items = sites
    .map((m) => `<li><a href="${escape(m.url)}">${escape(m.title || m.url)}</a></li>`)
    .join("");
  return response(
    `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Notes</title><style>body{font:16px/1.6 system-ui,sans-serif;max-width:640px;margin:48px auto;padding:0 16px;color:#222;background:#fff}@media(prefers-color-scheme:dark){body{color:#eee;background:#111}a{color:#8ab4ff}}ul{padding-left:1.2em}</style><h1>Notes</h1>${items ? `<ul>${items}</ul>` : "<p>Nothing published yet.</p>"}`,
    200,
    { "Content-Type": "text/html; charset=utf-8" },
  );
}
async function manage(req, env) {
  if (
    !env.PUBLISH_KEY ||
    env.PUBLISH_KEY.length < 32 ||
    (await digest(req.headers.get("Authorization") || "")) !==
      (await digest("Bearer " + env.PUBLISH_KEY))
  )
    return response("Unauthorized", 401);
  const { action, id, url, access, password, title, html, version, expected } =
    await req.json();
  if (
    ![
      "history",
      "preview",
      "publish",
      "settings",
      "restore",
      "remove",
      "auto",
    ].includes(action) ||
    !/^[a-f0-9-]{36}$/.test(id)
  )
    return response("Invalid publication", 400);
  const store = storage(env);
  const key = "sites/" + id;
  const old = await json(store, key);
  if (action === "history") return response(JSON.stringify(old?.history || []));
  if (action === "preview") {
    if (!old?.history.some((v) => v.version === version))
      return response("Unknown version", 404);
    const file = await store.get("versions/" + id + "/" + version);
    return file !== null ? response(file) : response("Missing version", 404);
  }
  if ((old?.revision || "") !== expected)
    return response("Publication changed. Refresh before updating.", 409);
  const revision = crypto.randomUUID();
  let site = { ...old, revision };
  if (action === "remove") site.active = false;
  else if (action === "restore") {
    if (!old?.history.some((v) => v.version === version))
      return response("Unknown version", 404);
    site.version = version;
  } else {
    if (action !== "auto") {
      const u = new URL(url);
      const hidden = access === "Unlisted" || access === "Password";
      if (
        u.protocol !== "https:" ||
        u.href !== url ||
        url !== u.origin + u.pathname ||
        !ACCESS.includes(access) ||
        (hidden
          ? u.pathname !== "/"
          : !/^\/[a-z0-9-]+\/$/.test(u.pathname) ||
            UUID.test(u.pathname.slice(1, -1)))
      )
        return response("Invalid address or access", 400);
      if (access === "Password" && (!password || password.length < 12))
        return response("Use at least 12 characters", 400);
      // Unlisted and Password get a random address, kept while they stay hidden on the same host.
      const keep =
        hidden &&
        ["Unlisted", "Password"].includes(old?.access) &&
        old.url?.startsWith(u.origin + "/") &&
        UUID.test(new URL(old.url).pathname.slice(1, -1));
      const target = hidden
        ? keep
          ? old.url
          : u.origin + "/" + crypto.randomUUID() + "/"
        : url;
      const route = "routes/" + target;
      const owner = await store.get(route);
      if (owner && owner !== id)
        return response("Address already reserved", 409);
      if (!owner) await store.put(route, id);
      if (old?.url && old.url !== target) {
        const previous = "routes/" + old.url;
        if ((await store.get(previous)) === id) await store.delete(previous);
      }
      site = {
        ...site,
        active: true,
        url: target,
        access,
        title: String(title || "").slice(0, 200),
        grant: revision,
      };
      delete site.link;
      delete site.emails;
      if (access === "Password") {
        site.hash = await passwordHash(password, revision);
      } else delete site.hash;
    } else if (!old?.active) return response("Publication unavailable", 409);
    if (html) {
      const hash = await digest(html);
      if (old?.history.find((v) => v.version === old.version)?.hash !== hash) {
        await store.put("versions/" + id + "/" + revision, html);
        site.version = revision;
        site.history = [
          { version: revision, hash, at: Date.now(), action },
          ...(old?.history || []),
        ];
      }
    }
  }
  if (!site.version) return response("Publish a website first", 400);
  // KV has no compare-and-swap; the `expected` revision check above guards updates.
  await store.put(key, JSON.stringify(site));
  if (site.active && site.access === "Public")
    await store.put("public/" + id, "", {
      url: site.url,
      title: site.title || "",
    });
  else await store.delete("public/" + id);
  return response(JSON.stringify({ revision, url: site.url }));
}
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (/^\/_verify\/[a-f0-9-]{36}$/.test(url.pathname) && env.PUBLISH_KEY)
      return response(
        await digest(env.PUBLISH_KEY + ":verify:" + url.pathname.slice(9)),
      );
    if (url.pathname === "/_publish" && req.method === "POST")
      return manage(req, env);
    if (!["GET", "POST", "HEAD"].includes(req.method))
      return response("Method not allowed", 405);
    const path = url.pathname;
    if (path === "/") return index(url.origin, env);
    if (!/^\/[a-z0-9-]+\/$/.test(path)) return response("Not found", 404);
    const store = storage(env);
    const id = await store.get("routes/" + url.origin + path);
    const site = id && (await json(store, "sites/" + id));
    if (!site?.active || site.url !== url.origin + path)
      return response("Not found", 404);
    let cookie;
    if (site.access === "Password") {
      const name = "__Host-nox-" + id;
      const token = await digest(env.PUBLISH_KEY + ":" + site.grant + ":" + id);
      if (
        !req.headers
          .get("Cookie")
          ?.split(/; */)
          .includes(name + "=" + token)
      ) {
        if (req.method !== "POST")
          return response(
            "<form method=post><label>Website password <input type=password name=password required></label><button>Open</button></form>",
            200,
            { "Content-Type": "text/html" },
          );
        if (
          !(
            await env.LOGIN.limit({
              key: req.headers.get("CF-Connecting-IP") || "unknown",
            })
          ).success
        )
          return response("Try again later", 429);
        if (
          (await passwordHash(
            String((await req.formData()).get("password")),
            site.grant,
          )) !== site.hash
        )
          return response("Incorrect password", 403);
        cookie =
          name + "=" + token + "; Secure; HttpOnly; SameSite=Strict; Path=/";
      }
    } else if (!["Public", "Link", "Unlisted"].includes(site.access))
      return response("Access denied", 403);
    const file = await store.get("versions/" + id + "/" + site.version);
    if (file === null) return response("Not found", 404);
    return response(req.method === "HEAD" ? null : file, 200, {
      "Content-Type": "text/html; charset=utf-8",
      "X-Frame-Options": "DENY",
      "X-Robots-Tag": "noindex",
      ...(cookie ? { "Set-Cookie": cookie } : {}),
    });
  },
};
