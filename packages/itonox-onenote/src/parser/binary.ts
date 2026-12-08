export function requireValid(condition: unknown): asserts condition {
  if (!condition)
    throw new Error("OneNote section is invalid, truncated, or unsupported.");
}

export class Cursor {
  offset = 0;
  private view: DataView;

  constructor(readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get remaining() {
    return this.bytes.length - this.offset;
  }

  take(length: number) {
    requireValid(
      Number.isSafeInteger(length) && length >= 0 && length <= this.remaining
    );
    const start = this.offset;
    this.offset += length;
    return this.bytes.subarray(start, this.offset);
  }

  u8() {
    return this.take(1)[0]!;
  }
  u16() {
    this.take(2);
    return this.view.getUint16(this.offset - 2, true);
  }
  u32() {
    this.take(4);
    return this.view.getUint32(this.offset - 4, true);
  }
  u64() {
    this.take(8);
    const number = Number(this.view.getBigUint64(this.offset - 8, true));
    requireValid(Number.isSafeInteger(number));
    return number;
  }

  many<T>(count: number, read: () => T) {
    requireValid(count <= 1_000_000 && count <= this.remaining);
    return Array.from({ length: count }, read);
  }

  guid() {
    const bytes = this.take(16);
    const hex = (indices: number[]) =>
      indices
        .map((index) => bytes[index]!.toString(16).padStart(2, "0"))
        .join("");
    return [
      hex([3, 2, 1, 0]),
      hex([5, 4]),
      hex([7, 6]),
      hex([8, 9]),
      hex([10, 11, 12, 13, 14, 15]),
    ].join("-");
  }

  extendedGuid() {
    const first = this.u8();
    if (first === 0) return "";
    let value: number;
    if ((first & 7) === 4) value = first >> 3;
    else if ((first & 63) === 32) value = (first | (this.u8() << 8)) >> 6;
    else if ((first & 127) === 64) value = (first | (this.u16() << 8)) >> 7;
    else {
      requireValid(first === 128);
      value = this.u32();
    }
    return nativeId(this.guid(), value);
  }

  compact() {
    const first = this.u8();
    if (first === 0) return 0;
    if (first === 128) return this.u64();
    let length = 1;
    while ((first & (1 << (length - 1))) === 0) length++;
    let raw = first;
    for (let index = 1; index < length; index++)
      raw += this.u8() * 256 ** index;
    const value = Math.floor(raw / 2 ** length);
    requireValid(Number.isSafeInteger(value));
    return value;
  }
}

export function nativeId(guid: string, value: number) {
  return `{{${guid}},${value}}`;
}

export type Properties = Map<number, Uint8Array | string[] | boolean>;
export interface NativeObject {
  jcid: number;
  encoding?: { payload: Uint8Array; refs: string[]; cells: [string, string][] };
  properties: Properties;
  payload?: Uint8Array;
}
export interface Revision {
  dependency: string;
  roots: Map<number, string>;
  objects: () => Map<string, NativeObject>;
  spaceId?: string;
}
export interface Store {
  current: Map<string, Revision>;
  revisions: Map<string, Revision>;
  files: Map<string, Uint8Array>;
}

export function readProperties(
  bytes: Uint8Array,
  resolve: (streams: [number[], number[], number[]]) => string[][]
): Properties {
  const cursor = new Cursor(bytes);
  const stream = () => {
    const flags = cursor.u32();
    requireValid((flags & 0x3f000000) === 0);
    return { flags, ids: cursor.many(flags & 0xffffff, () => cursor.u32()) };
  };
  const objects = stream();
  const spaces = (objects.flags & 0x80000000) === 0 ? stream() : undefined;
  const contexts =
    spaces && (spaces.flags & 0x40000000) !== 0 ? stream() : undefined;
  const refs = resolve([objects.ids, spaces?.ids ?? [], contexts?.ids ?? []]);
  const offsets = [0, 0, 0];

  function propertySet(depth: number): Properties {
    requireValid(depth < 64);
    const ids = cursor.many(cursor.u16(), () => cursor.u32());
    const properties: Properties = new Map();
    for (const raw of ids) {
      const id = raw & 0x7fffffff;
      const type = id >>> 26;
      if (type === 1) continue;
      if (type === 2) properties.set(id, raw !== id);
      else if (type >= 3 && type <= 6)
        properties.set(id, cursor.take(2 ** (type - 3)));
      else if (type === 7) properties.set(id, cursor.take(cursor.u32()));
      else if (type >= 8 && type <= 13) {
        const streamIndex = (type - 8) >> 1;
        const count = type % 2 ? cursor.u32() : 1;
        const start = offsets[streamIndex]!;
        const references = refs[streamIndex]!;
        requireValid(count <= references.length - start);
        properties.set(id, references.slice(start, start + count));
        offsets[streamIndex] = start + count;
      } else if (type === 16 || type === 17) {
        const count = type === 16 ? cursor.u32() : 1;
        if (type === 16 && count)
          requireValid(((cursor.u32() >>> 26) & 31) === 17);
        requireValid(count <= cursor.remaining / 2);
        for (let index = 0; index < count; index++) propertySet(depth + 1);
        // Keep presence for editability checks such as inline math.
        if (count) properties.set(id, true);
      } else requireValid(false);
    }
    return properties;
  }

  return propertySet(0);
}
