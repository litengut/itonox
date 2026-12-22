/** @jsxImportSource @solidjs/web */
import { createEffect, createSignal, For, Show } from "solid-js";
import { interactiveToolbar } from "@nox/interactive/toolbar";
import { invoke } from "../client";
import {
  ArrowUpRight,
  Copy,
  Globe,
  Link,
  EyeOff,
  Lock,
  Monitor,
  Smartphone,
  Sun,
  Moon,
  LoaderCircle,
  History,
} from "lucide";
import { Icon } from "@nox/ui/Icon";
import { defineExtension, points, useServices } from "@nox/core/extensions";
import { nox } from "@nox/core/bridge";
import { isKind, noteTitle, type Note } from "@nox/core/notes";
import { prop } from "@nox/core/properties";
import { Button, buttonClass } from "@nox/ui/Button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogClose,
} from "@nox/ui/Dialog";
import { componentsByName } from "@nox/interactive/components/library";
import { compileBundle } from "@nox/interactive/renderer/runtime";
import { untrustedComponents } from "@nox/interactive/renderer/build";
import { isTrusted } from "@nox/interactive/renderer/trust";
import { website } from "./website";
import "./publish.css";
import { Select } from "@nox/ui/Select";
import { OptionCards } from "@nox/ui/OptionCards";
import { Segmented, ToggleRow } from "@nox/ui/Controls";
import { cardSection, sectionLabel, stageSheet } from "@nox/ui/styles";
import { cn } from "@nox/ui/cn";
import {
  connectedEndpoint,
  connecting,
  Connection,
  HostingDetails,
  loadConnection,
  message,
} from "./Connection";
import { PublishedPopover } from "./PublishedPopover";
import { StateDot } from "./StateDot";

const [enabled, setEnabled] = createSignal(false, { ownedWrite: true });
const [changed, refresh] = createSignal(0, { ownedWrite: true });

type Site = {
  id: string;
  endpoint: string;
  url: string;
  /** Origin chosen in the dialog; the path comes from the access level. */
  domain: string;
  /** Path chosen in the dialog for Public and Link; empty uses the note title. */
  path?: string;
  link: string;
  access: string;
  expected: string;
  assets: string[];
  records: string[];
  includeText: boolean;
  fields: string[];
  title?: string;
  state?: string;
  /** When the content was last uploaded; missing on older sites. */
  publishedAt?: number;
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
  "publishing:" + (await nox.libraryFolder()) + ":" + id;
/** Origin new sites are published under; falls back to the Worker address. */
const defaultOrigin = (endpoint: string) =>
  localStorage.getItem("website-default-domain") || endpoint;
/** Custom domains added in Settings → Publishing. */
function savedDomains(): string[] {
  changed();
  let list: unknown;
  try {
    list = JSON.parse(localStorage.getItem("website-domains") || "[]");
  } catch {}
  const domains = Array.isArray(list) ? list.filter((d) => typeof d === "string") : [];
  // The single default domain from before the list existed.
  const legacy = localStorage.getItem("website-default-domain");
  return legacy && !domains.includes(legacy) ? [...domains, legacy] : domains;
}
function saveDomains(domains: string[]) {
  localStorage.setItem("website-domains", JSON.stringify(domains));
  refresh((n) => n + 1);
}
/** Checks a custom domain entered in Settings; returns its origin or a problem. */
function parseDomain(value: string): { origin: string } | { problem: string } {
  try {
    const u = new URL(value.includes("://") ? value : "https://" + value);
    if (u.protocol !== "https:") return { problem: "Use an https:// address" };
    if (u.pathname !== "/" || u.search || u.hash)
      return { problem: "Enter only the domain, e.g. notes.example.com" };
    if (u.host.endsWith(".workers.dev"))
      return { problem: "The Worker address is always available; add custom domains here." };
    return { origin: u.origin };
  } catch {
    return { problem: "Enter a domain, e.g. notes.example.com" };
  }
}
/** Problem with a path typed in the publish dialog, or "". */
const pathProblem = (path: string) =>
  !path
    ? ""
    : !/^[a-z0-9-]+$/.test(path)
    ? "Use lowercase letters, numbers and dashes"
    : /^[a-f0-9-]{36}$/.test(path)
    ? "This path is reserved"
    : "";
const ACCESS = ["Public", "Link", "Unlisted", "Password"];
/** Older sites used Private/Restricted, which no longer exist. */
const accessOf = (value: string | null | undefined) =>
  value && ACCESS.includes(value) ? value : "Unlisted";
const accessHelp: Record<string, string> = {
  Public: "Listed on the domain's index page.",
  Link: "Your address, not listed anywhere.",
  Unlisted: "Random address; anyone with the link.",
  Password: "Random address and a password.",
};
const accessIcon: Record<string, typeof Globe> = {
  Public: Globe,
  Link,
  Unlisted: EyeOff,
  Password: Lock,
};
/** The access levels as option tiles. */
const accessOptions = ACCESS.map((value) => ({
  value,
  label: value,
  detail: accessHelp[value],
  icon: accessIcon[value],
}));
/** URL path segment from a note title, e.g. "My Trip 2026" → "my-trip-2026". */
const slug = (title: string, id: string) =>
  title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "")
    .replace(/^[a-f0-9-]{36}$/, "") || "note-" + id.slice(0, 12);
/** Whether an access level gets a random address. */
const randomAddress = (access?: string) =>
  access === "Unlisted" || access === "Password";
/** Address sent to the Worker; it picks the random path for Unlisted/Password. */
const requested = (s: Site, title: string) =>
  randomAddress(s.access)
    ? s.domain + "/"
    : s.domain + "/" + (s.path || slug(title, s.id)) + "/";
const initial = (endpoint: string): Site => ({
  id: crypto.randomUUID(),
  endpoint,
  domain: defaultOrigin(endpoint),
  url: "",
  link: "",
  access: accessOf(localStorage.getItem("website-default-access")),
  expected: "",
  assets: [],
  records: [],
  includeText: false,
  fields: [],
  appearance: "light",
  auto: false,
  active: false,
});
/**
 * Points a site at the connected Worker. That Worker has no record of a site
 * published with another one, so such a site starts over as unpublished.
 */
const connectTo = (s: Site, endpoint: string): Site =>
  s.endpoint === endpoint
    ? s
    : {
        ...s,
        endpoint,
        domain:
          !s.domain || s.domain === s.endpoint
            ? defaultOrigin(endpoint)
            : s.domain,
        url: "",
        link: "",
        expected: "",
        state: undefined,
        active: false,
      };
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
  const { id, endpoint, access, expected, title = "" } = s;
  const url = action === "auto" ? s.url : requested(s, title);
  const result = JSON.parse(
    await invoke({
      action,
      id,
      endpoint,
      url,
      access,
      title,
      expected,
      ...extra,
    }),
  );
  const next = {
    ...s,
    expected: result.revision,
    state: action === "settings" ? s.state : "Published",
    publishedAt: extra.html ? Date.now() : s.publishedAt,
    url: result.url,
    link: result.url,
    active: action !== "remove",
    auto: s.auto && !["remove", "restore"].includes(action),
  };
  save(key, next);
  return next;
}
function Settings() {
  const [defaults, setDefaults] = createSignal(
    accessOf(localStorage.getItem("website-default-access")),
  );
  const [newDomain, setNewDomain] = createSignal("");
  const [domainError, setDomainError] = createSignal("");
  const [defaultDomain, setDefaultDomain] = createSignal(
    localStorage.getItem("website-default-domain") || "",
  );
  function addDomain() {
    const parsed = parseDomain(newDomain().trim());
    if ("problem" in parsed) return setDomainError(parsed.problem);
    setDomainError("");
    setNewDomain("");
    const list = savedDomains();
    if (!list.includes(parsed.origin)) saveDomains([...list, parsed.origin]);
  }
  function removeDomain(origin: string) {
    saveDomains(savedDomains().filter((d) => d !== origin));
    if (defaultDomain() === origin) chooseDefault("");
  }
  function chooseDefault(origin: string) {
    setDefaultDomain(origin);
    if (origin) localStorage.setItem("website-default-domain", origin);
    else localStorage.removeItem("website-default-domain");
  }
  const [folder, setFolder] = createSignal("");
  void nox.libraryFolder().then(setFolder);
  void loadConnection();
  const sites = () => {
    changed();
    return Object.keys(localStorage)
      .filter((k) => folder() && k.startsWith("publishing:" + folder() + ":"))
      .map((k) => read(k))
      .filter((s) => s?.active);
  };
  return (
    <div class="publish-fields">
      <section class={cardSection}>
        <h3 class={sectionLabel}>Hosting</h3>
        <Show
          when={connectedEndpoint()}
          fallback={<Connection />}
        >
          <HostingDetails />
        </Show>
      </section>
      <Show when={connectedEndpoint()}>
        <section class={cardSection}>
          <h3 class={sectionLabel}>Domains</h3>
          <div class="publish-stack">
            <div class="flex min-w-0 items-center justify-between gap-2">
              <span class="truncate">{connectedEndpoint()}</span>
              <small>Worker address</small>
            </div>
            <For each={savedDomains()}>
              {(origin) => (
                <div class="flex min-w-0 items-center justify-between gap-2">
                  <span class="truncate">{origin}</span>
                  <Button size="xs" variant="ghost" onClick={() => removeDomain(origin)}>
                    Remove
                  </Button>
                </div>
              )}
            </For>
            <form
              class="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                addDomain();
              }}
            >
              <input
                placeholder="notes.example.com"
                value={newDomain()}
                spellcheck={false}
                aria-invalid={domainError() ? "true" : undefined}
                onInput={(e) => setNewDomain(e.currentTarget.value)}
              />
              <Button size="sm" variant="secondary" type="submit">
                Add domain
              </Button>
            </form>
            <Show
              when={domainError()}
              fallback={<small>Add a domain here after connecting it to the Worker in Cloudflare.</small>}
            >
              <small class="publish-error">{domainError()}</small>
            </Show>
          </div>
          <details>
            <summary>Use a custom domain</summary>
            <p>
              In Cloudflare, open your Worker → Settings → Domains &amp; Routes and
              add a custom domain such as notes.example.com. Once HTTPS is active,
              add it to the domains above.
            </p>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                void invoke({
                  action: "visit",
                  url: "https://dash.cloudflare.com/?to=/:account/workers-and-pages",
                })
              }
            >
              Open Cloudflare ↗
            </Button>
          </details>
          <div class="publish-stack">
            <span>Default domain</span>
            <Select
              label="Default domain"
              value={defaultDomain()}
              onChange={chooseDefault}
              options={[
                { value: "", label: connectedEndpoint() },
                ...savedDomains().map((origin) => ({ value: origin, label: origin })),
              ]}
            />
            <small>Used for newly published notes.</small>
          </div>
        </section>
      </Show>
      <section class={cardSection}>
        <h3 class={sectionLabel}>Default access</h3>
        <OptionCards
          label="Default access"
          value={defaults()}
          onChange={(value) => {
            setDefaults(value);
            localStorage.setItem("website-default-access", value);
          }}
          options={accessOptions}
        />
      </section>
      <section class={cardSection}>
        <h3 class={sectionLabel}>Published websites</h3>
        <For
          each={sites()}
          fallback={
            <p class="bg-dots rounded-md px-4 py-6 text-center text-xs text-surface-muted">
              Open an interactive note and choose Publish to share your first website.
            </p>
          }
        >
          {(s) => (
            <div class="flex min-w-0 items-center gap-2.5">
              <StateDot state={s?.state} />
              <span class="min-w-0 flex-1">
                <strong class="block truncate">{s?.title}</strong>
                <small class="block truncate">{s?.url}</small>
              </span>
              <small>
                {s?.access} · {s?.auto ? "On save" : "Manual"}
              </small>
            </div>
          )}
        </For>
      </section>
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
  const services = useServices();
  const [open, setOpen] = createSignal(false);
  /** The small popover of a published note; the dialog has all the settings. */
  const [quickOpen, setQuickOpen] = createSignal(false);
  /** The settings being edited, in the dialog or the popover. */
  const [site, setSite] = createSignal(initial(""));
  const [password, setPassword] = createSignal("");
  const [status, setStatus] = createSignal("");
  /** Whether the status is an error. */
  const [failed, setFailed] = createSignal(false);
  function fail(error: unknown) {
    setFailed(true);
    setStatus(message(error));
  }
  const [busy, setBusy] = createSignal(false);
  const [history, setHistory] = createSignal<{ version: string; at: number }[]>(
    [],
  );
  /** The built site shown in the side pane, and the note state it was built from. */
  const [preview, setPreview] = createSignal<{
    html: string;
    signature: string;
  }>();
  /** An older published version picked from history; shown instead of the live build. */
  const [version, setVersion] = createSignal<{ html: string; at: number }>();
  /** The address the main process serves the shown HTML at. */
  const [frameUrl, setFrameUrl] = createSignal("");
  const [device, setDevice] = createSignal<"desktop" | "mobile">("desktop");
  createEffect(
    () => version()?.html ?? preview()?.html ?? "",
    (html) => {
      if (!html) {
        setFrameUrl("");
        return;
      }
      void invoke({ action: "preview", html })
        .then(setFrameUrl)
        .catch(fail);
    },
  );
  let key = "";
  const [folder, setFolder] = createSignal("");
  void nox.libraryFolder().then(setFolder);
  /** Stored state of this note's website, for the toolbar button. */
  const published = () =>
    folder() ? read("publishing:" + folder() + ":" + props.id) : undefined;
  const note = () => services.notes.byId().get(props.id)!;
  const all = () => Array.from(services.notes.byId().values());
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
      site().records.map((id) => services.notes.byId().get(id)),
      site().appearance,
      Array.from(componentsByName()),
    ]);
  function patch(p: Partial<Site>) {
    setSite((s) => ({ ...s, ...p }));
  }
  async function run(action: string, version = "") {
    setBusy(true);
    setStatus("");
    setFailed(false);
    try {
      if (action === "open" || action === "manage") {
        key = await keyFor(props.id);
        const endpoint = await loadConnection();
        const s = read(key) || initial(endpoint);
        s.access = accessOf(s.access);
        if (!s.domain)
          s.domain = s.url ? new URL(s.url).origin : defaultOrigin(endpoint);
        setSite(s);
        setPassword("");
        setHistory([]);
        setPreview(undefined);
        setVersion(undefined);
        // The dialog also handles signing in and moving to another Worker.
        const quick = action === "manage" && !!endpoint && s.endpoint === endpoint;
        setQuickOpen(quick);
        setOpen(!quick);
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
        setVersion({ html, at: history().find((v) => v.version === version)?.at ?? 0 });
        return;
      }
      if (action === "update") {
        // New content only: the address, access level and password stay.
        const stored = read(key)!;
        const html = await build(note(), { ...stored, title: s.title }, all());
        setSite(await deploy(key, stored, "auto", { html }));
        setStatus("Website updated");
        return;
      }
      if (action === "history") {
        setHistory(
          JSON.parse(await invoke({ action, id: s.id, endpoint: s.endpoint })),
        );
        return;
      }
      if (action === "export" || action === "publish") {
        // Publish exactly what the side pane shows; rebuild first if it is stale.
        const reviewed = await current();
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
        // The popover shows the new address and asks before it applies.
        action !== "apply" &&
        !confirm(
          s.access + " · " + address() + "\nApply these publishing settings?",
        )
      )
        return;
      if (action === "settings" || action === "apply") {
        const stored = read(key)!;
        s.expected = stored.expected;
        s.state = stored.state;
        s.publishedAt = stored.publishedAt;
        s.assets = stored.assets;
        s.records = stored.records;
        s.fields = stored.fields;
        s.includeText = stored.includeText;
        s.appearance = stored.appearance;
      }
      if (action === "publish" && !s.expected) save(key, s);
      const target =
        action === "remove" || action === "restore" ? read(key)! : s;
      const updated = await deploy(key, target, action === "apply" ? "settings" : action, {
        version,
        password: password(),
        html: action === "publish" ? preview()!.html : "",
      });
      setSite(updated);
      setPassword("");
      setHistory([]);
      setStatus(updated.active ? "Website updated" : "Website offline");
      if (!updated.active) setQuickOpen(false);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }
  /** Builds the site for the note as it is now. */
  async function current() {
    const shown = preview();
    if (shown?.signature === signature()) return shown;
    const signatureBefore = signature();
    const html = await build(note(), { ...site(), title: noteTitle(note()) }, all());
    if (signatureBefore !== signature())
      throw Error("Note changed while building. Try again.");
    const built = { signature: signatureBefore, html };
    setPreview(built);
    return built;
  }
  // Keep the side pane and the popover's thumbnail in step with the note and the content settings.
  createEffect(
    () => (open() || quickOpen() ? signature() : ""),
    (sig) => {
      if (!sig) return;
      const timer = setTimeout(
        () => void current().catch(fail),
        400,
      );
      return () => clearTimeout(timer);
    },
  );
  // Follow the connected Worker, so signing in continues in the open dialog.
  createEffect(
    () => (open() ? connectedEndpoint() : ""),
    (endpoint) => {
      if (!endpoint || site().endpoint === endpoint) return;
      if (site().active)
        setStatus(
          "This website was published with another Worker. Publish it again to move it to the connected one.",
        );
      setSite((s) => connectTo(s, endpoint));
    },
  );
  function toggle(field: "assets" | "records" | "fields", id: string) {
    const list = site()[field];
    patch({
      [field]: list.includes(id) ? list.filter((x) => x !== id) : [...list, id],
    });
  }
  const markdownNotes = () => all().filter((n) => isKind(n, "markdown"));
  const fieldOptions = () =>
    Array.from(
      new Set(
        site().records.flatMap((id) =>
          Object.keys(services.notes.byId().get(id)?.properties || {}),
        ),
      ),
    ).filter((field) => !["kind", "title"].includes(field) && !field.includes(":"));
  /** Catches address mistakes before the server's domain check does. */
  const hidden = () => randomAddress(site().access);
  /** What the address will look like; the random part is chosen on publish. */
  const address = () =>
    hidden()
      ? site().active && randomAddress(published()?.access) && site().url.startsWith(site().domain + "/")
        ? site().url
        : site().domain + "/<random id>/"
      : requested(site(), noteTitle(note()));
  /** The Worker address, the domains from Settings, and the site's current domain. */
  const domainOptions = () =>
    Array.from(
      new Set(
        [site().endpoint, ...savedDomains(), site().domain].filter(Boolean),
      ),
    );
  const urlProblem = () => {
    if (!hidden() && pathProblem(site().path || ""))
      return pathProblem(site().path || "");
    let u: URL;
    try {
      u = new URL(site().domain);
    } catch {
      return "Enter a full address starting with https://";
    }
    if (u.pathname !== "/" || u.origin !== site().domain)
      return "Enter only the domain, e.g. https://notes.example.com";
    const worker = site().endpoint ? new URL(site().endpoint).host : "";
    if (u.host === worker) return "";
    if (u.protocol !== "https:") return "The address must start with https://";
    if (u.host.endsWith(".workers.dev"))
      return "This isn't your Worker. Use " + worker + " or a custom domain you added to it in Cloudflare.";
    return "";
  };
  /** Whether the popover's selects differ from what is live. */
  const sharingChanged = () => {
    const live = published();
    return (
      !!live?.active &&
      (site().access !== live.access ||
        site().domain !== new URL(live.url).origin)
    );
  };
  /** Changes a setting in the popover; the last result no longer applies. */
  function pick(p: Partial<Site>) {
    setStatus("");
    setFailed(false);
    patch(p);
  }
  function setAuto(auto: boolean) {
    save(key, { ...read(key)!, auto });
    pick({ auto });
  }
  const visit = (url: string) =>
    void invoke({ action: "visit", url }).catch(fail);
  return (
    <Show when={enabled()}>
      <Show
        when={published()?.active && published()}
        fallback={
          <Button size="sm" variant="ghost" disabled={busy()} onClick={() => void run("open")}>
            Publish
          </Button>
        }
      >
        {(live) => (
          <PublishedPopover
            open={quickOpen()}
            onOpenChange={(v) => {
              if (busy()) return;
              if (v) return void run("manage");
              setQuickOpen(false);
              setPassword("");
            }}
            live={live()}
            title={noteTitle(note())}
            preview={frameUrl()}
            busy={busy()}
            status={status()}
            failed={failed()}
            access={site().access}
            accessOptions={accessOptions}
            onAccess={(access) => pick({ access })}
            domain={site().domain}
            domains={domainOptions().map((origin) => {
              const { host } = new URL(origin);
              return origin === site().endpoint
                ? { value: origin, label: "Worker address", detail: host }
                : { value: origin, label: host };
            })}
            onDomain={(domain) => pick({ domain })}
            password={password()}
            onPassword={setPassword}
            changed={sharingChanged()}
            address={address()}
            problem={urlProblem()}
            onApply={() => void run("apply")}
            onCancel={() => {
              pick({ access: live().access, domain: new URL(live().url).origin });
              setPassword("");
            }}
            onAuto={setAuto}
            onUpdate={() => void run("update")}
            onVisit={() => visit(live().url)}
            onUnpublish={() => void run("remove")}
            onMore={() => void run("open")}
          />
        )}
      </Show>
      <Dialog
        open={open()}
        // Clicking back into Nox from the browser must not dismiss a sign-in.
        closeOnOutsidePress={!connecting()}
        onOpenChange={(v) => {
          if (!busy()) setOpen(v);
          if (!v && !busy()) {
            setPassword("");
            setPreview(undefined);
            setVersion(undefined);
          }
        }}
      >
        <DialogContent class="h-[min(920px,calc(100vh-32px))] max-h-none w-[min(1500px,calc(100vw-32px))] max-w-none gap-0 overflow-hidden p-0 [--publish-line:color-mix(in_srgb,currentColor_11%,transparent)] [--publish-soft:color-mix(in_srgb,currentColor_4%,transparent)]">
          <div class="grid h-full min-h-0 grid-cols-[minmax(0,1fr)_420px] max-[900px]:grid-cols-[minmax(0,1fr)] max-[900px]:grid-rows-[45%_minmax(0,1fr)]">
          <section class="bg-dots flex min-h-0 min-w-0 flex-col" aria-label="Website preview">
            <div class="flex items-center gap-2.5 border-b border-(--publish-line) bg-surface px-3.5 py-2.5">
              <div class="flex gap-1.5" aria-hidden="true">
                <i class="size-2.5 rounded-full bg-current/16" />
                <i class="size-2.5 rounded-full bg-current/16" />
                <i class="size-2.5 rounded-full bg-current/16" />
              </div>
              <div
                class="mx-auto flex max-w-[560px] min-w-0 flex-1 items-center gap-1.5 rounded-full border border-(--publish-line) bg-(--publish-soft) px-3 py-[5px] text-[12px] text-fg-muted"
                title={address()}>
                <Show
                  when={version()}
                  fallback={
                    <>
                      <Icon icon={site().access === "Password" ? Lock : Globe} size={12} />
                      <span class="min-w-0 flex-1 truncate text-center font-mono">{address().replace(/^https:\/\//, "")}</span>
                    </>
                  }
                >
                  <Icon icon={History} size={12} />
                  <span class="min-w-0 flex-1 truncate text-center font-mono">Version from {new Date(version()!.at).toLocaleString()}</span>
                </Show>
                <Show when={!version() && preview()?.signature !== signature()}>
                  <Icon icon={LoaderCircle} size={12} class="animate-spin-fast" label="Updating preview" />
                </Show>
              </div>
              <Show when={version()}>
                <Button size="xs" variant="ghost" onClick={() => setVersion(undefined)}>
                  Back to current
                </Button>
              </Show>
              <Segmented
                label="Preview size"
                value={device()}
                onChange={(value) => setDevice(value === "mobile" ? "mobile" : "desktop")}
                options={[
                  { value: "desktop", icon: Monitor, title: "Desktop" },
                  { value: "mobile", icon: Smartphone, title: "Phone" },
                ]}
              />
            </div>
            <div class="flex min-h-0 flex-1 justify-center p-5 max-[900px]:p-3">
              <div class={cn(
                  stageSheet,
                  "flex w-full transition-[width] duration-220 ease-out data-[device=mobile]:w-[390px] data-[device=mobile]:max-w-full data-[device=mobile]:rounded-[22px]",
                )} data-device={device()}>
                <Show
                  when={frameUrl()}
                  fallback={
                    <div class="grid flex-1 place-content-center justify-items-center gap-2.5 text-[13px] text-surface-muted">
                      <Icon icon={LoaderCircle} size={20} class="animate-spin-fast" />
                      Building preview…
                    </div>
                  }
                >
                  <iframe
                    class="w-full flex-1 border-0"
                    title="Website preview"
                    sandbox="allow-scripts"
                    referrerpolicy="no-referrer"
                    src={frameUrl()}
                  />
                </Show>
              </div>
            </div>
          </section>
          <div class="publish-panel flex min-h-0 flex-col border-l border-(--publish-line) max-[900px]:border-t max-[900px]:border-l-0">
          <DialogHeader class="px-[22px] pt-5 pb-3.5">
            <DialogTitle>Publish website</DialogTitle>
            <DialogDescription>
              Visitors can see the note's code, title and any data you include.
            </DialogDescription>
          </DialogHeader>
          <fieldset disabled={busy()} class="publish-fields scroll-on-move">
            <section class={cardSection}>
              <h3 class={sectionLabel}>Content</h3>
              <div class="publish-row">
                <span>Theme</span>
                <Segmented
                  label="Theme"
                  value={site().appearance}
                  onChange={(appearance) => patch({ appearance })}
                  options={[
                    { value: "light", label: "Light", icon: Sun },
                    { value: "dark", label: "Dark", icon: Moon },
                  ]}
                />
              </div>
              <details class="publish-data">
                <summary>
                  Include data
                  <span class="font-normal tracking-normal text-fg-muted normal-case">
                    {site().assets.length} assets · {site().records.length} notes
                  </span>
                </summary>
                <div class="publish-data-body">
                  <Show when={assets().length}>
                    <strong>Assets</strong>
                    <For each={assets()}>
                      {(name) => (
                        <label class="publish-check">
                          <input
                            type="checkbox"
                            checked={site().assets.includes(name)}
                            onChange={() => toggle("assets", name)}
                          />
                          {name}
                        </label>
                      )}
                    </For>
                  </Show>
                  <strong>Notes</strong>
                  <p>Selected notes include their ID and title.</p>
                  <For
                    each={markdownNotes()}
                    fallback={<p>No Markdown notes in this library.</p>}
                  >
                    {(n) => (
                      <label class="publish-check">
                        <input
                          type="checkbox"
                          checked={site().records.includes(n.id)}
                          onChange={() => toggle("records", n.id)}
                        />
                        {noteTitle(n)}
                      </label>
                    )}
                  </For>
                  <Show when={site().records.length}>
                    <ToggleRow
                      title="Include full Markdown text"
                      checked={site().includeText}
                      onChange={(includeText) => patch({ includeText })}
                    />
                    <For each={fieldOptions()}>
                      {(field) => (
                        <label class="publish-check">
                          <input
                            type="checkbox"
                            checked={site().fields.includes(field)}
                            onChange={() => toggle("fields", field)}
                          />
                          Property · {field}
                        </label>
                      )}
                    </For>
                  </Show>
                </div>
              </details>
            </section>

            <Show
              when={connectedEndpoint()}
              fallback={
                <section class={cardSection}>
                  <h3 class={sectionLabel}>Hosting</h3>
                  <Connection />
                </section>
              }
            >
              <section class={cardSection}>
                <h3 class={sectionLabel}>Hosting</h3>
                <HostingDetails />
                <div class="publish-stack">
                  <span>Address</span>
                  <div class="publish-address-input">
                    <Select
                      label="Domain"
                      class="publish-domain-select max-w-[60%] flex-none rounded-none inset-ring-0 focus-visible:ring-0 data-open:ring-0"
                      value={site().domain}
                      onChange={(domain) => patch({ domain })}
                      options={domainOptions().map((origin) => ({
                        value: origin,
                        label: new URL(origin).host,
                      }))}
                    />
                    <span>/</span>
                    <input
                      aria-label="Path"
                      spellcheck={false}
                      disabled={hidden()}
                      placeholder={hidden() ? "random id" : slug(noteTitle(note()), site().id)}
                      value={hidden() ? "" : site().path || ""}
                      aria-invalid={!hidden() && pathProblem(site().path || "") ? "true" : undefined}
                      onInput={(e) =>
                        patch({ path: e.currentTarget.value.trim().toLowerCase() })
                      }
                    />
                    <span>/</span>
                  </div>
                  <Show
                    when={urlProblem()}
                    fallback={<small>{address()}</small>}
                  >
                    <small class="publish-error">{urlProblem()}</small>
                  </Show>
                </div>
                <div class="publish-stack">
                  <span>Who can see it</span>
                  <OptionCards
                    label="Access"
                    value={site().access}
                    onChange={(access) => patch({ access })}
                    options={accessOptions}
                  />
                </div>
                <Show when={site().access === "Password"}>
                  <label class="publish-stack">
                    <span>Password</span>
                    <input
                      type="password"
                      placeholder="At least 12 characters"
                      value={password()}
                      onInput={(e) => setPassword(e.currentTarget.value)}
                    />
                  </label>
                </Show>
                <ToggleRow
                  title="Update automatically"
                  detail="Republish every time you save the note."
                  checked={site().auto}
                  onChange={(auto) => patch({ auto })}
                />
              </section>

              <Show when={site().active}>
                <section class={cardSection}>
                  <h3 class={sectionLabel}>
                    Live site
                    <Show when={site().state}>
                      <span class="font-normal tracking-normal text-fg-muted normal-case">{site().state}</span>
                    </Show>
                  </h3>
                  <div class="flex min-w-0 items-center gap-1.5 rounded-sm bg-current/5 py-1.5 pr-1.5 pl-2.5">
                    <span class="min-w-0 flex-1 truncate wrap-normal" title={site().link}>
                      {site().link.replace(/^https:\/\//, "")}
                    </span>
                    <Button
                      size="icon-sm"
                      aria-label="Copy link"
                      title="Copy link"
                      onClick={() => {
                        void navigator.clipboard.writeText(site().link);
                        setStatus("Link copied");
                      }}
                    >
                      <Icon icon={Copy} size={14} />
                    </Button>
                    <Button
                      size="icon-sm"
                      aria-label="Open in browser"
                      title="Open in browser"
                      onClick={() => visit(site().link)}
                    >
                      <Icon icon={ArrowUpRight} size={15} />
                    </Button>
                  </div>
                  <div class="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => void run("settings")}>
                      Save sharing settings
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => void run("history")}>
                      History
                    </Button>
                    <Button size="sm" variant="destructive" class="ml-auto" onClick={() => void run("remove")}>
                      Unpublish
                    </Button>
                  </div>
                  <For each={history()}>
                    {(v) => (
                      <div class="flex items-center gap-1">
                        <span class="flex-1">{new Date(v.at).toLocaleString()}</span>
                        <Button size="xs" variant="ghost" onClick={() => void run("version", v.version)}>
                          Preview
                        </Button>
                        <Button size="xs" variant="ghost" onClick={() => void run("restore", v.version)}>
                          Restore
                        </Button>
                      </div>
                    )}
                  </For>
                </section>
              </Show>
            </Show>
          </fieldset>

          <Show when={busy() || status()}>
            <div role="status" class="rounded-sm bg-current/5 px-2.5 py-2 text-[12.5px] wrap-anywhere mx-[22px] mb-2.5">
              {busy() ? "Working…" : status()}
            </div>
          </Show>
          <DialogFooter class="flex-wrap items-center border-t border-(--publish-line) bg-(--publish-soft) px-[22px] py-3">
            <Button variant="ghost" class="mr-auto" disabled={busy()} onClick={() => void run("export")}>
              Export ZIP
            </Button>
            <DialogClose class={buttonClass("ghost")}>Close</DialogClose>
            <Show when={connectedEndpoint()}>
              <Button
                variant="primary"
                disabled={busy() || !!urlProblem()}
                onClick={() => void run("publish")}
              >
                {site().active ? "Update website" : "Publish"}
              </Button>
            </Show>
          </DialogFooter>
          </div>
          </div>
        </DialogContent>
      </Dialog>
    </Show>
  );
}
