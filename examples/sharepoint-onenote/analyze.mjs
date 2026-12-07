import { join } from "node:path";
import { pathToFileURL } from "node:url";

const revisionMarker = "109add3f-911b-49f5-a5d0-1791edc8aed8";
const packageMarker = "638de92f-a6d4-4bc1-9a36-b3fc2511a5b7";
const sectionType = "7b5c52e4-d88c-4da7-aeb1-5378d02996d3";
const hex = (value) => "0x" + value.toString(16);
const utf16 = new TextDecoder("utf-16le");
const objectNames = {
  0x60007: "Section",
  0x60008: "Page series",
  0x6000b: "Page",
  0x6000c: "Outline",
  0x6000d: "Outline element",
  0x6000e: "Rich text",
  0x60011: "Image",
  0x60019: "Outline group",
  0x60022: "Table",
  0x6002c: "Title",
  0x60035: "Embedded file",
  0x60037: "Page manifest",
};
const propertyNames = {
  0x1c001c22: "Rich text (Unicode)",
  0x1c003498: "Rich text (legacy)",
  0x1c001cf3: "Cached page title",
  0x1c001d3c: "Cached title",
  0x24001c1f: "Content references",
  0x24001c20: "Child object references",
  0x2c001d63: "Child object space references",
  0x20001c3f: "Picture reference",
  0x24001d5f: "Title references",
  0x1c00343e: "Embedded file reference",
};
const nodeNames = {
  0x004: "Root object space",
  0x008: "Object space manifest list",
  0x014: "Object space manifest start",
  0x010: "Revision manifest list",
  0x01b: "Revision manifest start",
  0x01e: "Revision manifest start (v6)",
  0x01f: "Revision manifest start (v7)",
  0x01c: "End revision manifest",
  0x059: "Root object reference",
  0x05a: "Root object reference (extended)",
  0x090: "Embedded file data store list",
  0x094: "Embedded file data reference",
};

export const maxSectionBytes = 32 * 1024 * 1024;

export async function sectionBytes(stream) {
  if (!stream) throw new Error("No section bytes received.");
  const reader = stream.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxSectionBytes)
        throw new Error("The .one file exceeds 32 MiB.");
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  return new Uint8Array(Buffer.concat(chunks, size));
}

function chunk(cursor, offsetFormat = 0, lengthFormat = 0) {
  const offsetBytes = cursor.take([8, 4, 2, 4][offsetFormat]);
  const offsetReader = new cursor.constructor(offsetBytes);
  const length =
    cursor[["u32", "u64", "u8", "u16"][lengthFormat]]() *
    (lengthFormat >= 2 ? 8 : 1);
  if (!length && offsetBytes.every((value) => value === 255)) return null;
  const offset =
    offsetReader[["u64", "u32", "u16", "u32"][offsetFormat]]() *
    (offsetFormat >= 2 ? 8 : 1);
  return offset || length ? { offset, length } : null;
}

function readLists(bytes, Cursor, root, transactionLog, transactionCount) {
  const data = (ref) => {
    if (
      !ref ||
      ref.offset < 1024 ||
      ref.length < 12 ||
      ref.offset + ref.length > bytes.length
    ) {
      throw new Error("The file contains an invalid structure reference.");
    }
    return new Cursor(bytes.subarray(ref.offset, ref.offset + ref.length));
  };
  const transactionFragments = [];
  const committed = new Map();
  const seenLog = new Set();
  for (let ref = transactionLog, commits = 0; commits < transactionCount; ) {
    if (!ref || seenLog.has(ref.offset))
      throw new Error("The transaction log is incomplete.");
    seenLog.add(ref.offset);
    const cursor = data(ref);
    const entries = Math.floor((ref.length - 12) / 8);
    for (let i = 0; i < entries && commits < transactionCount; i++) {
      const id = cursor.u32();
      const value = cursor.u32();
      if (id === 1) commits++;
      else committed.set(id, value);
    }
    cursor.offset = entries * 8;
    const next = chunk(cursor);
    transactionFragments.push({ ...ref, next });
    ref = next;
  }

  const lists = [];
  const seen = new Set();
  let budget = 100_000;
  function walk(first) {
    if (!first || seen.has(first.offset)) return;
    const list = { offset: first.offset, fragments: [] };
    lists.push(list);
    let remaining;
    for (let ref = first; ref && remaining !== 0; ) {
      if (seen.has(ref.offset))
        throw new Error(
          "A file node fragment refers to itself or an earlier fragment.",
        );
      seen.add(ref.offset);
      const cursor = data(ref);
      cursor.take(8);
      list.id = cursor.u32();
      remaining ??= committed.get(list.id) ?? 0;
      const sequence = cursor.u32();
      const nodes = [];
      while (remaining && cursor.offset + 4 <= ref.length - 20) {
        const offset = ref.offset + cursor.offset;
        const flags = cursor.u32();
        const kind = flags & 0x3ff;
        if (!kind || kind === 0xff) break;
        if (--budget < 0)
          throw new Error("The structure exceeds 100,000 file nodes.");
        const length = (flags >>> 10) & 0x1fff;
        const body = new Cursor(cursor.take(length - 4));
        const base = (flags >>> 27) & 15;
        const reference = base
          ? chunk(body, (flags >>> 23) & 3, (flags >>> 25) & 3)
          : null;
        const node = {
          offset,
          length,
          kind: hex(kind),
          name: nodeNames[kind] ?? "File node",
          reference,
        };
        if (kind === 4 || kind === 8)
          node.objectSpace = `{{${body.guid()}},${body.u32()}}`;
        nodes.push(node);
        remaining--;
        if (base === 2) walk(reference);
      }
      cursor.offset = ref.length - 20;
      const next = chunk(cursor);
      list.fragments.push({ ...ref, sequence, next, nodes });
      ref = next;
    }
  }
  walk(root);
  return { transactionFragments, lists };
}

function property(id, value) {
  const type = id >>> 26;
  let kind;
  let display;
  if (typeof value === "boolean") {
    kind = type === 2 ? "Boolean" : "Nested property set";
    display = type === 2 ? String(value) : "Present";
  } else if (Array.isArray(value)) {
    kind =
      ["Object", "Object space", "Context"][Math.max(0, (type - 8) >> 1)] +
      " references";
    display = value.join(", ") || "Empty";
  } else if ([0x1c001c22, 0x1c001cf3, 0x1c001d3c, 0x1c00343e].includes(id)) {
    kind = "Text";
    display = utf16.decode(value).replace(/\0+$/, "");
  } else if (id === 0x1c003498) {
    kind = "Text";
    display = new TextDecoder("windows-1252").decode(value).replace(/\0+$/, "");
  } else if (type >= 3 && type <= 6) {
    kind = "Fixed-width value";
    let number = 0n;
    for (let i = value.length - 1; i >= 0; i--)
      number = (number << 8n) | BigInt(value[i]);
    display = `${number} (${hex(number)})`;
  } else {
    kind = "Binary property";
    display = `${value.byteLength.toLocaleString("en")} bytes`;
  }
  return {
    id: hex(id),
    name: propertyNames[id] ?? "Property",
    kind,
    value: display,
  };
}

export async function analyze(
  bytes,
  parserDirectory = process.env.ONENOTE_PARSER_DIR,
) {
  if (!parserDirectory)
    throw new Error(
      "Configure ONENOTE_PARSER_DIR with the OneNote Sync parser’s src folder.",
    );
  const load = (name) =>
    import(pathToFileURL(join(parserDirectory, name + ".ts")).href);
  const [
    { Cursor },
    { readRevisionStore },
    { readFsshttpb },
    { projectSection },
  ] = await Promise.all(
    ["binary", "revision-store", "fsshttpb", "projection"].map(load),
  );
  const cursor = new Cursor(bytes);
  const fileType = cursor.guid();
  if (fileType !== sectionType)
    throw new Error("This file is not a binary OneNote .one section.");
  const fileId = cursor.guid();
  const legacyVersion = cursor.guid();
  const formatId = cursor.guid();
  const desktop = formatId === revisionMarker;
  if (!desktop && formatId !== packageMarker)
    throw new Error("This OneNote storage format is unsupported.");
  const format = desktop ? "revision-store" : "fsshttpb";
  const header = {
    format,
    fileType,
    fileId,
    legacyVersion,
    formatId,
    fileBytes: bytes.length,
  };
  let storage;
  const store = desktop ? readRevisionStore(bytes) : readFsshttpb(bytes);
  if (desktop) {
    header.headerBytes = 1024;
    header.lastWriterVersion = hex(cursor.u32());
    header.oldestWriterVersion = hex(cursor.u32());
    header.newestWriterVersion = hex(cursor.u32());
    header.oldestReaderVersion = hex(cursor.u32());
    cursor.offset = 96;
    header.transactionCount = cursor.u32();
    cursor.offset = 128;
    header.ancestorId = cursor.guid();
    header.fileNameChecksum = hex(cursor.u32());
    header.hashedChunkList = chunk(cursor);
    header.transactionLog = chunk(cursor);
    header.rootFileNodeList = chunk(cursor);
    header.freeChunkList = chunk(cursor);
    header.expectedFileBytes = cursor.u64();
    header.freeBytes = cursor.u64();
    header.fileVersionId = cursor.guid();
    const generation = cursor.take(8);
    header.fileVersionGeneration = new DataView(
      generation.buffer,
      generation.byteOffset,
      8,
    )
      .getBigUint64(0, true)
      .toString();
    header.denyReadFileVersionId = cursor.guid();
    storage = readLists(
      bytes,
      Cursor,
      header.rootFileNodeList,
      header.transactionLog,
      header.transactionCount,
    );
  }
  let pages = [];
  let pageWarning;
  try {
    pages = projectSection(format, store).snapshot.pages.map((page) => ({
      id: page.id,
      title: page.title,
      paragraphs: page.objects
        .filter((object) => object.kind === "text")
        .map((object) => object.text),
    }));
  } catch {
    pageWarning =
      "The native structures were read, but the parser could not reconstruct the page text.";
  }
  const spaces = new Map();
  const revisionSpaces = new Map();
  for (const [space, current] of store.current)
    revisionSpaces.set(current, space);
  for (const [space, current] of store.current) {
    let revision = current;
    for (const visited = new Set(); revision && !visited.has(revision); ) {
      visited.add(revision);
      if (!revisionSpaces.has(revision)) revisionSpaces.set(revision, space);
      revision = store.revisions.get(revision.dependency);
    }
  }
  for (const [id, revision] of store.revisions) {
    const space =
      revision.spaceId ?? revisionSpaces.get(revision) ?? "Unassigned";
    if (!spaces.has(space)) spaces.set(space, { id: space, revisions: [] });
    let objects;
    try {
      objects = revision.objects();
    } catch {
      // An encrypted or unavailable revision can still expose its identity and roots.
    }
    spaces.get(space).revisions.push({
      id,
      dependency: revision.dependency,
      current: store.current.get(space) === revision,
      roots: [...revision.roots].map(([role, object]) => ({ role, object })),
      objects: objects
        ? [...objects].map(([id, object]) => ({
            id,
            jcid: hex(object.jcid),
            name: objectNames[object.jcid] ?? "Object",
            properties: [...object.properties].map(([id, value]) =>
              property(id, value),
            ),
          }))
        : null,
    });
  }
  return {
    header,
    storage,
    pages,
    pageWarning,
    spaces: [...spaces.values()],
    embedded: [...store.files].map(([id, bytes]) => ({
      id,
      bytes: bytes.byteLength,
    })),
  };
}
