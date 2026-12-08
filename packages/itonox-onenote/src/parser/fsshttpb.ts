import { Cursor, readProperties, requireValid } from "./binary";
import type { NativeObject, Revision, Store } from "./binary";

interface StreamObject {
  raw: Uint8Array;
  type: number;
  bytes: Uint8Array;
  children: StreamObject[];
}

function readStreamObject(cursor: Cursor): StreamObject {
  let count = 0;
  function read(depth: number): StreamObject {
    requireValid(depth < 64 && ++count <= 1_000_000);
    const start = cursor.offset;
    const low = cursor.u16();
    const wide = (low & 3) === 2;
    requireValid(wide || (low & 3) === 0);
    const header = wide ? (low | (cursor.u16() << 16)) >>> 0 : low;
    const type = (header >>> 3) & (wide ? 0x3fff : 0x3f);
    const length = header >>> (wide ? 17 : 9);
    const data = cursor.take(
      wide && length === 0x7fff ? cursor.compact() : length
    );
    const children: StreamObject[] = [];
    if ((header & 4) !== 0) {
      while ((cursor.bytes[cursor.offset]! & 1) === 0)
        children.push(read(depth + 1));
      const first = cursor.u8();
      const end = (first & 3) === 3 ? first | (cursor.u8() << 8) : first;
      requireValid(end >>> 2 === type);
    }
    return {
      type,
      bytes: data,
      children,
      raw: cursor.bytes.subarray(start, cursor.offset),
    };
  }
  return read(0);
}

export function readPackageRoot(bytes: Uint8Array) {
  const cursor = new Cursor(bytes.subarray(68));
  const root = readStreamObject(cursor);
  requireValid(
    root.type === 0x7a &&
      cursor.take(cursor.remaining).every((byte) => byte === 0)
  );
  return root;
}

function child(node: StreamObject, type: number) {
  const matches = node.children.filter((item) => item.type === type);
  requireValid(matches.length === 1);
  return matches[0]!;
}

function serial(cursor: Cursor) {
  const type = cursor.u8();
  if (type !== 0) {
    requireValid(type === 0x80);
    cursor.take(24);
  }
}

function cell(cursor: Cursor): [string, string] {
  return [cursor.extendedGuid(), cursor.extendedGuid()];
}

function alignReferences(ids: number[], refs: string[]) {
  if (ids.length === refs.length) return refs;
  let index = 0;
  const aligned = ids.map((id) => (id ? refs[index++]! : ""));
  requireValid(index === refs.length);
  return aligned;
}

export function readFsshttpb(bytes: Uint8Array): Store {
  return readFsshttpbData(child(readPackageRoot(bytes), 0x15));
}

function dataElements(nodes: StreamObject[]) {
  const elements = new Map<string, { type: number; node: StreamObject }>();
  for (const node of nodes) {
    requireValid(node.type === 1);
    const cursor = new Cursor(node.bytes);
    const id = cursor.extendedGuid();
    serial(cursor);
    const type = cursor.compact();
    requireValid(id && !elements.has(id) && cursor.remaining === 0);
    elements.set(id, { type, node });
  }
  return elements;
}

function readFsshttpbData(data: StreamObject): Store {
  const elements = dataElements(data.children);
  const indexes = [...elements].filter(
    ([, { type }]) => type === 1
  );
  requireValid(indexes.length === 1);
  const mapping = new Map<string, string>();
  const current = new Map<string, Revision>();
  const revisions = new Map<string, Revision>();
  const byElement = new Map<string, Revision>();
  const groupCache = new Map<string, Map<string, NativeObject>>();

  function objects(groupId: string) {
    const cached = groupCache.get(groupId);
    if (cached) return cached;
    const group = elements.get(groupId);
    requireValid(group?.type === 5);
    const declarations = child(group.node, 0x1d).children.filter(
      ({ type }) => type === 0x18 || type === 5
    );
    const data = child(group.node, 0x1e).children.filter(
      ({ type }) => type === 0x16 || type === 0x1c
    );
    requireValid(data.length === declarations.length);
    const result = new Map<string, NativeObject>();
    for (const [index, node] of declarations.entries()) {
      const declaration = new Cursor(node.bytes);
      const id = declaration.extendedGuid();
      const declaredBlob = node.type === 5 ? declaration.extendedGuid() : "";
      const partition = declaration.compact();
      const size = node.type === 0x18 ? declaration.compact() : undefined;
      const content = data[index]!;
      const cursor = new Cursor(content.bytes);
      const refs = cursor.many(cursor.compact(), () => cursor.extendedGuid());
      const cells = cursor.many(cursor.compact(), () => cell(cursor));
      requireValid(
        refs.length === declaration.compact() &&
          cells.length === declaration.compact() &&
          declaration.remaining === 0
      );
      const payload =
        content.type === 0x16 ? cursor.take(cursor.compact()) : undefined;
      const blobId = payload
        ? declaredBlob
        : cursor.extendedGuid() || declaredBlob;
      requireValid(
        cursor.remaining === 0 &&
          (size === undefined || size === (payload?.length ?? 0))
      );
      const object: NativeObject = result.get(id) ?? {
        jcid: 0,
        properties: new Map(),
      };
      if (partition === 4) {
        requireValid(payload?.length === 4);
        object.jcid = new Cursor(payload).u32();
      } else if (partition === 1 && payload) {
        object.encoding = { payload, refs, cells };
        object.properties = readProperties(
          payload,
          ([oids, spaces, contexts]) => {
            const spaceCount =
              spaces.length + contexts.length === cells.length
                ? spaces.length
                : spaces.filter(Boolean).length;
            return [
              alignReferences(oids, refs),
              alignReferences(
                spaces,
                cells.slice(0, spaceCount).map((value) => value[1])
              ),
              alignReferences(
                contexts,
                cells.slice(spaceCount).map((value) => value[0])
              ),
            ];
          }
        );
      } else if (partition === 2 && blobId) {
        const blob = elements.get(blobId);
        if (blob?.type === 10) {
          const blobData = new Cursor(child(blob.node, 2).bytes);
          object.payload = blobData.take(blobData.compact());
          requireValid(blobData.remaining === 0);
        }
      }
      result.set(id, object);
    }
    groupCache.set(groupId, result);
    return result;
  }

  for (const [elementId, { type, node }] of elements) {
    if (type !== 4) continue;
    const record = new Cursor(child(node, 0x1a).bytes);
    const id = record.extendedGuid();
    const dependency = record.extendedGuid();
    requireValid(record.remaining === 0);
    const roots = new Map<number, string>();
    const groups: string[] = [];
    for (const item of node.children) {
      const cursor = new Cursor(item.bytes);
      if (item.type === 0x0a) {
        const role = Number(cursor.extendedGuid().match(/,(\d+)\}$/)?.[1]);
        roots.set(role, cursor.extendedGuid());
      } else if (item.type === 0x19) groups.push(cursor.extendedGuid());
    }
    const revision = {
      dependency,
      roots,
      objects: () => {
        const merged = new Map<string, NativeObject>();
        for (const group of groups) {
          for (const [key, object] of objects(group)) merged.set(key, object);
        }
        return merged;
      },
    };
    requireValid(id && !revisions.has(id));
    revisions.set(id, revision);
    byElement.set(elementId, revision);
  }

  const index = indexes[0]![1].node;
  for (const item of index.children) {
    if (item.type !== 0x0d) continue;
    const cursor = new Cursor(item.bytes);
    const id = cursor.extendedGuid();
    requireValid(!mapping.has(id));
    mapping.set(id, cursor.extendedGuid());
  }
  for (const item of index.children) {
    if (item.type !== 0x0e) continue;
    const cursor = new Cursor(item.bytes);
    const [context, spaceId] = cell(cursor);
    if (context && context !== "{{84defab9-aaa3-4a0d-a3a8-520c77ac7073},1}")
      continue;
    const manifest = elements.get(cursor.extendedGuid());
    // The storage index can include bookkeeping cells without manifests.
    if (manifest?.type !== 3) continue;
    const key = new Cursor(child(manifest.node, 0x0b).bytes).extendedGuid();
    const revision = byElement.get(mapping.get(key) ?? "");
    if (!revision) continue;
    requireValid(spaceId && !current.has(spaceId));
    current.set(spaceId, revision);
  }
  return { current, revisions, files: new Map() };
}
