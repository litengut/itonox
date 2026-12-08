import { randomUUID } from "node:crypto";

import { Cursor, nativeId, requireValid } from "../parser/binary";
import { readFsshttpb, readPackageRoot } from "../parser/fsshttpb";

import type { NativeObject } from "../parser/binary";

export const limit = 512 * 1024 * 1024;
export const join = (...bytes: Uint8Array[]) => Buffer.concat(bytes);
export const u16 = (value: number) => Buffer.from([value & 255, value >>> 8]);
export function u32(value: number) {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value >>> 0);
  return bytes;
}
export function guidBytes(guid: string) {
  const bytes = Buffer.from(guid.replaceAll("-", ""), "hex");
  bytes.subarray(0, 4).reverse();
  bytes.subarray(4, 6).reverse();
  bytes.subarray(6, 8).reverse();
  return bytes;
}
export function id(value: string) {
  if (!value) return Buffer.of(0);
  const match = /^\{\{([\da-f-]{36})\},(\d+)\}$/.exec(value);
  requireValid(match);
  const count = Number(match[2]);
  return join(
    count < 32 ? Buffer.of((count << 3) | 4) : join(Buffer.of(128), u32(count)),
    guidBytes(match[1]!),
  );
}
function compact(value: number) {
  if (value === 0) return Buffer.of(0);
  let length = 1;
  while (value >= 128 ** length) length++;
  let encoded = value * 2 ** length + 2 ** (length - 1);
  return Buffer.from(
    Array.from({ length }, () => {
      const byte = encoded % 256;
      encoded = Math.floor(encoded / 256);
      return byte;
    }),
  );
}
function frame(type: number, payload: Uint8Array, children?: Uint8Array[]) {
  const flags = children ? 4 : 0;
  const header =
    type < 64 && payload.length < 128
      ? u16((type << 3) | (payload.length << 9) | flags)
      : u32((type << 3) | (Math.min(payload.length, 32767) << 17) | flags | 2);
  const end = type < 64 ? Buffer.of((type << 2) | 1) : u16((type << 2) | 3);
  return join(
    header,
    ...(payload.length >= 32767 ? [compact(payload.length)] : []),
    payload,
    ...(children ?? []),
    ...(children ? [end] : []),
  );
}
export function one<T>(items: T[]): T {
  requireValid(items.length === 1);
  return items[0]!;
}
const context = "{{84defab9-aaa3-4a0d-a3a8-520c77ac7073},1}";
const rootRoleGuid = "4a3717f8-1c14-49e7-9526-81d942de1741";
const freshId = () => nativeId(randomUUID(), 1);
export type Update = NonNullable<NativeObject["encoding"]> & {
  id: string;
  jcid: number;
  blob?: { id: string; bytes: Uint8Array };
};

export function openPackage(bytes: Uint8Array, pageId: string) {
  requireValid(bytes.length >= 68 && bytes.length <= limit);
  const header = new Cursor(bytes);
  requireValid(header.guid() === "7b5c52e4-d88c-4da7-aeb1-5378d02996d3");
  header.take(32);
  requireValid(header.guid() === "638de92f-a6d4-4bc1-9a36-b3fc2511a5b7");
  const store = readFsshttpb(bytes);
  let current = store.current.get(pageId);
  if (!current)
    throw new Error(
      "The current OneNote page or object ID is unavailable or ambiguous.",
    );
  const objects = new Map<string, NativeObject>();
  const roots = new Map<number, string>();
  const seen = new Set<typeof current>();
  while (current) {
    requireValid(!seen.has(current));
    seen.add(current);
    for (const [key, object] of current.objects())
      if (!objects.has(key)) objects.set(key, object);
    for (const [role, key] of current.roots)
      if (!roots.has(role)) roots.set(role, key);
    if (!current.dependency) break;
    current = store.revisions.get(current.dependency);
    requireValid(current);
  }
  const manifest = objects.get(roots.get(1) ?? "");
  const page = one(
    objectRefs(manifest, 0x24001c1f).filter(
      (key) => objects.get(key)?.jcid === 0x6000b,
    ),
  );
  return {
    objects,
    page,
    roots,
    write: (updates: Update[]) => {
      const root = readPackageRoot(bytes);
      const pkg = one(root.children.filter((child) => child.type === 0x15));
      const rootData = new Cursor(root.bytes);
      const indexId = rootData.extendedGuid();
      const element = (key: string) =>
        one(
          pkg.children.filter(
            (item) => new Cursor(item.bytes).extendedGuid() === key,
          ),
        );
      const index = element(indexId);
      let cellId = "";
      let mappingPrefix: Uint8Array = Buffer.alloc(0);
      const mapping = one(
        index.children.filter((item) => {
          if (item.type !== 0x0e) return false;
          const cursor = new Cursor(item.bytes);
          const ctx = cursor.extendedGuid();
          if ((ctx && ctx !== context) || cursor.extendedGuid() !== pageId)
            return false;
          mappingPrefix = item.bytes.subarray(0, cursor.offset);
          cellId = cursor.extendedGuid();
          return true;
        }),
      );
      const cell = element(cellId);
      const active = one(cell.children.filter((item) => item.type === 0x0b));
      const serialGuid = guidBytes(randomUUID());
      let serialNo = 0;
      const serial = () =>
        join(Buffer.of(128), serialGuid, u32(++serialNo), u32(0));
      const record = (key: string, type: number, children: Uint8Array[]) =>
        frame(1, join(id(key), serial(), compact(type)), children);

      // Append a new immutable MS-FSSHTTPB revision (new StorageIndex, new
      // CellManifest, new RevisionManifest with all effective roots, new
      // ObjectGroup, new serials on 0x0e/0x0d, and new header version GUID).
      const changedIds = new Set(updates.map((update) => update.id));
      requireValid(changedIds.size === updates.length);

      const declarations: Uint8Array[] = [],
        data: Uint8Array[] = [],
        blobs: Uint8Array[] = [];
      for (const update of updates) {
        function partition(
          number: number,
          payload: Uint8Array,
          refs: string[],
          cells: [string, string][],
        ) {
          declarations.push(
            frame(
              0x18,
              join(
                id(update.id),
                compact(number),
                compact(payload.length),
                compact(refs.length),
                compact(cells.length),
              ),
            ),
          );
          data.push(
            frame(
              0x16,
              join(
                compact(refs.length),
                ...refs.map(id),
                compact(cells.length),
                ...cells.flatMap((pair) => pair.map(id)),
                compact(payload.length),
                payload,
              ),
            ),
          );
        }
        partition(4, u32(update.jcid), [], []);
        partition(1, update.payload, update.refs, update.cells);
        if (update.blob) {
          const blobId = id(update.blob.id);
          declarations.push(
            frame(5, join(id(update.id), blobId, compact(2), Buffer.of(0, 0))),
          );
          data.push(frame(0x1c, join(Buffer.of(0, 0), blobId)));
          blobs.push(
            record(update.blob.id, 10, [
              frame(
                2,
                join(compact(update.blob.bytes.length), update.blob.bytes),
              ),
            ]),
          );
        }
      }

      const nextIndex = freshId();
      const nextCell = freshId();
      const newRevId = freshId();
      const newRevManifestId = freshId();
      const newGroupId = freshId();

      const rootDeclarations = [...roots]
        .sort(([a], [b]) => a - b)
        .map(([role, key]) =>
          frame(0x0a, join(id(nativeId(rootRoleGuid, role)), id(key))),
        );
      const newGroup = record(newGroupId, 5, [
        frame(0x1d, Buffer.alloc(0), declarations),
        frame(0x1e, Buffer.alloc(0), data),
      ]);
      const newRevManifest = record(newRevManifestId, 4, [
        frame(0x1a, join(id(newRevId), active.bytes)),
        ...rootDeclarations,
        frame(0x19, id(newGroupId)),
      ]);
      const updatedCell = record(
        nextCell,
        3,
        cell.children.map((item) =>
          item === active ? frame(0x0b, id(newRevId)) : item.raw,
        ),
      );
      const updatedIndex = record(nextIndex, 1, [
        ...index.children.map((item) =>
          item === mapping
            ? frame(0x0e, join(mappingPrefix, id(nextCell), serial()))
            : item.raw,
        ),
        frame(0x0d, join(id(newRevId), id(newRevManifestId), serial())),
      ]);

      const packageData = frame(pkg.type, pkg.bytes, [
        ...pkg.children.map((item) => {
          if (item === index) return updatedIndex;
          if (item === cell) return updatedCell;
          return item.raw;
        }),
        newRevManifest,
        newGroup,
        ...blobs,
      ]);
      const output = join(
        bytes.subarray(0, 32),
        guidBytes(randomUUID()),
        bytes.subarray(48, 68),
        frame(
          root.type,
          join(id(nextIndex), root.bytes.subarray(rootData.offset)),
          root.children.map((item) => (item === pkg ? packageData : item.raw)),
        ),
        bytes.subarray(68 + root.raw.length),
      );
      requireValid(output.length <= limit);
      return output;
    },
  };
}

export function objectRefs(
  object: NativeObject | undefined,
  property: number,
): string[] {
  const value = object?.properties.get(property);
  return Array.isArray(value) ? value : [];
}

function fileTime64(ms: number): Buffer {
  // Windows FILETIME: 100-nanosecond intervals since 1601-01-01
  const ticks = BigInt(ms) * 10000n + 116444736000000000n;
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(ticks);
  return buf;
}

function unixTime32(ms: number): Buffer {
  // OneNote Time32: seconds since 1980-01-01
  const secs = Math.max(0, Math.floor((ms - Date.UTC(1980, 0, 1)) / 1000));
  return u32(secs);
}

function encodePropertySet(fields: [number, Uint8Array][]): Uint8Array {
  return join(
    u16(fields.length),
    ...fields.map(([key]) => u32(key)),
    ...fields.map(([, value]) => value),
  );
}

function encodeBin(value: Uint8Array): Uint8Array {
  return join(u32(value.length), value);
}

function encodeUtf16(value: string): Uint8Array {
  return encodeBin(Buffer.from(value, "utf16le"));
}

function encodeUtf16Null(value: string): Uint8Array {
  return encodeBin(Buffer.from(value + "\0", "utf16le"));
}

function parseExGuidStrict(value: string): { guid: string; n: number } {
  const match = /^\{\{([\da-f-]{36})\},(\d+)\}$/i.exec(value);
  requireValid(match);
  const n = Number(match[2]);
  requireValid(n >= 0 && n <= 255);
  return { guid: match[1]!.toLowerCase(), n };
}

/**
 * Append a brand-new blank page with `title` to an FSSHTTPB `.one` section.
 * Returns the updated `.one` bytes and the new page's `pageId` (cell ExtendedGUID).
 */
export function addPageToPackage(
  bytes: Uint8Array,
  title: string,
): { bytes: Uint8Array; pageId: string } {
  requireValid(bytes.length >= 68 && bytes.length <= limit);
  const header = new Cursor(bytes);
  requireValid(header.guid() === "7b5c52e4-d88c-4da7-aeb1-5378d02996d3");
  header.take(32);
  requireValid(header.guid() === "638de92f-a6d4-4bc1-9a36-b3fc2511a5b7");

  const store = readFsshttpb(bytes);
  // Locate the section root cell (root role 1 has jcid 0x60007)
  let sectionCellKey = "";
  let sectionNodeId = "";
  let sectionNodeObj: NativeObject | undefined;
  let sectionRoots = new Map<number, string>();
  for (const [cellKey, rev] of store.current) {
    let cur: typeof rev | undefined = rev;
    const roots = new Map<number, string>();
    const objs = new Map<string, NativeObject>();
    const seen = new Set<typeof rev>();
    while (cur) {
      if (seen.has(cur)) break;
      seen.add(cur);
      for (const [r, id] of cur.roots) if (!roots.has(r)) roots.set(r, id);
      for (const [k, o] of cur.objects()) if (!objs.has(k)) objs.set(k, o);
      cur = cur.dependency ? store.revisions.get(cur.dependency) : undefined;
    }
    const r1 = roots.get(1);
    const rootObj = r1 ? objs.get(r1) : undefined;
    if (r1 && rootObj?.jcid === 0x60007) {
      sectionCellKey = cellKey;
      sectionNodeId = r1;
      sectionNodeObj = rootObj;
      sectionRoots = roots;
      break;
    }
  }
  requireValid(sectionCellKey && sectionNodeId && sectionNodeObj?.encoding);

  const root = readPackageRoot(bytes);
  const pkg = one(root.children.filter((child) => child.type === 0x15));
  const rootData = new Cursor(root.bytes);
  const indexId = rootData.extendedGuid();
  const element = (key: string) =>
    one(
      pkg.children.filter(
        (item) => new Cursor(item.bytes).extendedGuid() === key,
      ),
    );
  const index = element(indexId);

  // Find section cell's mapping and active revision
  let secCellManifestId = "";
  let secMappingPrefix: Uint8Array = Buffer.alloc(0);
  const secMapping = one(
    index.children.filter((item) => {
      if (item.type !== 0x0e) return false;
      const c = new Cursor(item.bytes);
      const ctx = c.extendedGuid();
      if ((ctx && ctx !== context) || c.extendedGuid() !== sectionCellKey)
        return false;
      secMappingPrefix = item.bytes.subarray(0, c.offset);
      secCellManifestId = c.extendedGuid();
      return true;
    }),
  );
  const secCellEl = element(secCellManifestId);
  const secActiveEl = one(secCellEl.children.filter((i) => i.type === 0x0b));

  // Build fresh IDs for the new page and new immutable section revision
  const now = Date.now();
  const newId = freshId;
  const nextIndex = newId();
  const nextSecCell = newId();
  const newSecRevId = newId();
  const newSecRevManifestId = newId();
  const newSecGroupId = newId();
  const pageGuid = randomUUID();
  const pageCellId = `{{${pageGuid}},1}`;
  const pageSeriesGuid = randomUUID();
  const pageSeriesId = `{{${pageSeriesGuid}},1}`;
  const secPageMetaId = newId();

  const pageManifestId = newId();
  const pageMetaId = newId();
  const revMetaId = newId();
  const pageNodeId = newId();
  const titleNodeId = newId();
  const titleOutlineId = newId();
  const titleOeId = newId();
  const titleTextId = newId();
  const bodyOutlineId = newId();
  const bodyOeId = newId();
  const bodyTextId = newId();

  const cellManifestId = newId();
  const revisionId = newId();
  const revisionManifestId = newId();
  const pageGroupId = newId();

  const serialGuid = guidBytes(randomUUID());
  let serialNo = 0;
  const serial = () =>
    join(Buffer.of(128), serialGuid, u32(++serialNo), u32(0));
  const record = (key: string, type: number, children: Uint8Array[]) =>
    frame(1, join(id(key), serial(), compact(type)), children);

  const safeTitle = title.trim() || "Untitled page";

  // Helper to emit a partition pair into declarations/data arrays
  function emitObject(
    decls: Uint8Array[],
    datas: Uint8Array[],
    objId: string,
    jcid: number,
    payload: Uint8Array,
    refs: string[],
    cells: [string, string][],
  ) {
    const part = (
      num: number,
      p: Uint8Array,
      r: string[],
      c: [string, string][],
    ) => {
      decls.push(
        frame(
          0x18,
          join(
            id(objId),
            compact(num),
            compact(p.length),
            compact(r.length),
            compact(c.length),
          ),
        ),
      );
      datas.push(
        frame(
          0x16,
          join(
            compact(r.length),
            ...r.map(id),
            compact(c.length),
            ...c.flatMap((pair) => pair.map(id)),
            compact(p.length),
            p,
          ),
        ),
      );
    };
    part(4, u32(jcid), [], []);
    part(1, payload, refs, cells);
  }

  // Assign fresh 1-based guidIndices for the new section ObjectGroup
  const secGuidToIdx = new Map<string, number>();
  let secMaxIdx = 0;
  const allocSecSlot = (exGuid: string) => {
    const { guid, n } = parseExGuidStrict(exGuid);
    let gi = secGuidToIdx.get(guid);
    if (gi === undefined) {
      gi = ++secMaxIdx;
      secGuidToIdx.set(guid, gi);
    }
    return ((gi << 8) | n) >>> 0;
  };

  // Update jcidSectionNode (0x60007): append pageSeriesId to its 0x24001c20 children
  const existingSeriesRefs = objectRefs(sectionNodeObj, 0x24001c20);
  const newSeriesRefs = [...existingSeriesRefs, pageSeriesId];
  const secNodeSlots = newSeriesRefs.map(allocSecSlot);
  const secNodePayload = join(
    u32(0x80000000 | secNodeSlots.length),
    ...secNodeSlots.map(u32),
    encodePropertySet([
      [
        0x1c001c30,
        encodeBin(
          (sectionNodeObj.properties.get(0x1c001c30) as Uint8Array) ??
            guidBytes(randomUUID()),
        ),
      ],
      [0x18001c65, fileTime64(now)],
      [0x24001c20, u32(newSeriesRefs.length)],
    ]),
  );

  // New jcidPageMetaData (0x20030) in section cell
  const pageMetaPayload = join(
    u32(0x80000000),
    encodePropertySet([
      [0x1c001cf3, encodeUtf16Null(safeTitle)],
      [0x1c001c30, encodeBin(guidBytes(pageGuid))],
      [0x14001dff, unixTime32(now)],
      [0x14001d82, unixTime32(now)],
      [0x1400348b, unixTime32(now)],
      [0x18001c65, fileTime64(now)],
    ]),
  );

  // New jcidPageSeriesNode (0x60008) in section cell: 1 oid (secPageMetaId) + 1 osid (pageCellId)
  const psOidSlot = allocSecSlot(secPageMetaId);
  const psOsidSlot = allocSecSlot(pageCellId);
  const pageSeriesPayload = join(
    u32(1), // 1 oid, bit 31 clear -> osid stream follows
    u32(psOidSlot),
    u32(1), // 1 osid
    u32(psOsidSlot),
    encodePropertySet([
      [0x1c001c30, encodeBin(guidBytes(pageSeriesGuid))],
      [0x2c001d63, u32(1)],
      [0x18001c65, fileTime64(now)],
      [0x24003442, u32(1)],
    ]),
  );

  const secNewDecls: Uint8Array[] = [];
  const secNewDatas: Uint8Array[] = [];
  emitObject(secNewDecls, secNewDatas, secPageMetaId, 0x20030, pageMetaPayload, [], []);
  emitObject(
    secNewDecls,
    secNewDatas,
    pageSeriesId,
    0x60008,
    pageSeriesPayload,
    [secPageMetaId],
    [[context, pageCellId]],
  );
  emitObject(
    secNewDecls,
    secNewDatas,
    sectionNodeId,
    0x60007,
    secNodePayload,
    newSeriesRefs,
    [],
  );

  const secRootDecls = [...sectionRoots]
    .sort(([a], [b]) => a - b)
    .map(([role, key]) =>
      frame(0x0a, join(id(nativeId(rootRoleGuid, role)), id(key))),
    );
  const newSecGroup = record(newSecGroupId, 5, [
    frame(0x1d, Buffer.alloc(0), secNewDecls),
    frame(0x1e, Buffer.alloc(0), secNewDatas),
  ]);
  const newSecRevManifest = record(newSecRevManifestId, 4, [
    frame(0x1a, join(id(newSecRevId), secActiveEl.bytes)),
    ...secRootDecls,
    frame(0x19, id(newSecGroupId)),
  ]);
  const updatedSecCell = record(
    nextSecCell,
    3,
    secCellEl.children.map((item) =>
      item === secActiveEl ? frame(0x0b, id(newSecRevId)) : item.raw,
    ),
  );

  // Build the new Page cell's ObjectGroup with 1-based group-wide guidIndices
  const pgGuidToIdx = new Map<string, number>();
  let pgMaxIdx = 0;
  const pgSlot = (exGuid: string) => {
    const { guid, n } = parseExGuidStrict(exGuid);
    let gi = pgGuidToIdx.get(guid);
    if (gi === undefined) {
      gi = ++pgMaxIdx;
      pgGuidToIdx.set(guid, gi);
    }
    return ((gi << 8) | n) >>> 0;
  };
  const pgObj = (
    objId: string,
    jcid: number,
    refs: string[],
    fields: [number, Uint8Array][],
  ) => {
    const slots = refs.map(pgSlot);
    emitObject(
      pgDecls,
      pgDatas,
      objId,
      jcid,
      join(
        u32(0x80000000 | slots.length),
        ...slots.map(u32),
        encodePropertySet(fields),
      ),
      refs,
      [],
    );
  };

  const pgDecls: Uint8Array[] = [];
  const pgDatas: Uint8Array[] = [];
  const float32 = (v: number) => {
    const b = Buffer.alloc(4);
    b.writeFloatLE(v);
    return b;
  };
  const now32 = unixTime32(now);

  // Title RichTextOENode (0x6000e)
  pgObj(titleTextId, 0x6000e, [], [
    [0x14001d7a, now32],
    [0x1c001c22, encodeUtf16Null(safeTitle)],
    [(0x80000000 | 0x08001cb4) >>> 0, Buffer.alloc(0)],
    [0x10001cfe, u16(0x0409)],
  ]);
  // Title OutlineElementNode (0x6000d)
  pgObj(titleOeId, 0x6000d, [titleTextId], [
    [0x14001d7a, now32],
    [0x24001c1f, u32(1)],
  ]);
  // Title OutlineNode (0x6000c)
  pgObj(titleOutlineId, 0x6000c, [titleOeId], [
    [0x14001d7a, now32],
    [0x24001c20, u32(1)],
  ]);
  // TitleNode (0x6002c)
  pgObj(titleNodeId, 0x6002c, [titleOutlineId], [
    [0x14001d7a, now32],
    [0x24001c20, u32(1)],
    [0x14001c14, float32(36)],
    [0x14001c15, float32(28)],
  ]);
  // Initial body outline (so OneNote and stageTextBoxes have a baseline outline)
  pgObj(bodyTextId, 0x6000e, [], [
    [0x14001d7a, now32],
    [0x10001cfe, u16(0x0409)],
    [0x1c001c22, encodeUtf16Null(safeTitle)],
  ]);
  pgObj(bodyOeId, 0x6000d, [bodyTextId], [
    [0x14001d7a, now32],
    [0x24001c1f, u32(1)],
  ]);
  pgObj(bodyOutlineId, 0x6000c, [bodyOeId], [
    [0x14001d7a, now32],
    [0x14001c14, float32(36)],
    [0x14001c15, float32(84)],
    [0x24001c20, u32(1)],
  ]);
  // PageNode (0x6000b)
  pgObj(pageNodeId, 0x6000b, [titleNodeId, bodyOutlineId], [
    [0x14001d7a, now32],
    [0x1c001d3c, encodeUtf16Null(safeTitle)],
    [0x24001d5f, u32(1)],
    [0x24001c20, u32(1)],
  ]);
  // PageManifestNode (0x60037) - root role 1
  pgObj(pageManifestId, 0x60037, [pageNodeId], [[0x24001c1f, u32(1)]]);
  // PageMetaData (0x20030) - root role 2
  emitObject(pgDecls, pgDatas, pageMetaId, 0x20030, pageMetaPayload, [], []);
  // RevisionMetaData (0x20044) - root role 4
  pgObj(revMetaId, 0x20044, [], [[0x18001d77, fileTime64(now)]]);

  const roleRoot = (n: number) => `{{4a3717f8-1c14-49e7-9526-81d942de1741},${n}}`;
  const newCellManifest = record(cellManifestId, 3, [
    frame(0x0b, id(revisionId)),
  ]);
  const newRevisionManifest = record(revisionManifestId, 4, [
    frame(0x1a, join(id(revisionId), Buffer.of(0))),
    frame(0x0a, join(id(roleRoot(1)), id(pageManifestId))),
    frame(0x0a, join(id(roleRoot(2)), id(pageMetaId))),
    frame(0x0a, join(id(roleRoot(4)), id(revMetaId))),
    frame(0x19, id(pageGroupId)),
  ]);
  const newPageGroup = record(pageGroupId, 5, [
    frame(0x1d, Buffer.alloc(0), pgDecls),
    frame(0x1e, Buffer.alloc(0), pgDatas),
  ]);

  const updatedIndex = record(nextIndex, 1, [
    ...index.children.map((c) =>
      c === secMapping
        ? frame(0x0e, join(secMappingPrefix, id(nextSecCell), serial()))
        : c.raw,
    ),
    frame(0x0d, join(id(newSecRevId), id(newSecRevManifestId), serial())),
    frame(0x0e, join(id(context), id(pageCellId), id(cellManifestId), serial())),
    frame(0x0d, join(id(revisionId), id(revisionManifestId), serial())),
  ]);

  const packageData = frame(pkg.type, pkg.bytes, [
    ...pkg.children.map((item) => {
      if (item === index) return updatedIndex;
      if (item === secCellEl) return updatedSecCell;
      return item.raw;
    }),
    newSecRevManifest,
    newSecGroup,
    newCellManifest,
    newRevisionManifest,
    newPageGroup,
  ]);

  const output = join(
    bytes.subarray(0, 32),
    guidBytes(randomUUID()),
    bytes.subarray(48, 68),
    frame(
      root.type,
      join(id(nextIndex), root.bytes.subarray(rootData.offset)),
      root.children.map((item) => (item === pkg ? packageData : item.raw)),
    ),
    bytes.subarray(68 + root.raw.length),
  );
  requireValid(output.length <= limit);
  return { bytes: output, pageId: pageCellId };
}

/**
 * Remove a page from an FSSHTTPB `.one` section package and garbage-collect
 * its unreferenced cell/revision/object-group/blob data elements.
 */
export function removePageFromPackage(
  bytes: Uint8Array,
  pageId: string,
): Uint8Array {
  requireValid(bytes.length >= 68 && bytes.length <= limit && Boolean(pageId));
  const header = new Cursor(bytes);
  requireValid(header.guid() === "7b5c52e4-d88c-4da7-aeb1-5378d02996d3");
  header.take(32);
  requireValid(header.guid() === "638de92f-a6d4-4bc1-9a36-b3fc2511a5b7");

  const store = readFsshttpb(bytes);
  let sectionCellKey = "";
  let sectionNodeId = "";
  let sectionNodeObj: NativeObject | undefined;
  let secObjects = new Map<string, NativeObject>();
  let sectionRoots = new Map<number, string>();
  for (const [cellKey, rev] of store.current) {
    let cur: typeof rev | undefined = rev;
    const roots = new Map<number, string>();
    const objs = new Map<string, NativeObject>();
    const seen = new Set<typeof rev>();
    while (cur) {
      if (seen.has(cur)) break;
      seen.add(cur);
      for (const [r, objId] of cur.roots) if (!roots.has(r)) roots.set(r, objId);
      for (const [k, o] of cur.objects()) if (!objs.has(k)) objs.set(k, o);
      cur = cur.dependency ? store.revisions.get(cur.dependency) : undefined;
    }
    const r1 = roots.get(1);
    const rootObj = r1 ? objs.get(r1) : undefined;
    if (r1 && rootObj?.jcid === 0x60007) {
      sectionCellKey = cellKey;
      sectionNodeId = r1;
      sectionNodeObj = rootObj;
      secObjects = objs;
      sectionRoots = roots;
      break;
    }
  }
  requireValid(sectionCellKey && sectionNodeId && sectionNodeObj?.encoding);

  const existingSeriesRefs = objectRefs(sectionNodeObj, 0x24001c20);
  const removedSecObjIds = new Set<string>([sectionNodeId]);
  const newSeriesRefs: string[] = [];
  let matched = false;
  for (const seriesId of existingSeriesRefs) {
    const seriesObj = secObjects.get(seriesId);
    const childSpaces = objectRefs(seriesObj, 0x2c001d63);
    if (childSpaces.includes(pageId)) {
      if (childSpaces.length !== 1) {
        throw new Error(
          "Deleting a page from a multi-page series is not supported.",
        );
      }
      matched = true;
      removedSecObjIds.add(seriesId);
      for (const metaId of objectRefs(seriesObj, 0x24003442)) {
        removedSecObjIds.add(metaId);
      }
      continue;
    }
    newSeriesRefs.push(seriesId);
  }
  if (!matched) {
    throw new Error(
      "The current OneNote page or object ID is unavailable or ambiguous.",
    );
  }

  const root = readPackageRoot(bytes);
  const pkg = one(root.children.filter((child) => child.type === 0x15));
  const rootData = new Cursor(root.bytes);
  const indexId = rootData.extendedGuid();
  const elementsById = new Map<
    string,
    { type: number; node: (typeof pkg.children)[number] }
  >();
  for (const node of pkg.children) {
    const c = new Cursor(node.bytes);
    const elId = c.extendedGuid();
    const sType = c.u8();
    if (sType !== 0) {
      requireValid(sType === 0x80);
      c.take(24);
    }
    const elType = c.compact();
    elementsById.set(elId, { type: elType, node });
  }
  const element = (key: string) => {
    const found = elementsById.get(key);
    requireValid(found);
    return found!.node;
  };
  const index = element(indexId);

  // Locate section cell's mapping and active revision
  let secCellManifestId = "";
  let secMappingPrefix: Uint8Array = Buffer.alloc(0);
  const secMapping = one(
    index.children.filter((item) => {
      if (item.type !== 0x0e) return false;
      const c = new Cursor(item.bytes);
      const ctx = c.extendedGuid();
      if ((ctx && ctx !== context) || c.extendedGuid() !== sectionCellKey)
        return false;
      secMappingPrefix = item.bytes.subarray(0, c.offset);
      secCellManifestId = c.extendedGuid();
      return true;
    }),
  );
  const secCellEl = element(secCellManifestId);
  const secActiveEl = one(secCellEl.children.filter((i) => i.type === 0x0b));

  const serialGuid = guidBytes(randomUUID());
  let serialNo = 0;
  const serial = () =>
    join(Buffer.of(128), serialGuid, u32(++serialNo), u32(0));
  const record = (key: string, type: number, children: Uint8Array[]) =>
    frame(1, join(id(key), serial(), compact(type)), children);
  const newId = freshId;
  const nextIndex = newId();
  const nextSecCell = newId();
  const newSecRevId = newId();
  const newSecRevManifestId = newId();
  const newSecGroupId = newId();

  const secGuidToIdx = new Map<string, number>();
  let secMaxIdx = 0;
  const allocSecSlot = (exGuid: string) => {
    const { guid, n } = parseExGuidStrict(exGuid);
    let gi = secGuidToIdx.get(guid);
    if (gi === undefined) {
      gi = ++secMaxIdx;
      secGuidToIdx.set(guid, gi);
    }
    return ((gi << 8) | n) >>> 0;
  };

  const now = Date.now();
  const secNodeSlots = newSeriesRefs.map(allocSecSlot);
  const secNodePayload = join(
    u32(0x80000000 | secNodeSlots.length),
    ...secNodeSlots.map(u32),
    encodePropertySet([
      [
        0x1c001c30,
        encodeBin(
          (sectionNodeObj.properties.get(0x1c001c30) as Uint8Array) ??
            guidBytes(randomUUID()),
        ),
      ],
      [0x18001c65, fileTime64(now)],
      [0x24001c20, u32(newSeriesRefs.length)],
    ]),
  );

  const secNewDecls: Uint8Array[] = [];
  const secNewDatas: Uint8Array[] = [];
  const emitSecPart = (
    num: number,
    p: Uint8Array,
    r: string[],
    c: [string, string][],
  ) => {
    secNewDecls.push(
      frame(
        0x18,
        join(
          id(sectionNodeId),
          compact(num),
          compact(p.length),
          compact(r.length),
          compact(c.length),
        ),
      ),
    );
    secNewDatas.push(
      frame(
        0x16,
        join(
          compact(r.length),
          ...r.map(id),
          compact(c.length),
          ...c.flatMap((pair) => pair.map(id)),
          compact(p.length),
          p,
        ),
      ),
    );
  };
  emitSecPart(4, u32(0x60007), [], []);
  emitSecPart(1, secNodePayload, newSeriesRefs, []);

  const secRootDecls = [...sectionRoots]
    .sort(([a], [b]) => a - b)
    .map(([role, key]) =>
      frame(0x0a, join(id(nativeId(rootRoleGuid, role)), id(key))),
    );
  const newSecGroup = record(newSecGroupId, 5, [
    frame(0x1d, Buffer.alloc(0), secNewDecls),
    frame(0x1e, Buffer.alloc(0), secNewDatas),
  ]);
  const newSecRevManifest = record(newSecRevManifestId, 4, [
    frame(0x1a, join(id(newSecRevId), secActiveEl.bytes)),
    ...secRootDecls,
    frame(0x19, id(newSecGroupId)),
  ]);
  const updatedSecCell = record(
    nextSecCell,
    3,
    secCellEl.children.map((item) =>
      item === secActiveEl ? frame(0x0b, id(newSecRevId)) : item.raw,
    ),
  );

  // Garbage-collect the deleted page's unreferenced cell, revisions, groups, and blobs.
  const revToManifest = new Map<string, string>();
  for (const item of index.children) {
    if (item.type !== 0x0d) continue;
    const c = new Cursor(item.bytes);
    const revId = c.extendedGuid();
    revToManifest.set(revId, c.extendedGuid());
  }

  const reachableElements = new Set<string>([indexId]);
  const reachableRevs = new Set<string>();
  const revQueue: string[] = [];

  const isDeletedCellMapping = (item: (typeof index.children)[number]) => {
    if (item.type !== 0x0e) return false;
    const c = new Cursor(item.bytes);
    const ctx = c.extendedGuid();
    const spaceId = c.extendedGuid();
    return (!ctx || ctx === context) && spaceId === pageId;
  };

  for (const item of index.children) {
    if (item.type !== 0x0e || isDeletedCellMapping(item)) continue;
    const c = new Cursor(item.bytes);
    c.extendedGuid();
    c.extendedGuid();
    const cellManifestId = c.extendedGuid();
    if (!cellManifestId) continue;
    reachableElements.add(cellManifestId);
    const cellEntry = elementsById.get(cellManifestId);
    if (cellEntry?.type === 3) {
      for (const ch of cellEntry.node.children) {
        if (ch.type === 0x0b) {
          const activeRev = new Cursor(ch.bytes).extendedGuid();
          if (activeRev) revQueue.push(activeRev);
        }
      }
    }
  }

  while (revQueue.length) {
    const revId = revQueue.pop()!;
    if (reachableRevs.has(revId)) continue;
    reachableRevs.add(revId);
    const revManifestId = revToManifest.get(revId);
    if (!revManifestId) continue;
    reachableElements.add(revManifestId);
    const revEntry = elementsById.get(revManifestId);
    if (revEntry?.type !== 4) continue;
    for (const ch of revEntry.node.children) {
      if (ch.type === 0x1a) {
        const c = new Cursor(ch.bytes);
        c.extendedGuid();
        const dep = c.extendedGuid();
        if (dep) revQueue.push(dep);
      } else if (ch.type === 0x19) {
        const groupId = new Cursor(ch.bytes).extendedGuid();
        if (groupId) reachableElements.add(groupId);
      }
    }
  }

  for (const elId of [...reachableElements]) {
    const entry = elementsById.get(elId);
    if (entry?.type !== 5) continue;
    const decls = entry.node.children.find((ch) => ch.type === 0x1d);
    const datas = entry.node.children.find((ch) => ch.type === 0x1e);
    if (decls) {
      for (const decl of decls.children) {
        if (decl.type === 5) {
          const c = new Cursor(decl.bytes);
          c.extendedGuid();
          const blobId = c.extendedGuid();
          if (blobId) reachableElements.add(blobId);
        }
      }
    }
    if (datas) {
      for (const data of datas.children) {
        if (data.type === 0x1c) {
          const c = new Cursor(data.bytes);
          c.many(c.compact(), () => c.extendedGuid());
          c.many(c.compact(), () => [c.extendedGuid(), c.extendedGuid()]);
          const blobId = c.extendedGuid();
          if (blobId) reachableElements.add(blobId);
        }
      }
    }
  }

  const keptIndexChildren = index.children
    .filter((item) => {
      if (item.type === 0x0e) return !isDeletedCellMapping(item);
      if (item.type === 0x0d) {
        const revId = new Cursor(item.bytes).extendedGuid();
        return reachableRevs.has(revId);
      }
      return true;
    })
    .map((item) =>
      item === secMapping
        ? frame(0x0e, join(secMappingPrefix, id(nextSecCell), serial()))
        : item.raw,
    );

  const updatedIndex = record(nextIndex, 1, [
    ...keptIndexChildren,
    frame(0x0d, join(id(newSecRevId), id(newSecRevManifestId), serial())),
  ]);

  const keptPkgChildren: Uint8Array[] = [];
  for (const item of pkg.children) {
    if (item === index) {
      keptPkgChildren.push(updatedIndex);
      continue;
    }
    if (item === secCellEl) {
      keptPkgChildren.push(updatedSecCell);
      continue;
    }
    const c = new Cursor(item.bytes);
    const elId = c.extendedGuid();
    const entry = elementsById.get(elId);
    if (
      !entry ||
      reachableElements.has(elId) ||
      ![3, 4, 5, 10].includes(entry.type)
    ) {
      keptPkgChildren.push(item.raw);
    }
  }
  keptPkgChildren.push(newSecRevManifest, newSecGroup);

  const packageData = frame(pkg.type, pkg.bytes, keptPkgChildren);
  const output = join(
    bytes.subarray(0, 32),
    guidBytes(randomUUID()),
    bytes.subarray(48, 68),
    frame(
      root.type,
      join(id(nextIndex), root.bytes.subarray(rootData.offset)),
      root.children.map((item) => (item === pkg ? packageData : item.raw)),
    ),
    bytes.subarray(68 + root.raw.length),
  );
  requireValid(output.length <= limit);
  return output;
}
