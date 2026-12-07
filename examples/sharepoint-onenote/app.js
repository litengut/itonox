import { analyzeOneDrive, analyzeSharePoint } from "./report.js";

const $ = id => document.getElementById(id);
const directoryKinds = new Set(["Site", "Notebook", "Folder"]);
const parent = path => path.slice(0, path.lastIndexOf("/"));
const byName = (a, b) => Number(directoryKinds.has(b.kind)) - Number(directoryKinds.has(a.kind)) ||
  a.name.localeCompare(b.name, undefined, { numeric: true });

let mode;
let entries = new Map();
let selected;
let message = "";
let folderMessage = "";
let request;
let permission;

function button(label, action) {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = label;
  element.addEventListener("click", action);
  return element;
}

function select(entry) {
  request?.abort();
  selected = entry;
  permission = undefined;
  folderMessage = "";
  render();
  if (entry.site && entry.kind === "Section") checkPermissions(entry);
  if (mode === "drive" && directoryKinds.has(entry.kind)) browseOneDrive(entry);
}

function childrenByPath() {
  const children = new Map();
  for (const entry of [...entries.values()].sort(byName)) {
    let path = parent(entry.path);
    while (path && !entries.has(path)) path = parent(path);
    const siblings = children.get(path) ?? [];
    siblings.push(entry);
    children.set(path, siblings);
  }
  return children;
}

function render() {
  const children = childrenByPath();
  const query = $("filter").value.trim().toLowerCase();
  const matches = [...entries.values()].filter(entry =>
    !query || (entry.name + " " + entry.path).toLowerCase().includes(query));
  const matchedPaths = new Set(matches.map(entry => entry.path));
  for (const entry of matches) {
    for (let path = parent(entry.path); path && !matchedPaths.has(path); path = parent(path)) {
      matchedPaths.add(path);
    }
  }

  function treeAt(path) {
    const list = document.createElement("ul");
    for (const entry of children.get(path) ?? []) {
      if (!matchedPaths.has(entry.path)) continue;
      const item = document.createElement("li");
      const row = button(entry.name, () => select(entry));
      row.dataset.kind = entry.kind;
      if (selected?.path === entry.path) row.setAttribute("aria-current", "true");
      item.append(row);
      if (children.has(entry.path) && (query ||
          selected?.path === entry.path || selected?.path.startsWith(entry.path + "/"))) {
        item.append(treeAt(entry.path));
      }
      list.append(item);
    }
    return list;
  }

  $("tree").replaceChildren(treeAt(""));
  $("count").textContent = query ? `${matches.length} matches` :
    `${entries.size} entries loaded`;
  $("location").textContent = selected?.path ?? (mode === "live" ? "/sites/" : mode === "drive" ? "My OneDrive" : "Obsidian / OneNote");
  $("heading").textContent = selected?.name ?? (mode === "live" ? "SharePoint notebooks" : mode === "drive" ? "My OneDrive" : "Imported notebooks");
  $("status").textContent = folderMessage || message ||
    (selected ? selected.kind : mode === "live" ?
      "Select a site, notebook, or section from the search index." : mode === "drive" ? "Open a folder or notebook to look for .one sections." : "Select a notebook to browse imported pages.");
  $("manual").hidden = mode !== "live";
  const isSection = mode !== "local" && selected?.kind === "Section";
  $("section-details").hidden = !isSection;
  if (isSection) {
    const drive = mode === "drive";
    $("section-source-label").textContent = drive ? "Drive" : "SharePoint site";
    $("section-site").textContent = drive ? "My OneDrive" : selected.site;
    $("section-inheritance-label").hidden = drive;
    $("section-inheritance").hidden = drive;
    $("section-path").textContent = (selected.href ?? selected.path);
    $("section-access").textContent = drive ? "Check Manage access in OneDrive" : permission?.error ??
      (permission ? permission.canEdit ? "Edit allowed by SharePoint" : "Edit access is missing" : "Checking SharePoint…");
    $("section-inheritance").textContent = permission?.hasUniqueRoleAssignments === true ?
      "This file has its own permissions." : permission?.hasUniqueRoleAssignments === false ?
        "This file inherits permissions." : "Unknown";
    $("section-help").textContent = drive ? "If your account can edit, open the notebook in OneNote to make changes." : permission?.canEdit === true ?
      "Open the notebook in OneNote to make changes. This check does not verify OneNote locks or sync restrictions." :
      permission?.canEdit === false ?
        "Ask the notebook or site owner for edit access. Include the file location above. For inherited permissions, the owner can check the containing folder or library." : "";
  }

  const actions = $("actions");
  actions.replaceChildren();
  if (selected?.site && directoryKinds.has(selected.kind)) {
    actions.append(button("Read folder from SharePoint", () => browse(selected.site, selected.path)));
  }
  if (selected?.href) {
    const link = document.createElement("a");
    link.textContent = mode === "local" ? "Open in Obsidian" : mode === "drive" ? "Open in OneDrive" : "Open in SharePoint";
    link.href = selected.href;
    if (mode !== "local") {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
    actions.append(link);
  }
  if (mode === "live" && isSection && permission?.error) {
    actions.append(button("Retry permission check", () => select(selected)));
  }
  if (isSection) {
    actions.append(button("Read page text and file structure", () => mode === "drive" ? analyzeOneDrive(selected) : analyzeSharePoint(selected)));
  }

  $("listing").replaceChildren(...(children.get(selected?.path ?? "") ?? []).map(entry => {
    const item = document.createElement("li");
    const row = button(entry.name, () => select(entry));
    const kind = document.createElement("small");
    kind.textContent = entry.kind;
    row.append(kind);
    item.append(row);
    return item;
  }));
}

async function read(path, signal) {
  const response = await fetch(path, { signal });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "Could not read the source.");
  return result;
}

async function checkPermissions(entry) {
  const current = request = new AbortController();
  try {
    const result = await read("/api/permissions?" + new URLSearchParams({
      site: entry.site, path: entry.path,
    }), current.signal);
    if (current.signal.aborted) return;
    permission = result;
  } catch (error) {
    if (current.signal.aborted) return;
    permission = { error: "Could not verify edit access. " + error.message };
  }
  render();
}

async function load(source) {
  request?.abort();
  const current = request = new AbortController();
  mode = source;
  entries.clear();
  permission = undefined;
  selected = undefined;
  folderMessage = "";
  message = source === "live" ? "Searching SharePoint…" : source === "drive" ? "Reading OneDrive…" : "Reading imported notebooks…";
  $("live").setAttribute("aria-pressed", String(source === "live"));
  $("drive").setAttribute("aria-pressed", String(source === "drive"));
  $("local").setAttribute("aria-pressed", String(source === "local"));
  render();
  try {
    const result = await read(source === "live" ? "/api/search" : source === "drive" ? "/api/onedrive" : "/api/local", current.signal);
    if (current.signal.aborted) return;
    entries = new Map(result.entries.map(entry => [entry.path, entry]));
    message = result.warning || (result.truncated ? "Search reached the prototype’s paging limit." :
      entries.size ? "" : source === "live" ?
        "No indexed OneNote files found under /sites/. Try a known folder below." : source === "drive" ? "No folders or OneNote sections were exposed in this drive." : "No imported pages found.");
  } catch (error) {
    if (current.signal.aborted) return;
    message = error.message;
  }
  render();
}

async function browse(site, path) {
  request?.abort();
  const current = request = new AbortController();
  site = site.trim().replace(/\/$/, "");
  path = path.trim().replace(/\/$/, "");
  folderMessage = "Reading files and folders…";
  render();
  try {
    const result = await read("/api/folder?" + new URLSearchParams({ site, path }), current.signal);
    if (current.signal.aborted) return;
    const containsIndex = result.entries.some(entry => entry.kind === "Notebook index");
    entries.set(path, {
      path, site, name: path.split("/").at(-1),
      kind: path === site ? "Site" : containsIndex ? "Notebook" : entries.get(path)?.kind ?? "Folder",
    });
    for (const entry of result.entries) {
      if (entries.get(entry.path)?.kind === "Notebook" && entry.kind === "Folder") continue;
      entries.set(entry.path, entry);
    }
    selected = entries.get(path);
    folderMessage = [result.warning, result.truncated ? "Folder listing reached the paging limit." : "",
      !result.entries.length && !result.warning ? "This folder is empty." : ""].filter(Boolean).join(" ");
  } catch (error) {
    if (current.signal.aborted) return;
    folderMessage = error.message;
  }
  render();
}

async function browseOneDrive(entry) {
  const current = request = new AbortController();
  folderMessage = "Reading this folder or notebook…";
  render();
  try {
    const result = await read("/api/onedrive?" + new URLSearchParams({
      item: entry.itemId, path: entry.path,
    }), current.signal);
    if (current.signal.aborted) return;
    for (const child of result.entries) entries.set(child.path, child);
    folderMessage = result.entries.length ? "" : "OneDrive exposed no folders or .one section files here.";
  } catch (error) {
    if (current.signal.aborted) return;
    folderMessage = error.message;
  }
  render();
}

$("drive").addEventListener("click", () => load("drive"));
$("live").addEventListener("click", () => load("live"));
$("local").addEventListener("click", () => load("local"));
$("refresh").addEventListener("click", () => load(mode));
$("filter").addEventListener("input", render);
$("folder-form").addEventListener("submit", event => {
  event.preventDefault();
  const values = new FormData(event.currentTarget);
  browse(values.get("site"), values.get("path"));
});
load("local");
