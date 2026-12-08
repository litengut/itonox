import { Cursor, requireValid } from "../parser/binary";

import { join, u16, u32 } from "./package";

import type { Update } from "./package";

export const children = 0x24001c20;
export const content = 0x24001c1f;
const unicode = 0x1c001c22;

function properties(payload: Uint8Array, key: number) {
  const cursor = new Cursor(payload);
  const flags = cursor.u32();
  const slots = cursor.many(flags & 0xffffff, () => cursor.u32());
  const objectEnd = cursor.offset;
  const usedSlots = new Set(slots);
  if (!(flags & 0x80000000)) {
    const spaces = cursor.u32();
    cursor.many(spaces & 0xffffff, () => usedSlots.add(cursor.u32()));
    if (spaces & 0x40000000) {
      cursor.many(cursor.u32() & 0xffffff, () => usedSlots.add(cursor.u32()));
    }
  }
  const header = cursor.offset;
  let refIndex = 0;
  let field: { start: number; end: number; refIndex: number } | undefined;
  let values = 0,
    count = 0;
  function scan(depth: number) {
    requireValid(depth < 64);
    const ids = cursor.many(cursor.u16(), () => cursor.u32() & 0x7fffffff);
    if (!depth) {
      values = cursor.offset;
      count = ids.length;
    }
    for (const id of ids) {
      const start = cursor.offset;
      const before = refIndex;
      const type = id >>> 26;
      if (type >= 3 && type <= 6) cursor.take(2 ** (type - 3));
      else if (type === 7) cursor.take(cursor.u32());
      else if (type === 8) refIndex++;
      else if (type === 9) refIndex += cursor.u32();
      else if (type === 11 || type === 13) cursor.u32();
      else if (type === 17) scan(depth + 1);
      else if (type === 16) {
        const length = cursor.u32();
        if (length) requireValid(((cursor.u32() >>> 26) & 31) === 17);
        requireValid(length <= cursor.remaining / 2);
        for (let i = 0; i < length; i++) scan(depth + 1);
      } else requireValid([1, 2, 10, 12].includes(type));
      if (!depth && id === key) {
        requireValid(!field);
        field = { start, end: cursor.offset, refIndex: before };
      }
    }
  }
  scan(0);
  requireValid(refIndex === slots.length);
  return {
    flags,
    slots,
    objectEnd,
    usedSlots,
    header,
    values,
    count,
    field,
    end: cursor.offset,
  };
}

export function replaceText(update: Update, text: string): Update {
  const { payload } = update;
  const { field } = properties(payload, unicode);
  requireValid(field);
  const old = Buffer.from(
    payload.subarray(field.start + 4, field.end),
  ).toString("utf16le");
  const suffix = old.length - old.replace(/\0+$/, "").length;
  return {
    ...update,
    payload: join(
      payload.subarray(0, field.start),
      stringData(text + "\0".repeat(suffix)),
      payload.subarray(field.end),
    ),
  };
}

function parseRef(ref: string): { guid: string; n: number } {
  const match = /^\{\{([\da-f-]{36})\},(\d+)\}$/i.exec(ref);
  requireValid(match);
  const n = Number(match[2]);
  requireValid(n >= 0 && n <= 255);
  return { guid: match[1]!.toLowerCase(), n };
}

export function replaceChildren(
  update: Update,
  previous: string[],
  added: string[],
  anchor?: string,
): Update {
  const { payload, refs } = update;
  const layout = properties(payload, children);
  const { field } = layout;
  requireValid(refs.length === layout.slots.length && (!anchor || field));
  const count = field ? new Cursor(payload.subarray(field.start)).u32() : 0;
  const start = field?.refIndex ?? refs.length;
  const childRefs = refs.slice(start, start + count);
  const offset = anchor ? childRefs.indexOf(anchor) + 1 : count;
  requireValid(!anchor || offset > 0);
  requireValid(previous.every((value, i) => childRefs[offset + i] === value));
  const insertion = start + offset;
  const tail = insertion + previous.length;
  let nextGuidIndex =
    [...layout.usedSlots].reduce((max, slot) => Math.max(max, slot >>> 8), 0) +
    1;
  const guidIndices = new Map<string, number>();
  const newRefs = [...refs.slice(0, insertion), ...added, ...refs.slice(tail)];
  const slots = [
    ...layout.slots.slice(0, insertion),
    ...added.map((ref) => {
      const { guid, n } = parseRef(ref);
      let guidIndex = guidIndices.get(guid);
      if (guidIndex === undefined) {
        guidIndex = nextGuidIndex++;
        guidIndices.set(guid, guidIndex);
      }
      requireValid(guidIndex <= 0xffffff);
      return ((guidIndex << 8) | n) >>> 0;
    }),
    ...layout.slots.slice(tail),
  ];
  requireValid(slots.length <= 0xffffff && (field || layout.count < 65535));
  const countBytes = u32(count - previous.length + added.length);
  const body = field
    ? join(
        payload.subarray(layout.header, field.start),
        countBytes,
        payload.subarray(field.end),
      )
    : join(
        u16(layout.count + 1),
        payload.subarray(layout.header + 2, layout.values),
        u32(children),
        payload.subarray(layout.values, layout.end),
        countBytes,
        payload.subarray(layout.end),
      );
  return {
    ...update,
    refs: newRefs,
    payload: join(
      u32((layout.flags & 0xff000000) | slots.length),
      ...slots.map(u32),
      payload.subarray(layout.objectEnd, layout.header),
      body,
    ),
  };
}

export function newObject(
  id: string,
  jcid: number,
  ref: string | string[] | null,
  fields: [number, Uint8Array][],
): Update {
  const refs = Array.isArray(ref) ? ref : ref ? [ref] : [];
  const guidIndices = new Map<string, number>();
  const slots = refs.map((item) => {
    const { guid, n } = parseRef(item);
    let guidIndex = guidIndices.get(guid);
    if (guidIndex === undefined) {
      guidIndex = guidIndices.size;
      guidIndices.set(guid, guidIndex);
    }
    return ((guidIndex << 8) | n) >>> 0;
  });
  return {
    id,
    jcid,
    refs,
    cells: [],
    payload: join(
      u32(0x80000000 | refs.length),
      ...slots.map(u32),
      u16(fields.length),
      ...fields.map(([key]) => u32(key)),
      ...fields.map(([, value]) => value),
    ),
  };
}

export const binaryData = (value: Uint8Array) => join(u32(value.length), value);
export const stringData = (value: string) =>
  binaryData(Buffer.from(value, "utf16le"));
export const cStringData = (value: string) => stringData(value + "\0");
