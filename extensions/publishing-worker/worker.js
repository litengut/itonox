import { createRemoteJWKSet, jwtVerify } from "jose";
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
async function identity(req, env) {
  if (!env.ACCESS_ISSUER || !env.ACCESS_AUD) return "";
  try {
    const { payload } = await jwtVerify(
      req.headers.get("Cf-Access-Jwt-Assertion"),
      createRemoteJWKSet(new URL("/cdn-cgi/access/certs", env.ACCESS_ISSUER)),
      {
        issuer: env.ACCESS_ISSUER,
        audience: env.ACCESS_AUD,
        algorithms: ["RS256"],
      },
    );
    return String(payload.email || "").toLowerCase();
  } catch {
    return "";
  }
}
async function manage(req, env) {
  if (
    !env.PUBLISH_KEY ||
    env.PUBLISH_KEY.length < 32 ||
    (await digest(req.headers.get("Authorization") || "")) !==
      (await digest("Bearer " + env.PUBLISH_KEY))
  )
    return response("Unauthorized", 401);
  const { action, id, url, access, password, emails, html, version, expected } =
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
  const key = "sites/" + id;
  const current = await env.SITES.get(key);
  const old = await current?.json();
  if (action === "history") return response(JSON.stringify(old?.history || []));
  if (action === "preview") {
    if (!old?.history.some((v) => v.version === version))
      return response("Unknown version", 404);
    const file = await env.SITES.get("versions/" + id + "/" + version);
    return file ? response(file.body) : response("Missing version", 404);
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
      if (
        u.protocol !== "https:" ||
        u.href !== url ||
        url !== u.origin + u.pathname ||
        /^\/[a-f0-9-]{36}\/$/.test(u.pathname) ||
        !/^\/(?:[a-z0-9-]+\/)?$/.test(u.pathname) ||
        !["Private", "Restricted", "Password", "Unlisted", "Public"].includes(
          access,
        )
      )
        return response("Invalid address or access", 400);
      if (
        ["Private", "Restricted"].includes(access) &&
        (!env.ACCESS_ISSUER || !env.ACCESS_AUD || !env.OWNER_EMAIL)
      )
        return response("Configure Cloudflare Access first", 400);
      if (access === "Password" && (!password || password.length < 12))
        return response("Use at least 12 characters", 400);
      if (
        access === "Restricted" &&
        !emails
          .split(",")
          .every((email) => /^[^@\s]+@[^@\s]+$/.test(email.trim()))
      )
        return response("Enter valid invited emails", 400);
      const route = "routes/" + url;
      const reserved = await env.SITES.put(route, id, {
        onlyIf: { etagDoesNotMatch: "*" },
      });
      if (!reserved && (await (await env.SITES.get(route))?.text()) !== id)
        return response("Address already reserved", 409);
      site = {
        ...site,
        active: true,
        url,
        access,
        emails: emails.split(",").map((x) => x.trim().toLowerCase()),
        grant: revision,
      };
      if (access === "Password") {
        site.hash = await passwordHash(password, revision);
      }
      if (
        access === "Unlisted" &&
        (action === "settings" || old?.access !== "Unlisted")
      )
        site.link = crypto.randomUUID();
    } else if (!old?.active) return response("Publication unavailable", 409);
    if (html) {
      const hash = await digest(html);
      if (old?.history.find((v) => v.version === old.version)?.hash !== hash) {
        await env.SITES.put("versions/" + id + "/" + revision, html);
        site.version = revision;
        site.history = [
          { version: revision, hash, at: Date.now(), action },
          ...(old?.history || []),
        ];
      }
    }
  }
  if (!site.version) return response("Publish a website first", 400);
  if (
    !(await env.SITES.put(key, JSON.stringify(site), {
      onlyIf: current
        ? { etagMatches: current.etag }
        : { etagDoesNotMatch: "*" },
    }))
  )
    return response("Concurrent update", 409);
  return response(
    JSON.stringify({
      revision,
      url: site.url + (site.access === "Unlisted" ? site.link + "/" : ""),
    }),
  );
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
    if (!/^\/(?:[a-z0-9-]+\/){0,2}$/.test(path))
      return response("Not found", 404);
    const base = url.origin + path.replace(/\/[a-f0-9-]{36}\/$/, "/");
    const id = await (await env.SITES.get("routes/" + base))?.text();
    const site = id && (await (await env.SITES.get("sites/" + id))?.json());
    if (
      !site?.active ||
      site.url !== base ||
      url.origin + path !==
        base + (site.access === "Unlisted" ? site.link + "/" : "")
    )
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
    } else if (["Restricted", "Private"].includes(site.access)) {
      const email = await identity(req, env);
      if (
        !email ||
        !(
          email === env.OWNER_EMAIL?.toLowerCase() ||
          (site.access === "Restricted" && site.emails.includes(email))
        )
      )
        return response("Access denied", 403);
    } else if (!["Public", "Unlisted"].includes(site.access))
      return response("Access denied", 403);
    const file = await env.SITES.get("versions/" + id + "/" + site.version);
    if (!file) return response("Not found", 404);
    return response(req.method === "HEAD" ? null : file.body, 200, {
      "Content-Type": "text/html; charset=utf-8",
      "X-Frame-Options": "DENY",
      "X-Robots-Tag": "noindex",
      ...(cookie ? { "Set-Cookie": cookie } : {}),
    });
  },
};
