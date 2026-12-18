/** @jsxImportSource @solidjs/web */
import { createSignal, For, Show } from "solid-js";
import { interactiveToolbar } from "@itonox/interactive/toolbar";
import { invoke } from "../client";
import { Globe } from "lucide";
import { defineExtension, points } from "@itonox/core/extensions";
import { itonox } from "@itonox/core/bridge";
import { isKind, noteTitle, type Note } from "@itonox/core/notes";
import { prop } from "@itonox/core/properties";
import { useApp } from "@itonox/core/context";
import { Button } from "@itonox/ui/Button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogClose,
} from "@itonox/ui/Dialog";
import { componentsByName } from "@itonox/interactive/components/library";
import { compileBundle } from "@itonox/interactive/renderer/runtime";
import { untrustedComponents } from "@itonox/interactive/renderer/build";
import { isTrusted } from "@itonox/interactive/renderer/trust";
import { website } from "./website";
import "./publish.css";
import {
  Connection,
  HostingDetails,
  loadConnection,
  connectedAccount,
} from "./Connection";

const [enabled, setEnabled] = createSignal(false, { ownedWrite: true });
const [changed, refresh] = createSignal(0, { ownedWrite: true });

type Site = {
  id: string;
  endpoint: string;
  url: string;
  link: string;
  access: string;
  emails: string;
  expected: string;
  assets: string[];
  records: string[];
  includeText: boolean;
  fields: string[];
  title?: string;
  state?: string;
  appearance: string;
  auto: boolean;
  active: boolean;
};
const read = (key: string): Site | undefined => {
  changed();
  return JSON.parse(localStorage.getItem(key) || "null");
};
function save(key: string, s: Site) {
  localStorage.setItem(key, JSON.stringify(s));
  refresh((n) => n + 1);
}
const keyFor = async (id: string) =>
  "publishing:" + (await itonox.libraryFolder()) + ":" + id;
const initial = (endpoint: string): Site => ({
  id: crypto.randomUUID(),
  endpoint,
  url: endpoint + "/",
  link: "",
  access: localStorage.getItem("website-default-access") || "Private",
  emails: "",
  expected: "",
  assets: [],
  records: [],
  includeText: false,
  fields: [],
  appearance: "light",
  auto: false,
  active: false,
});
async function build(note: Note, s: Site, all: readonly Note[]) {
  if (
    !isKind(note, "interactive") ||
    !isTrusted(note.id, note.source, prop(note, "interactive:permissions")) ||
    untrustedComponents(note.source).length
  )
    throw Error("Review required. Approve the note and its components first.");
  const records = s.records.map((id) => {
    const item = all.find((n) => n.id === id);
    if (!item || !isKind(item, "markdown"))
      throw Error("Review required. A selected note is missing.");
    return {
      id,
      properties: {
        kind: "markdown",
        title: noteTitle(item),
        ...Object.fromEntries(
          s.fields
            .filter((field) => Object.hasOwn(item.properties, field))
            .map((field) => [field, item.properties[field]]),
        ),
      },
      text: s.includeText ? item.text : "",
    };
  });
  const result = await compileBundle(
    note.id,
    note.source,
    "module",
    componentsByName(),
  );
  if ("error" in result) throw Error(result.error);
  return website(
    note,
    { ...result, key: 0 },
    s.assets,
    records,
    s.appearance,
    s.id,
  );
}
async function deploy(
  key: string,
  s: Site,
  action: string,
  extra: Record<string, string> = {},
) {
  const { id, endpoint, url, access, emails, expected } = s;
  const result = JSON.parse(
    await invoke({
      action,
      id,
      endpoint,
      url,
      access,
      emails,
      expected,
      ...extra,
    }),
  );
  const next = {
    ...s,
    expected: result.revision,
    state: action === "settings" ? s.state : "Published",
    link: result.url,
    active: action !== "remove",
    auto: s.auto && !["remove", "restore"].includes(action),
  };
  save(key, next);
  return next;
}
function Settings() {
  const [endpoint, setEndpoint] = createSignal("");

  const [status, setStatus] = createSignal("");
  const domain = { account: "", zone: "", hostname: "", token: "" };
  const [defaults, setDefaults] = createSignal(
    localStorage.getItem("website-default-access") || "Private",
  );
  const [folder, setFolder] = createSignal("");
  void itonox.libraryFolder().then(setFolder);
  void loadConnection()
    .then(setEndpoint)
    .catch(() => {});
  const sites = () => {
    changed();
    return Object.keys(localStorage)
      .filter((k) => folder() && k.startsWith("publishing:" + folder() + ":"))
      .map((k) => read(k))
      .filter((s) => s?.active);
  };
  return (
    <div class="publish-fields">
      <Show
        when={endpoint()}
        fallback={
          <Connection
            connected={(origin) => {
              setEndpoint(origin);
              setStatus(
                "Hosting configured. Allow a moment for the address to activate, then check the connection.",
              );
            }}
          />
        }
      >
        <HostingDetails />
        <Button
          onClick={() =>
            void invoke({ action: "check" })
              .then(setStatus)
              .catch(() =>
                setStatus(
                  "Could not reach the Worker. Wait a minute, then check that its workers.dev address is enabled in Cloudflare.",
                ),
              )
          }
        >
          Check connection
        </Button>
        <Show when={status()}><div role="status">{status()}</div></Show>
        <details>
          <summary>Set up private and invited access</summary>
          <p>
            In Cloudflare Zero Trust, open Access → Applications and add a
            self-hosted application for the protected note paths. Allow your
            email and invited viewers. Keep /_publish and /_verify outside those
            paths.
          </p>
          <p>
            In the Worker's Settings → Variables and Secrets, set OWNER_EMAIL to
            your sign-in email, ACCESS_ISSUER to your team URL
            (https://your-team.cloudflareaccess.com) and ACCESS_AUD to the
            application audience tag. Deploy the changes.
          </p>
          <Button
            onClick={() =>
              void invoke({
                action: "visit",
                url: "https://one.dash.cloudflare.com/",
              })
            }
          >
            Open Zero Trust ↗
          </Button>
        </details>
        <details>
          <summary>Add custom domain</summary>
          <p>
            Use an unused hostname like notes.example.com. The whole hostname
            will point to this Worker. Copy the zone ID from your domain
            overview. Create a token with Zone DNS Read and Account Workers
            Scripts Edit. After HTTPS activates, enter the new address in the
            note’s Publish dialog.
          </p>
          <Show when={!connectedAccount()?.id}>
            <label>
              Account ID
              <input
                onInput={(e) => (domain.account = e.currentTarget.value.trim())}
              />
            </label>
          </Show>
          <For each={["zone", "hostname", "token"] as const}>
            {(field) => (
              <label>
                {
                  {
                    zone: "Zone ID",
                    hostname: "Hostname",
                    token: "One-time Cloudflare API token",
                  }[field]
                }
                <input
                  type={field === "token" ? "password" : "text"}
                  onInput={(e) =>
                    (domain[field] = e.currentTarget.value.trim())
                  }
                />
              </label>
            )}
          </For>
          <Button
            onClick={() => {
              if (
                confirm("Attach " + domain.hostname + " to " + endpoint() + "?")
              )
                void invoke({
                  action: "domain",
                  endpoint: endpoint(),
                  ...domain,
                  account: connectedAccount()?.id || domain.account,
                })
                  .then(setStatus)
                  .catch((e) => setStatus(String(e)));
            }}
          >
            Attach domain
          </Button>
        </details>
      </Show>
      <label>
        Default access
        <select
          value={defaults()}
          onChange={(e) => {
            setDefaults(e.currentTarget.value);
            localStorage.setItem(
              "website-default-access",
              e.currentTarget.value,
            );
          }}
        >
          <For
            each={["Private", "Restricted", "Password", "Unlisted", "Public"]}
          >
            {(v) => <option value={v}>{v}</option>}
          </For>
        </select>
      </label>
      <strong class="publish-list-heading">Published websites</strong>
      <For
        each={sites()}
        fallback={<p>Open an interactive note and choose Publish to share your first website.</p>}
      >
        {(s) => (
          <div>
            {s?.title} · {s?.url} · {s?.state} · {s?.access} ·{" "}
            {s?.auto ? "On save" : "Manual"}
          </div>
        )}
      </For>
    </div>
  );
}
export const publishingExtension = defineExtension({
  id: "publishing",
  name: "Website publishing",
  description:
    "Export interactive notes and publish to a shared Cloudflare Worker.",
  activate(ext) {
    ext.contribute(interactiveToolbar, Publish);
    setEnabled(true);
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    ext.track(() => {
      setEnabled(false);
      timers.forEach(clearTimeout);
    });
    ext.contribute(points.settingsSections, {
      id: "publishing",
      label: "Publishing",
      hint: "Interactive websites",
      description: "Manage your Cloudflare account and published websites.",
      icon: Globe,
      order: 510,
      component: Settings,
    });
    ext.on("library.reloaded", () => {
      timers.forEach(clearTimeout);
      timers.clear();
    });
    ext.on("notes.saved", ({ ids }) => {
      for (const id of ids) {
        const note = ext.services.notes.all().find((n) => n.id === id);
        if (!note || !isKind(note, "interactive")) continue;
        clearTimeout(timers.get(id));
        timers.set(
          id,
          setTimeout(async () => {
            timers.delete(id);
            try {
              const key = await keyFor(id),
                s = read(key);
              if (!s?.active) return;
              if (!s.auto) {
                save(key, { ...s, state: "Changes pending" });
                return;
              }
              const html = await build(note, s, ext.services.notes.all());
              if (
                enabled() &&
                ext.services.notes.all().includes(note) &&
                read(key)?.expected === s.expected
              )
                await deploy(key, s, "auto", { html });
            } catch (e) {
              const key = await keyFor(id);
              const current = read(key);
              if (current?.active)
                save(key, { ...current, state: "Review required" });
              ext.services.ui.message("Website update failed: " + String(e));
            }
          }, 900),
        );
      }
    });
  },
});
export function Publish(props: { id: string }) {
  const app = useApp();
  const [open, setOpen] = createSignal(false);
  const [site, setSite] = createSignal(initial(""));
  const [password, setPassword] = createSignal("");
  const [status, setStatus] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [history, setHistory] = createSignal<{ version: string; at: number }[]>(
    [],
  );
  const [preview, setPreview] = createSignal<{
    html: string;
    signature: string;
  }>();
  let key = "";
  const note = () => app.notesById().get(props.id)!;
  const all = () => Array.from(app.notesById().values());
  const assets = () => {
    const n = note();
    return isKind(n, "interactive") ? n.assets || [] : [];
  };
  const signature = () =>
    JSON.stringify([
      note(),
      site().assets,
      site().fields,
      site().includeText,
      site().records.map((id) => app.notesById().get(id)),
      site().appearance,
      Array.from(componentsByName()),
    ]);
  function patch(p: Partial<Site>) {
    setSite((s) => ({ ...s, ...p }));
  }
  async function run(action: string, version = "") {
    setBusy(true);
    setStatus("");
    try {
      if (action === "open") {
        key = await keyFor(props.id);
        const endpoint = await loadConnection().catch(() => "");
        const s = read(key) || initial(endpoint);
        if (!s.expected && !read(key))
          s.url = endpoint + "/" + "note-" + s.id.slice(0, 12) + "/";
        setSite(s);
        setPassword("");
        setHistory([]);
        setPreview(undefined);
        setOpen(true);
        return;
      }
      const s = { ...site(), title: noteTitle(note()) };
      if (action === "version") {
        const html = await invoke({
          action,
          id: s.id,
          endpoint: s.endpoint,
          version,
        });
        setStatus(await invoke({ action: "preview", html }));
        return;
      }
      if (action === "history") {
        setHistory(
          JSON.parse(await invoke({ action, id: s.id, endpoint: s.endpoint })),
        );
        return;
      }
      if (action === "preview") {
        const signatureBefore = signature();
        const html = await build(note(), s, all());
        if (signatureBefore !== signature())
          throw Error("Note changed. Preview again.");
        setPreview({ signature: signatureBefore, html });
        setStatus(await invoke({ action, html }));
        return;
      }
      if (action === "export" || action === "publish") {
        const reviewed = preview();
        if (!reviewed || reviewed.signature !== signature())
          throw Error("Preview the current build first.");
        if (action === "export") {
          setStatus(await invoke({ action, html: reviewed.html }));
          return;
        }
      }
      if (action === "remove" || action === "restore") {
        if (
          !confirm(
            action === "remove"
              ? "Take this site offline?"
              : "Restore this version and pause automatic updates?",
          )
        )
          return;
      } else if (
        !confirm(
          s.access + " · " + s.url + "\nApply these publishing settings?",
        )
      )
        return;
      if (action === "settings") {
        const stored = read(key)!;
        s.assets = stored.assets;
        s.records = stored.records;
        s.fields = stored.fields;
        s.includeText = stored.includeText;
        s.appearance = stored.appearance;
      }
      if (action === "publish" && !s.expected) save(key, s);
      const target =
        action === "remove" || action === "restore" ? read(key)! : s;
      const updated = await deploy(key, target, action, {
        version,
        password: password(),
        html: action === "publish" ? preview()!.html : "",
      });
      setSite(updated);
      setPassword("");
      setHistory([]);
      setStatus(updated.active ? "Website updated" : "Website offline");
    } catch (e) {
      setStatus(String(e));
    } finally {
      setBusy(false);
    }
  }
  function toggle(field: "assets" | "records" | "fields", id: string) {
    const list = site()[field];
    patch({
      [field]: list.includes(id) ? list.filter((x) => x !== id) : [...list, id],
    });
  }
  return (
    <Show when={enabled()}>
      <Button
        size="sm"
        variant="ghost"
        disabled={busy()}
        onClick={() => void run("open")}
      >
        Publish
      </Button>
      <Dialog
        open={open()}
        onOpenChange={(v) => {
          if (!busy()) setOpen(v);
          if (!v && !busy()) {
            setPassword("");
            setPreview(undefined);
          }
        }}
      >
        <DialogContent class="w-[min(560px,95vw)]">
          <DialogTitle>Publish website</DialogTitle>
          <fieldset disabled={busy()} class="publish-fields">
            <p>
              Visitors can inspect the code, title and selected files. ZIP
              copies have no access restrictions.
            </p>
            <details>
              <summary>
                Include data · {site().assets.length} assets,{" "}
                {site().records.length} notes
              </summary>
              <For each={assets()}>
                {(name) => (
                  <label>
                    <input
                      type="checkbox"
                      checked={site().assets.includes(name)}
                      onChange={() => toggle("assets", name)}
                    />
                    {name}
                  </label>
                )}
              </For>
              <p>Selected Markdown notes include ID and title.</p>
              <label>
                <input
                  type="checkbox"
                  checked={site().includeText}
                  onChange={(e) =>
                    patch({ includeText: e.currentTarget.checked })
                  }
                />
                Include full Markdown text
              </label>
              <For
                each={Array.from(
                  new Set(
                    site().records.flatMap((id) =>
                      Object.keys(app.notesById().get(id)?.properties || {}),
                    ),
                  ),
                ).filter(
                  (field) =>
                    !["kind", "title"].includes(field) && !field.includes(":"),
                )}
              >
                {(field) => (
                  <label>
                    <input
                      type="checkbox"
                      checked={site().fields.includes(field)}
                      onChange={() => toggle("fields", field)}
                    />
                    Include property · {field}
                  </label>
                )}
              </For>
              <For each={all().filter((n) => isKind(n, "markdown"))}>
                {(n) => (
                  <label>
                    <input
                      type="checkbox"
                      checked={site().records.includes(n.id)}
                      onChange={() => toggle("records", n.id)}
                    />
                    {noteTitle(n)}
                  </label>
                )}
              </For>
            </details>
            <label>
              Theme
              <select
                value={site().appearance}
                onChange={(e) => patch({ appearance: e.currentTarget.value })}
              >
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </label>
            <p>Preview the website first to enable export and publishing.</p>
            <div class="flex gap-2">
              <Button onClick={() => void run("preview")}>Preview</Button>
              <Button disabled={!preview()} onClick={() => void run("export")}>
                Export HTML ZIP
              </Button>
            </div>
            <hr />
            <Show
              when={site().endpoint}
              fallback={
                <Connection
                  connected={(origin) => {
                    patch({
                      endpoint: origin,
                      url: origin + "/note-" + site().id.slice(0, 12) + "/",
                    });
                    setStatus(
                      "Hosting configured. Choose an address and access level below.",
                    );
                  }}
                />
              }
            >
              <HostingDetails />
              <label>
                Note URL · Worker or connected custom domain
                <input
                  value={site().url}
                  onInput={(e) => patch({ url: e.currentTarget.value })}
                />
              </label>
              <p>
                Use a short path such as /portfolio/ with lowercase letters,
                numbers or hyphens. To use your own domain, attach it in
                Settings → Publishing first.
              </p>
              <label>
                Access
                <select
                  value={site().access}
                  onChange={(e) => patch({ access: e.currentTarget.value })}
                >
                  <For
                    each={[
                      "Private",
                      "Restricted",
                      "Password",
                      "Unlisted",
                      "Public",
                    ]}
                  >
                    {(v) => <option value={v}>{v}</option>}
                  </For>
                </select>
              </label>
              <Show when={["Private", "Restricted"].includes(site().access)}>
                <p>
                  {site().access === "Private"
                    ? "Only your verified owner email can open this note."
                    : "Only you and the invited emails can open this note."}{" "}
                  Set up Cloudflare Access under Settings → Publishing → Set up
                  private and invited access. For a shared password, choose
                  Password instead.
                </p>
              </Show>
              <Show when={site().access === "Public"}>
                <p>Anyone can open this website without signing in.</p>
              </Show>
              <Show when={site().access === "Restricted"}>
                <label>
                  Invited emails, separated by commas
                  <input
                    value={site().emails}
                    onInput={(e) => patch({ emails: e.currentTarget.value })}
                  />
                </label>
              </Show>
              <Show when={site().access === "Password"}>
                <label>
                  Set password (12+ characters)
                  <input
                    type="password"
                    value={password()}
                    onInput={(e) => setPassword(e.currentTarget.value)}
                  />
                </label>
              </Show>
              <Show when={site().access === "Unlisted"}>
                Anyone with the link can view. Saving settings rotates the link.
              </Show>
              <label>
                Update mode
                <select
                  value={site().auto ? "auto" : "manual"}
                  onChange={(e) =>
                    patch({ auto: e.currentTarget.value === "auto" })
                  }
                >
                  <option value="manual">Manual</option>
                  <option value="auto">
                    On save · publish without preview
                  </option>
                </select>
              </label>
              <div class="flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  disabled={!preview()}
                  onClick={() => void run("publish")}
                >
                  {site().active ? "Update website" : "Publish to Cloudflare"}
                </Button>
                <Show when={site().active}>
                  <Button onClick={() => void run("settings")}>
                    Save sharing settings
                  </Button>
                  <Button onClick={() => void run("history")}>History</Button>
                  <Button onClick={() => void run("remove")}>Unpublish</Button>
                </Show>
              </div>
              <Show when={site().active}>
                <Button
                  onClick={() =>
                    void invoke({ action: "visit", url: site().link }).catch(
                      (e) => setStatus(String(e)),
                    )
                  }
                >
                  Open site
                </Button>
                <Button
                  onClick={() =>
                    void navigator.clipboard.writeText(site().link)
                  }
                >
                  Copy link · {site().link}
                </Button>
              </Show>
              <For each={history()}>
                {(v) => (
                  <div class="flex gap-2">
                    <Button onClick={() => void run("version", v.version)}>
                      Preview
                    </Button>
                    <Button onClick={() => void run("restore", v.version)}>
                      Restore {new Date(v.at).toLocaleString()}
                    </Button>
                  </div>
                )}
              </For>
            </Show>
          </fieldset>
          <div role="status">{busy() ? "Working…" : status()}</div>
          <DialogClose>Close</DialogClose>
        </DialogContent>
      </Dialog>
    </Show>
  );
}
