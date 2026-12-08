import { Cursor, nativeId, readProperties, requireValid } from "./binary";
import type { NativeObject, Revision, Store } from "./binary";

interface Chunk {
  offset: number;
  length: number;
}
const FILE_REFERENCE = 0x1c00343e;
const NULL_GUID = "00000000-0000-0000-0000-000000000000";

// The transaction log uses standard reflected CRC-32 across committed entries.
function crc32(bytes: Uint8Array, previous: number) {
  let state = ~previous;
  for (const byte of bytes) {
    state ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      state = (state >>> 1) ^ (state & 1 ? 0xedb88320 : 0);
    }
  }
  return ~state >>> 0;
}

function fixedId(cursor: Cursor) {
  const guid = cursor.guid();
  const value = cursor.u32();
  return guid === NULL_GUID && !value ? "" : nativeId(guid, value);
}

function chunkRef(cursor: Cursor, offsetFormat = 0, lengthFormat = 0): Chunk {
  const offsetBytes = [8, 4, 2, 4][offsetFormat]!;
  const lengthBytes = [4, 8, 1, 2][lengthFormat]!;
  const offsetData = cursor.take(offsetBytes);
  const lengthData = new Cursor(cursor.take(lengthBytes));
  const length =
    lengthBytes === 8
      ? lengthData.u64()
      : lengthBytes === 4
      ? lengthData.u32()
      : lengthBytes === 2
      ? lengthData.u16()
      : lengthData.u8();
  if (!length && offsetData.every((byte) => byte === 255))
    return { offset: 0, length: 0 };
  const number = new Cursor(offsetData);
  const offset =
    offsetBytes === 8
      ? number.u64()
      : offsetBytes === 4
      ? number.u32()
      : number.u16();
  return {
    offset: offset * (offsetFormat >= 2 ? 8 : 1),
    length: length * (lengthFormat >= 2 ? 8 : 1),
  };
}

export function readRevisionStore(bytes: Uint8Array): Store {
  requireValid(bytes.length >= 1024);
  const header = new Cursor(bytes);
  header.take(96);
  const transactionCount = header.u32();
  header.take(60);
  const log = chunkRef(header);
  const root = chunkRef(header);
  header.take(12);
  const fileLength = header.u64();
  requireValid(
    fileLength >= 1024 && fileLength <= bytes.length && transactionCount > 0
  );
  function at(chunk: Chunk) {
    requireValid(
      chunk.offset >= 1024 &&
        chunk.length > 0 &&
        chunk.offset <= fileLength - chunk.length
    );
    return new Cursor(
      bytes.subarray(chunk.offset, chunk.offset + chunk.length)
    );
  }

  const committed = new Map<number, number>();
  const logFragments = new Set<number>();
  let transactions = 0;
  let checksum = 0;
  let next = log;
  while (transactions < transactionCount) {
    requireValid(!logFragments.has(next.offset) && next.length >= 20);
    logFragments.add(next.offset);
    const fragment = at(next);
    const entries = fragment.take(Math.floor((next.length - 12) / 8) * 8);
    const cursor = new Cursor(entries);
    while (cursor.remaining && transactions < transactionCount) {
      const id = cursor.u32();
      const value = cursor.u32();
      if (id === 1) {
        requireValid(value === checksum);
        transactions++;
      } else {
        requireValid(
          id >= 16 && value > (committed.get(id) ?? -1) && value <= 1_000_000
        );
        committed.set(id, value);
      }
      checksum = crc32(
        entries.subarray(cursor.offset - 8, cursor.offset),
        checksum
      );
    }
    next = chunkRef(fragment);
  }

  const current = new Map<string, Revision>();
  const revisions = new Map<string, Revision>();
  const files = new Map<string, Uint8Array>();
  const jcids = new Map<string, number>();
  const visited = new Set<number>();
  let nodeCount = 0;

  function readList(first: Chunk, inherited?: Revision, depth = 0) {
    requireValid(depth < 64);
    if (visited.has(first.offset)) return;
    let fragment = first;
    let sequence = 0;
    let listId: number | undefined;
    let remaining = 0;
    let revision = inherited;
    let spaceId = revision?.spaceId;
    let objects = revision?.objects();
    const globalIds = new Map<number, string>();
    const compactId = (id: number) => {
      const guid = globalIds.get(id >>> 8);
      requireValid(guid);
      return guid === NULL_GUID && (id & 255) === 0
        ? ""
        : nativeId(guid, id & 255);
    };

    do {
      requireValid(!visited.has(fragment.offset) && fragment.length >= 36);
      visited.add(fragment.offset);
      const cursor = at(fragment);
      requireValid(cursor.u32() === 0xf5f7f4c4 && cursor.u32() === 0xa4567ab1);
      const id = cursor.u32();
      requireValid(cursor.u32() === sequence++);
      if (listId === undefined) {
        listId = id;
        remaining = committed.get(id) ?? 0;
        requireValid(remaining > 0);
      } else requireValid(id === listId);
      const nodes = new Cursor(cursor.take(cursor.remaining - 20));
      const following = chunkRef(cursor);
      requireValid(cursor.u32() === 0x8233ba4b && cursor.u32() === 0x8bc215c3);

      while (remaining && nodes.remaining >= 4) {
        const flags = nodes.u32();
        const kind = flags & 0x3ff;
        if (!kind || kind === 0xff) break;
        requireValid(flags >>> 31 && ++nodeCount <= 1_000_000);
        const body = new Cursor(nodes.take(((flags >>> 10) & 0x1fff) - 4));
        remaining--;
        const base = (flags >>> 27) & 15;
        requireValid(base <= 2);
        const reference = base
          ? chunkRef(body, (flags >>> 23) & 3, (flags >>> 25) & 3)
          : undefined;
        switch (kind) {
          case 0x14:
            spaceId = fixedId(body);
            break;
          case 0x1b:
          case 0x1e:
          case 0x1f: {
            const id = fixedId(body);
            const dependency = fixedId(body);
            if (kind === 0x1b) body.take(8);
            const role = body.u32();
            const encrypted = body.u16() !== 0;
            const context = kind === 0x1f ? fixedId(body) : "";
            const record = new Map<string, NativeObject>();
            revision = {
              dependency,
              roots: new Map(),
              spaceId,
              objects: () => {
                requireValid(!encrypted);
                return record;
              },
            };
            objects = record;
            requireValid(id && spaceId && !revisions.has(id));
            revisions.set(id, revision);
            if (role === 1 && !context) current.set(spaceId, revision);
            break;
          }
          case 0x5c:
          case 0x5d: {
            const target = revisions.get(fixedId(body));
            const role = body.u32();
            const context = kind === 0x5d ? fixedId(body) : "";
            requireValid(target && spaceId && target.spaceId === spaceId);
            if (role === 1 && !context) current.set(spaceId, target);
            break;
          }
          case 0x21:
          case 0x22:
            globalIds.clear();
            break;
          case 0x24: {
            const index = body.u32();
            requireValid(index < 0xffffff && !globalIds.has(index));
            globalIds.set(index, body.guid());
            break;
          }
          case 0x59:
          case 0x5a: {
            requireValid(revision);
            const id = kind === 0x59 ? compactId(body.u32()) : fixedId(body);
            revision.roots.set(body.u32(), id);
            break;
          }
          case 0x2d:
          case 0x2e:
          case 0x41:
          case 0x42:
          case 0xa4:
          case 0xa5:
          case 0xc4:
          case 0xc5: {
            requireValid(reference && objects);
            const id = compactId(body.u32());
            const jcid =
              kind === 0x41 || kind === 0x42
                ? jcids.get(id) ?? 0
                : kind === 0x2d || kind === 0x2e
                ? 0x20001
                : body.u32();
            const properties =
              jcid & 0x20000
                ? readProperties(at(reference).bytes, (streams) =>
                    streams.map((ids) => ids.map(compactId))
                  )
                : new Map();
            objects.set(id, { jcid, properties });
            jcids.set(id, jcid);
            break;
          }
          case 0x72:
          case 0x73: {
            requireValid(objects);
            const id = compactId(body.u32());
            const jcid = body.u32();
            body.take(kind === 0x72 ? 1 : 4);
            const name = body.take(body.u32() * 2);
            objects.set(id, {
              jcid,
              properties: new Map([[FILE_REFERENCE, name]]),
            });
            jcids.set(id, jcid);
            break;
          }
          case 0x94: {
            requireValid(reference && reference.length >= 52);
            const key = body.guid();
            const file = at(reference);
            requireValid(
              file.guid() === "bde316e7-2665-4511-a4c4-8d4d0b7a9eac"
            );
            const size = file.u64();
            file.take(12);
            requireValid(size <= file.remaining - 16);
            const payload = file.take(size);
            file.take(file.remaining - 16);
            requireValid(
              file.guid() === "71fba722-0f79-4a0b-bb13-899256426b24"
            );
            files.set(key, payload);
            break;
          }
        }
        if (base === 2 && reference)
          readList(reference, kind === 0xb0 ? revision : undefined, depth + 1);
      }
      fragment = following;
    } while (remaining);
  }

  readList(root);
  return { current, revisions, files };
}
