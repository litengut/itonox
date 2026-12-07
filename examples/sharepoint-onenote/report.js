const $ = id => document.getElementById(id);
const count = number => number.toLocaleString("en");
const ref = value => value ? `byte ${count(value.offset)}, ${count(value.length)} bytes long` : "None";

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function fields(values) {
  const list = element("dl");
  for (const [label, value] of values) list.append(element("dt", label), element("dd", value));
  return list;
}

function expandable(title, content, open = false) {
  const details = element("details");
  details.append(element("summary", title));
  function populate() {
    details.append(...content());
  }
  if (open) {
    details.open = true;
    populate();
  } else {
    details.addEventListener("toggle", () => {
      if (details.open && details.children.length === 1) populate();
    });
  }
  return details;
}

function makeReport({ header, storage, pages, pageWarning, spaces, embedded }, marker) {
  const pageText = expandable(`Page text (${count(pages.length)})`, () => {
    if (!pages.length) return [element("p", pageWarning ?? "No pages were recovered.")];
    return pages.map((page, index) => {
      const paragraphs = page.paragraphs.filter(text => text.trim());
      return expandable(page.title || `Untitled page ${index + 1}`, () => [
        ...(paragraphs.length ? paragraphs.map(text => {
          const paragraph = element("p", text);
          if (text === marker) paragraph.className = "revision-marker";
          return paragraph;
        }) : [element("p", "No typed body text found.")]),
      ], marker ? paragraphs.includes(marker) : index === 0);
    });
  }, true);

  const headerReport = expandable("Header", () => [fields([
    ["Storage format", header.format === "revision-store" ? "OneNote revision store" : "OneNote FSSHTTPB package"],
    ["File size", `${count(header.fileBytes)} bytes`],
    ["File type GUID", header.fileType],
    ["File identity GUID", header.fileId],
    ["Legacy version GUID", header.legacyVersion],
    ["Format GUID", header.formatId],
    ...(storage ? [
      ["Header size", `${count(header.headerBytes)} bytes`],
      ["Expected file size", `${count(header.expectedFileBytes)} bytes`],
      ["File version GUID", header.fileVersionId],
      ["File version generation", header.fileVersionGeneration],
      ["Deny-read version GUID", header.denyReadFileVersionId],
      ["Table-of-contents ancestor GUID", header.ancestorId],
      ["File name checksum", header.fileNameChecksum],
      ["Last writer version", header.lastWriterVersion],
      ["Writer version range", `${header.oldestWriterVersion} to ${header.newestWriterVersion}`],
      ["Oldest reader version", header.oldestReaderVersion],
      ["Committed transactions", count(header.transactionCount)],
      ["First transaction log fragment", ref(header.transactionLog)],
      ["First root file node fragment", ref(header.rootFileNodeList)],
      ["Free chunk list", ref(header.freeChunkList)],
      ["Free bytes", count(header.freeBytes)],
      ["Hashed chunk list", ref(header.hashedChunkList)],
    ] : []),
  ])]);

  const lists = expandable("Root file node list and linked fragments", () => {
    if (!storage) return [element("p", "This FSSHTTPB package uses data elements and a storage index in place of revision-store file node lists.")];
    const transactions = expandable(`Transaction log fragments (${count(storage.transactionFragments.length)})`, () =>
      storage.transactionFragments.map(fragment => fields([
        ["Location", ref(fragment)], ["Next fragment", ref(fragment.next)],
      ])));
    return [
      transactions,
      ...storage.lists.map((list, index) => expandable(
        `${index === 0 ? "Root file node list" : `File node list ${list.id}`} (${count(list.fragments.length)} fragments)`,
        () => list.fragments.map(fragment => expandable(
          `Fragment ${fragment.sequence + 1} at byte ${count(fragment.offset)}`,
          () => [
            fields([["Location", ref(fragment)], ["Next fragment", ref(fragment.next)]]),
            ...fragment.nodes.map(node => fields([
              ["Node", `${node.name} (${node.kind})`],
              ["Location", ref(node)],
              ...(node.reference ? [["Points to", ref(node.reference)]] : []),
              ...(node.objectSpace ? [["Object space", node.objectSpace]] : []),
            ])),
          ],
        )),
      )),
    ];
  });

  const pageTitles = new Map(pages.map(page => [page.id, page.title || "Untitled page"]));
  const sectionSpace = storage?.lists[0]?.fragments.flatMap(fragment => fragment.nodes)
    .find(node => node.kind === "0x4")?.objectSpace;
  const revisions = expandable(`Object spaces and revision manifests (${count(spaces.length)})`, () =>
    spaces.map(space => expandable(
      space.id === sectionSpace ? `Section object space ${space.id}` :
        pageTitles.has(space.id) ? `${pageTitles.get(space.id)} (page object space)` : `Object space ${space.id}`, () =>
      space.revisions.map(revision => expandable(
        `${revision.current ? "Current revision" : "Revision"} ${revision.id}`, () => [
          fields([
            ["Object space ID", space.id],
            ["Depends on", revision.dependency || "None"],
            ...revision.roots.map(root => [`Root object, role ${root.role}`, root.object || "None"]),
          ]),
          ...(revision.objects ? [
            expandable(`Objects and property sets (${count(revision.objects.length)})`, () =>
              revision.objects.map(object => expandable(`${object.name} (${object.jcid}) ${object.id}`, () =>
                object.properties.length ? [fields(object.properties.map(property => [
                  `${property.name} (${property.id}, ${property.kind})`, property.value,
                ]))] : [element("p", "No property values recorded in this revision.")],
              ))),
          ] : [element("p", "The objects in this revision could not be decoded.")]),
        ],
      )),
    )),
  );

  const attachments = expandable(`Embedded file records (${count(embedded.length)})`, () =>
    embedded.length ? [fields(embedded.map(file => [file.id, `${count(file.bytes)} bytes`]))] :
      [element("p", "No embedded file records exposed by this storage reader.")]);
  return [pageText, headerReport, lists, revisions, attachments];
}

let active;
let stageSource;
let downloadUrl;
let pushTicket;

function resetPush() {
  pushTicket = undefined;
  $("push-revision").hidden = true;
  $("push-revision").disabled = false;
  $("open-published-revision").hidden = true;
  $("open-published-revision").removeAttribute("href");
}

function resetRevision() {
  resetPush();
  stageSource = undefined;
  $("stage-revision").disabled = false;
  $("revision-controls").hidden = true;
  $("revision-status").textContent = "";
  $("download-revision").hidden = true;
  $("download-revision").removeAttribute("href");
  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  downloadUrl = undefined;
}

async function run(name, url, options = {}, revisionQuery = null) {
  active?.abort();
  const controller = active = new AbortController();
  resetRevision();
  $("analyzer").open = true;
  $("analyzer").scrollIntoView({ block: "nearest" });
  $("analyzer-report").replaceChildren();
  $("analyzer-status").textContent = `Reading ${name}…`;
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (response.status === 413) throw new Error("The .one file exceeds 32 MiB.");
    const result = await response.json();
    if (controller.signal.aborted) return;
    if (!response.ok) throw new Error(result.error ?? "Could not read the section.");
    $("analyzer-status").textContent = name;
    $("analyzer-report").append(...makeReport(result));
    if (result.header.format === "fsshttpb") {
      stageSource = { name, options, revisionQuery };
      $("revision-controls").hidden = false;
      $("revision-status").textContent = "Adds a separate text box with a timestamped marker below the content on the first writable page.";
    }
  } catch (error) {
    if (!controller.signal.aborted) $("analyzer-status").textContent = error.message;
  }
}

export function analyzeSharePoint(entry) {
  const query = { site: entry.site, path: entry.path };
  return run(entry.name, "/api/analyze?" + new URLSearchParams(query), {}, { source: "sharepoint", ...query });
}

export function analyzeOneDrive(entry) {
  const query = {
    item: entry.itemId, parent: entry.parentId, name: entry.name,
  };
  return run(entry.name, "/api/onedrive/analyze?" + new URLSearchParams(query), {}, { source: "drive", ...query });
}

$("stage-revision").addEventListener("click", async () => {
  if (!stageSource) return;
  const { name, options, revisionQuery } = stageSource;
  active?.abort();
  const controller = active = new AbortController();
  const status = $("revision-status");
  const download = $("download-revision");
  resetPush();
  $("stage-revision").disabled = true;
  download.hidden = true;
  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  downloadUrl = undefined;
  status.textContent = "Staging and reopening the test copy…";
  try {
    const url = "/api/test-revision" + (revisionQuery ? "?" + new URLSearchParams(revisionQuery) : "");
    const response = await fetch(url, { ...options, method: "POST", signal: controller.signal });
    if (!response.ok) throw new Error((await response.json()).error ?? "The test revision could not be staged.");
    const marker = response.headers.get("X-OneNote-Test-Marker");
    const file = await response.blob();
    const checked = await fetch("/api/analyze", {
      method: "POST", body: file, signal: controller.signal,
      headers: { "Content-Type": "application/octet-stream" },
    });
    const report = await checked.json();
    if (controller.signal.aborted) return;
    if (!checked.ok || !marker || !report.pages.some(page => page.paragraphs.some(text => text.includes(marker)))) {
      throw new Error("The generated copy did not pass the analyzer readback.");
    }
    downloadUrl = URL.createObjectURL(file);
    download.href = downloadUrl;
    download.download = name.replace(/\.one$/i, "") + ".test-revision.one";
    download.hidden = false;
    $("analyzer-status").textContent = download.download;
    const page = report.pages.find(page => page.paragraphs.includes(marker));
    pushTicket = response.headers.get("X-OneNote-Push-Ticket");
    $("push-revision").hidden = !pushTicket;
    status.textContent = `The analyzer found the box on “${page.title || "Untitled page"}”. ${pushTicket ? "Download the revised file or push it to SharePoint." : "Download the revised file."}`;
    $("analyzer-report").replaceChildren(...makeReport(report, marker));
  } catch (error) {
    if (!controller.signal.aborted) status.textContent = error.message;
  } finally {
    if (!controller.signal.aborted) $("stage-revision").disabled = false;
  }
});

$("push-revision").addEventListener("click", async () => {
  const ticket = pushTicket;
  if (!ticket) return;
  const push = $("push-revision");
  const stage = $("stage-revision");
  const status = $("revision-status");
  push.disabled = true;
  stage.disabled = true;
  status.textContent = "Uploading the revised .one file and checking its marker…";
  try {
    const response = await fetch("/api/push-test-revision", {
      method: "POST",
      headers: { "X-OneNote-Push-Ticket": ticket },
    });
    const result = await response.json();
    if (pushTicket !== ticket) return;
    if (!response.ok) throw new Error(result.error ?? "SharePoint did not confirm the upload.");
    resetPush();
    stage.disabled = false;
    const link = $("open-published-revision");
    link.href = result.href;
    link.hidden = false;
    status.textContent = `SharePoint accepted the file and readback verified the marker in ${result.name}.`;
  } catch (error) {
    if (pushTicket === ticket) {
      status.textContent = error.message;
      push.disabled = false;
      stage.disabled = false;
    }
  }
});

$("analyzer-form").addEventListener("submit", event => {
  event.preventDefault();
  const [file] = $("one-file").files;
  if (file) run(file.name, "/api/analyze", {
    method: "POST",
    body: file,
    headers: { "Content-Type": "application/octet-stream" },
  });
});
