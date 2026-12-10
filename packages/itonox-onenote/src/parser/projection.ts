import { Cursor, requireValid } from "./binary";
import type { NativeObject, Revision, Store } from "./binary";
import type {
  OneNoteInk,
  OneNoteInkStroke,
  OneNotePlacement,
  OneNoteVisual,
  PageSnapshot,
  SectionSnapshot,
} from "./index";
import {
  renderAttachment,
  renderInk,
  renderTable,
  renderText,
  translate,
} from "./visual";
import type { AttachmentPlacement, Fragment, TextRun } from "./visual";

const CONTENT = 0x24001c1f;
const CHILDREN = 0x24001c20;
const CHILD_SPACES = 0x2c001d63;
const RICH_TEXT = 0x6000e;
const OUTLINE = 0x6000c;
const OUTLINE_GROUP = 0x60019;
const OUTLINE_ELEMENT = 0x6000d;
const EMBEDDED_FILE = 0x60035;
const IMAGE = 0x60011;
const TABLE = 0x60022;
const INK = 0x60014;
const INK_DATA = 0x20003415;
const INK_STROKES = 0x24003416;
const INK_PATH = 0x1c00340b;
const INK_STROKE_PROPERTIES = 0x20003409;
const INK_DIMENSIONS = 0x1c00340a;
const INK_HEIGHT = 0x1400340c;
const INK_WIDTH = 0x1400340d;
const INK_COLOR = 0x1400340f;
const INK_PEN_TIP = 0x0c003412;
const INK_TRANSPARENCY = 0x0c003414;
const INK_SCALING_X = 0x14001c46;
const INK_SCALING_Y = 0x14001c47;
const INK_X = "598a6a8f-52c0-4ba0-93af-af357411a561";
const INK_Y = "b53f9f75-04e0-4498-a7ee-c30dbb5a9011";
/** Ink coordinates and pen sizes are stored in HIMETRIC (0.01 mm). */
const HIMETRIC_PER_PX = 2540 / 96;
const utf16 = new TextDecoder("utf-16le", { ignoreBOM: true });

function data(object: NativeObject | undefined, id: number) {
  const value = object?.properties.get(id);
  return value instanceof Uint8Array
    ? value
    : ArrayBuffer.isView(value)
      ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
      : undefined;
}

function refs(object: NativeObject | undefined, id: number): string[] {
  const value = object?.properties.get(id);
  return Array.isArray(value) ? value.filter(Boolean) : [];
}

function string(object: NativeObject | undefined, id: number) {
  const bytes = data(object, id);
  return bytes?.length
    ? utf16.decode(bytes.subarray(0, bytes.length & ~1)).replace(/\0+$/, "")
    : undefined;
}

function float(object: NativeObject | undefined, id: number) {
  const bytes = data(object, id);
  if (!bytes || bytes.length !== 4) return undefined;
  const value = new DataView(bytes.buffer, bytes.byteOffset, 4).getFloat32(
    0,
    true
  );
  return Number.isFinite(value) ? value : undefined;
}

function dimension(object: NativeObject | undefined, id: number) {
  const value = float(object, id);
  return value === undefined ? undefined : value * 48;
}

/** Decode a length-prefixed list of signed, 7-bit variable-length integers. */
function multiByteSigned(bytes: Uint8Array) {
  const cursor = new Cursor(bytes);
  const uint = () => {
    let value = 0;
    for (let shift = 0; ; shift += 7) {
      requireValid(shift <= 49);
      const byte = cursor.u8();
      value += (byte & 0x7f) * 2 ** shift;
      if (!(byte & 0x80)) return value;
    }
  };
  return cursor.many(Math.floor(uint() / 2), () => {
    const value = uint();
    const magnitude = Math.floor(value / 2);
    return value % 2 ? -magnitude : magnitude;
  });
}

interface Element {
  id: string;
  type: "outline" | "text" | "pdf" | "image" | "ink" | "other";
  children: Element[];
  position: OneNotePlacement;
  text?: string;
  runs?: TextRun[];
  styled?: boolean;
  textBlock?: string;
  markdown?: string;
  marker?: string;
  level?: number;
  heading?: number;
  titleField?: "date" | "time";
  listed?: boolean;
  link?: string;
  visual?: (width: number) => Fragment;
  textIds?: string[];
  bitmap?: { mimeType: string; dataURL: string };
  /** Itonox drawing key from the image's `itonox:<key>` source path. */
  itonoxKey?: string;
  fragment?: Fragment;
  warning?: string;
  fontSize?: number;
  editable?: boolean;
  fileName?: string;
  payload?: Uint8Array;
  ink?: OneNoteInkStroke[];
}

function color(bytes: Uint8Array | undefined) {
  if (bytes?.length !== 4 || bytes[3] === 255) return undefined;
  return (
    "#" +
    Array.from(bytes.subarray(0, 3), (byte) =>
      byte.toString(16).padStart(2, "0")
    ).join("")
  );
}

function base64(bytes: Uint8Array) {
  const chunks: string[] = [];
  // A multiple of three keeps padding at the end of the final chunk.
  const chunkSize = 24 * 1024;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))));
  }
  return chunks.join("");
}

function bitmap(payload: Uint8Array | undefined) {
  if (!payload || payload.length > 50 * 1024 * 1024) return;
  const header = String.fromCharCode(...payload.subarray(0, 12));
  const mimeType = header.startsWith("\x89PNG\r\n\x1a\n")
    ? "image/png"
    : header.startsWith("\xff\xd8\xff")
    ? "image/jpeg"
    : /^GIF8[79]a/.test(header)
    ? "image/gif"
    : /^RIFF....WEBP/s.test(header)
    ? "image/webp"
    : header.startsWith("BM")
    ? "image/bmp"
    : undefined;
  if (mimeType) return { mimeType, dataURL: `data:${mimeType};base64,${base64(payload)}` };
}

function unavailable(label: string, width: number, height?: number): Fragment {
  const size = Math.max(28, height ?? 0);
  const w = Math.max(40, Number.isFinite(width) ? width : 240);
  const text = renderText([{ text: label, size: 12 }], w - 12);
  return {
    width: w,
    height: Math.max(size, text.height + 12),
    markup:
      `<rect x="0.5" y="0.5" width="${w - 1}" height="${
        Math.max(size, text.height + 12) - 1
      }" fill="#f3f4f6" stroke="#999999" />` + translate(text.markup, 6, 6),
  };
}

function fragmentFor(element: Element, width: number) {
  if (element.visual) return element.visual(width);
  if (element.ink) return renderInk(element.ink);
  if (element.type === "text") return renderText(element.runs!, width);
  if (element.bitmap) {
    const w = Math.min(width, element.position.width ?? 240);
    const h =
      ((element.position.height ?? 120) * w) / (element.position.width ?? 240);
    return {
      width: w,
      height: h,
      markup: `<image width="${w}" height="${h}" href="${element.bitmap.dataURL}"/>`,
    };
  }
}

function renderCell(elements: Element[], width: number): Fragment {
  let height = 0;
  let markup = "";
  const attachments: AttachmentPlacement[] = [];
  for (const element of descendants(elements)) {
    const fragment =
      fragmentFor(element, width) ??
      (element.fileName ? unavailable(element.fileName, width) : undefined);
    if (!fragment) continue;
    if (element.fileName && element.payload) {
      // The icon will be a separate linked element on top of the table.
      attachments.push({
        id: element.id,
        x: 0,
        y: height,
        width: fragment.width,
        height: fragment.height,
      });
    } else {
      markup += translate(fragment.markup, 0, height);
    }
    for (const attachment of fragment.attachments ?? []) {
      attachments.push({ ...attachment, y: attachment.y + height });
    }
    height += fragment.height;
  }
  return { width, height, markup, attachments };
}

function paragraphHeight(text: string, fontSize: number, width?: number) {
  const columns = Math.max(1, (width ?? Infinity) / (fontSize * 0.52));
  let lines = 0;
  for (const line of text.split("\n")) {
    lines++;
    let column = 0;
    let lastBreak = -1;
    for (const glyph of line) {
      if (column >= columns) {
        lines++;
        column = lastBreak >= 0 ? column - lastBreak - 1 : 0;
        lastBreak = -1;
      }
      if (/\s/u.test(glyph)) lastBreak = column;
      column++;
    }
  }
  return lines * fontSize * 1.25;
}

function offset(parent: number | undefined, local: number | undefined) {
  return parent === undefined && local === undefined
    ? undefined
    : (parent ?? 0) + (local ?? 0);
}

function layout(elements: Element[], parent: OneNotePlacement) {
  let bottom = 0;
  for (const element of elements) {
    const own = element.position;
    const y = own.y ?? bottom;
    const position: OneNotePlacement = {
      x: offset(parent.x, own.x),
      y: offset(
        parent.y,
        own.y !== undefined || parent.y !== undefined ? y : undefined
      ),
      width: (own.width ?? 0) > 0 ? own.width : parent.width,
      height: (own.height ?? 0) > 0 ? own.height : undefined,
    };
    element.position = position;
    if (element.visual || element.styled) {
      element.fragment = fragmentFor(element, position.width ?? 480);
    }
    const height =
      element.fragment?.height ??
      position.height ??
      (element.type === "text"
        ? paragraphHeight(element.text!, element.fontSize!, position.width)
        : 0);
    // An outline's height covers its contents. Its children start at its origin.
    const childOffset = element.type === "outline" ? 0 : height;
    const childY =
      position.y === undefined ? undefined : position.y + childOffset;
    const childrenHeight = layout(element.children, { ...position, y: childY });
    bottom = Math.max(
      bottom,
      y + Math.max(height, childOffset + childrenHeight)
    );
  }
  return bottom;
}

function* descendants(elements: Element[]): Generator<Element> {
  for (const element of elements) {
    yield element;
    yield* descendants(element.children);
  }
}

function materialize(revision: Revision, store: Store) {
  const seen = new Set<Revision>();
  const layers: {
    roots: Map<number, string>;
    objects: Map<string, NativeObject>;
  }[] = [];
  let current = revision;
  for (;;) {
    requireValid(
      !seen.has(current) &&
        (!current.spaceId || current.spaceId === revision.spaceId)
    );
    seen.add(current);
    layers.push({ roots: current.roots, objects: current.objects() });
    if (!current.dependency) break;
    const base = store.revisions.get(current.dependency);
    requireValid(base);
    current = base;
  }
  function object(id: string) {
    for (const layer of layers) {
      const match = layer.objects.get(id);
      if (match) return match;
    }
  }
  return {
    object,
    root(role: number) {
      for (const layer of layers) {
        const id = layer.roots.get(role);
        if (id) return object(id);
      }
    },
  };
}

export function projectSection(
  format: SectionSnapshot["format"],
  store: Store,
  imported: ReadonlySet<string>,
) {
  const snapshot: SectionSnapshot = { format, pages: [] };
  const payloads = new Map<string, Map<string, Uint8Array>>();
  const positions = new Map<string, number>();
  let skipped = 0;
  let section: ReturnType<typeof materialize> | undefined;
  // Root roles and page-series references define presentation order.
  for (const revision of store.current.values()) {
    const space = materialize(revision, store);
    if (space.root(1)?.jcid !== 0x60007) continue;
    requireValid(!section);
    section = space;
  }
  requireValid(section);
  for (const seriesId of refs(section.root(1), CHILDREN)) {
    const series = section.object(seriesId);
    if (series?.jcid !== 0x60008) continue;
    for (const id of refs(series, CHILD_SPACES)) {
      const revision = store.current.get(id);
      if (!revision) continue;
      const result = projectPage(id, materialize(revision, store), store, imported.has(id));
      if (!result) continue;
      requireIdentity(!positions.has(id));
      positions.set(id, positions.size);
      if ("skipped" in result) {
        skipped++;
        continue;
      }
      snapshot.pages.push(result.page);
      payloads.set(id, result.payloads);
    }
  }
  return { snapshot, payloads, positions, skipped };
}

function requireIdentity(condition: unknown): asserts condition {
  if (!condition)
    throw new Error(
      "OneNote section has a missing or ambiguous native identity."
    );
}

function projectPage(
  id: string,
  space: ReturnType<typeof materialize>,
  store: Store,
  skip: boolean,
) {
  const manifest = space.root(1);
  if (manifest?.jcid !== 0x60037) return;
  const pageNode = refs(manifest, CONTENT)
    .map(space.object)
    .find((item) => item?.jcid === 0x6000b);
  const metadata = space.root(2);
  if (
    !pageNode ||
    metadata?.jcid === 0x20038 ||
    metadata?.properties.get(0x08001d7c) === true ||
    data(metadata, 0x1c001de9)
  )
    return;
  if (skip) return { skipped: true };
  const readOnly = pageNode.properties.get(0x08001cde) === true;
  const level = data(metadata, 0x14001dff);
  const managementGuid = data(metadata, 0x1c001c30);
  const creation = data(metadata, 0x18001c65);
  const createdTicks =
    creation?.length === 8
      ? new DataView(creation.buffer, creation.byteOffset, 8).getBigUint64(
          0,
          true
        )
      : 0n;
  const modified = data(pageNode, 0x14001d7a);
  const modifiedSeconds =
    modified?.length === 4 ? new Cursor(modified).u32() : 0;
  const page: PageSnapshot = {
    id,
    title: string(metadata, 0x1c001cf3) ?? string(pageNode, 0x1c001d3c) ?? "",
    level: Math.max(1, level ? new Cursor(level).u32() - 1 : 0),
    ...(createdTicks > 0n
      ? {
          createdAt: new Date(
            Number(createdTicks / 10000n - 11644473600000n)
          ).toISOString(),
        }
      : {}),
    ...(modifiedSeconds
      ? {
          modifiedAt: new Date(
            Date.UTC(1980, 0, 1) + modifiedSeconds * 1000
          ).toISOString(),
        }
      : {}),
    ...(readOnly ? { readOnly } : {}),
    ...(managementGuid?.length === 16
      ? { linkId: new Cursor(managementGuid).guid() }
      : {}),
    objects: [],
    pdfAttachments: [],
  };
  const path = new Set<string>();
  let elementCount = 0;
  let listCounters = new Map<string, number>();
  const attachmentInfo: NonNullable<PageSnapshot["attachments"]> = [];
  const attachmentPayloads = new Map<string, Uint8Array>();

  function listMarker(object: NativeObject, level: number) {
    const list = space.object(refs(object, 0x24001c26)[0] ?? "");
    if (!list) return;
    const bytes = data(list, 0x1c001c1a);
    if (!bytes || bytes.length < 2) return "•";
    const count = new Cursor(bytes).u16();
    const format = utf16.decode(bytes.subarray(2, 2 + count * 2));
    if (!format.includes("\ufffd")) {
      const glyph = format.trim();
      // Symbol and Wingdings bullets can use private-use character codes.
      return (
        (
          { "\uf0b7": "•", "\uf0a7": "▪", "\uf06f": "○" } as Record<
            string,
            string
          >
        )[glyph] ?? (!glyph || /[\uE000-\uF8FF]/u.test(glyph) ? "•" : glyph)
      );
    }
    const key = JSON.stringify([level, format]);
    const restart = data(list, 0x14001cb7);
    const number =
      restart?.length === 4
        ? new Cursor(restart).u32()
        : (listCounters.get(key) ?? 0) + 1;
    listCounters.set(key, number);
    return format.replace(/\ufffd[\s\S]/u, () => String(number)).trim();
  }
  function filePayload(file: NativeObject | undefined) {
    const fileId = string(file, 0x1c00343e)?.match(
      /[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}/i
    )?.[0];
    return (
      file?.payload ??
      (fileId ? store.files.get(fileId.toLowerCase()) : undefined)
    );
  }

  function inkStroke(id: string, scaleX: number, scaleY: number) {
    const stroke = space.object(id);
    const properties = space.object(refs(stroke, INK_STROKE_PROPERTIES)[0] ?? "");
    const path = data(stroke, INK_PATH);
    if (!path || !properties) return;
    const dimensions = data(properties, INK_DIMENSIONS) ?? new Uint8Array();
    const ids: string[] = [];
    for (let offset = 0; offset + 32 <= dimensions.length; offset += 32) {
      ids.push(new Cursor(dimensions.subarray(offset, offset + 16)).guid());
    }
    const values = multiByteSigned(path);
    const count = ids.length ? Math.floor(values.length / ids.length) : 0;
    const xIndex = ids.indexOf(INK_X);
    const yIndex = ids.indexOf(INK_Y);
    if (!count || xIndex < 0 || yIndex < 0) return;
    // The first sample is absolute. Each following sample is a delta.
    const points: [number, number][] = [];
    let x = 0;
    let y = 0;
    for (let index = 0; index < count; index++) {
      x += values[xIndex * count + index]!;
      y += values[yIndex * count + index]!;
      points.push([(x * scaleX) / HIMETRIC_PER_PX, (y * scaleY) / HIMETRIC_PER_PX]);
    }
    const size = float(properties, INK_HEIGHT) ?? float(properties, INK_WIDTH);
    const rgb = data(properties, INK_COLOR);
    const transparency = data(properties, INK_TRANSPARENCY)?.[0] ?? 0;
    const result: OneNoteInkStroke = {
      points,
      width: Math.max(0.25, (size && size > 0 ? size : 53) / HIMETRIC_PER_PX),
      color:
        rgb?.length === 4
          ? "#" +
            Array.from(rgb.subarray(0, 3), (byte) =>
              byte.toString(16).padStart(2, "0")
            ).join("")
          : "#000000",
      opacity: (255 - transparency) / 255,
    };
    if ((data(properties, INK_PEN_TIP)?.[0] ?? 0) !== 0) result.highlighter = true;
    return result;
  }

  /** Strokes in page pixels, relative to the container's own origin. */
  function inkStrokes(container: NativeObject, depth = 0): OneNoteInkStroke[] {
    requireValid(depth <= 16);
    const inkData = space.object(refs(container, INK_DATA)[0] ?? "");
    if (!inkData) {
      // An ink group nests containers, each offset from the group.
      return refs(container, CONTENT).flatMap((id) => {
        const child = space.object(id);
        if (child?.jcid !== INK) return [];
        const dx = dimension(child, 0x14001c14) ?? 0;
        const dy = dimension(child, 0x14001c15) ?? 0;
        return inkStrokes(child, depth + 1).map((stroke) => ({
          ...stroke,
          points: stroke.points.map(
            ([x, y]) => [x + dx, y + dy] as [number, number]
          ),
        }));
      });
    }
    const scaleX = float(container, INK_SCALING_X) ?? 1;
    const scaleY = float(container, INK_SCALING_Y) ?? 1;
    return refs(inkData, INK_STROKES)
      .map((id) => inkStroke(id, scaleX, scaleY))
      .filter((stroke) => stroke !== undefined);
  }

  function build(id: string, level: number): Element | undefined {
    const object = space.object(id);
    if (!object) return;
    requireValid(
      path.size < 64 && !path.has(id) && ++elementCount <= 1_000_000
    );
    path.add(id);
    try {
      const position = {
        x: dimension(object, 0x14001c14),
        y: dimension(object, 0x14001c15),
        width: dimension(object, 0x14001c1b),
        height: dimension(object, 0x14001c1c),
      };
      const result: Element = { id, type: "other", children: [], position };
      const placeholder = (): Element => {
        const label =
          object.jcid === INK
            ? "OneNote ink could not be read"
            : `OneNote object 0x${object.jcid.toString(16)} preview unavailable`;
        return {
          ...result,
          warning: label,
          visual: (width) =>
            unavailable(
              label,
              Math.min(position.width ?? width, 420),
              position.height
            ),
        };
      };
      switch (object.jcid) {
        case OUTLINE: {
          const previous = listCounters;
          listCounters = new Map();
          const items = children(object);
          listCounters = previous;
          return { ...result, type: "outline", children: items };
        }
        case OUTLINE_GROUP:
          return { ...result, type: "outline", children: children(object) };
        case OUTLINE_ELEMENT: {
          const marker = listMarker(object, level);
          if (marker && level && position.x === undefined) position.x = 18;
          let primary: Element | undefined;
          for (const childId of refs(object, CONTENT)) {
            primary = build(childId, level);
            if (primary) break;
          }
          const nested = children(object, CHILDREN, level + 1);
          if (!primary) return { ...result, children: nested };
          if (primary.type === "text") {
            primary.level = level;
            if (marker) {
              primary.listed = true;
              const prefix = marker + "  ";
              primary.text = prefix + primary.text!;
              primary.runs!.unshift({ text: prefix, size: primary.fontSize! });
              primary.editable = false;
              primary.marker = marker;
            }
            return { ...primary, id, position, children: nested };
          }
          return { ...result, type: "outline", children: [primary, ...nested] };
        }
        case RICH_TEXT: {
          const ascii = data(object, 0x1c003498);
          const text =
            string(object, 0x1c001c22) ??
            (ascii
              ? Array.from(ascii, (byte) => String.fromCharCode(byte))
                  .join("")
                  .replace(/\0+$/, "")
              : "");
          const styles = object.properties.get(0x24001e13);
          const styleIds = Array.isArray(styles) ? styles : [];
          const style = space.object(styleIds[0] ?? "");
          const normalizeBreaks = (value: string) =>
            value.replace(/\r\n?|[\u000b\u2028\u2029]/g, "\n");
          function textRun(
            text: string,
            formatting: NativeObject | undefined
          ): TextRun {
            const points = data(formatting, 0x10001c0b);
            return {
              text: normalizeBreaks(text),
              size:
                (((points ? new Cursor(points).u16() / 2 : 0) || 11) * 96) / 72,
              bold: formatting?.properties.get(0x08001c04) === true,
              italic: formatting?.properties.get(0x08001c05) === true,
              color: color(data(formatting, 0x14001c0c)),
              decoration: [
                formatting?.properties.get(0x08001c06) === true
                  ? "underline"
                  : "",
                formatting?.properties.get(0x08001c07) === true
                  ? "line-through"
                  : "",
              ]
                .filter(Boolean)
                .join(" "),
            };
          }
          const indices = new Cursor(
            data(object, 0x1c001e12) ?? new Uint8Array()
          );
          const runs: TextRun[] = [];
          let start = 0;
          while (indices.remaining >= 4) {
            const end = indices.u32();
            if (end < start || end > text.length) break;
            runs.push(
              textRun(
                text.slice(start, end),
                space.object(styleIds[runs.length] ?? "")
              )
            );
            start = end;
          }
          runs.push(
            textRun(
              text.slice(start),
              space.object(styleIds[runs.length] ?? "")
            )
          );
          const styled = runs.some(
            (run) =>
              run.bold ||
              run.italic ||
              run.color ||
              run.decoration ||
              run.size !== runs[0]!.size
          );
          const links = new Set(
            styleIds
              .map((id) => string(space.object(id), 0x1c001e20)?.trim())
              .filter(
                (value) => value && /^(?:https?:|onenote:|mailto:)/i.test(value)
              )
          );
          const link = links.size === 1 ? [...links][0] : undefined;
          return {
            ...result,
            type: "text",
            titleField:
              object.properties.get(0x08001cb5) === true
                ? "date"
                : object.properties.get(0x08001c87) === true
                ? "time"
                : undefined,
            text: normalizeBreaks(text),
            link,
            fontSize: runs[0]!.size,
            runs,
            styled,
            editable:
              !readOnly &&
              !styled &&
              !data(object, 0x1c001e12)?.length &&
              !object.properties.get(0x40003499) &&
              !style?.properties.get(0x08003401) &&
              !style?.properties.get(0x08001e19) &&
              !(
                style?.properties.get(0x08001e14) &&
                string(style, 0x1c001e20) !== undefined
              ),
          };
        }
        case IMAGE: {
          const picture = refs(object, 0x20001c3f)[0];
          const webPicture = refs(object, 0x200034c8)[0];
          const image =
            bitmap(filePayload(picture ? space.object(picture) : undefined)) ??
            bitmap(
              filePayload(webPicture ? space.object(webPicture) : undefined)
            );
          position.width ??= dimension(object, 0x140034cd);
          position.height ??= dimension(object, 0x140034ce);
          // Itonox writes `itonox:<drawing key>` as the picture's source path.
          const source = string(object, 0x1c001d9d);
          const itonoxKey = source?.startsWith("itonox:")
            ? source.slice("itonox:".length)
            : undefined;
          return {
            ...result,
            type: "image",
            bitmap: image,
            ...(itonoxKey ? { itonoxKey } : {}),
            warning: image ? undefined : "OneNote image preview unavailable",
            visual: image
              ? undefined
              : (width) =>
                  unavailable(
                    "OneNote image preview unavailable",
                    width,
                    position.height
                  ),
          };
        }
        case EMBEDDED_FILE: {
          const fileName = string(object, 0x1c001d9c) || "OneNote attachment";
          const file = space.object(refs(object, 0x20001d9b)[0] ?? "");
          const payload = filePayload(file);
          const available = !!payload && payload.length <= 50 * 1024 * 1024;
          if (available && !attachmentPayloads.has(id)) {
            attachmentInfo.push({ id, fileName, size: payload.length });
            attachmentPayloads.set(id, payload);
          }
          return {
            ...result,
            type:
              fileName.toLowerCase().endsWith(".pdf") && available
                ? "pdf"
                : "other",
            fileName,
            warning: available ? undefined : `Attachment payload unavailable for ${fileName}`,
            payload: available ? payload : undefined,
            visual: (width) => renderAttachment(fileName, available, width),
          };
        }
        case TABLE: {
          const cells = refs(object, CHILDREN).map((row) =>
            refs(space.object(row), CHILDREN).map((id) => {
              const cell = space.object(id);
              return {
                fill: color(data(cell, 0x14001e26)),
                elements: children(cell),
              };
            })
          );
          const textIds = cells.flatMap((row) =>
            row.flatMap((cell) =>
              [...descendants(cell.elements)].flatMap((element) =>
                element.type === "text" ? [element.id] : element.textIds ?? []
              )
            )
          );
          const rawWidths = data(object, 0x1c001d66);
          const columnCount = cells.reduce(
            (count, row) => Math.max(count, row.length),
            rawWidths?.[0] ?? 0
          );
          const view =
            rawWidths &&
            new DataView(
              rawWidths.buffer,
              rawWidths.byteOffset,
              rawWidths.byteLength
            );
          const borders = object.properties.get(0x08001d5e) !== false;
          return {
            ...result,
            textIds,
            visual: (width) => {
              if (!columnCount || !cells.length)
                return unavailable("Empty OneNote table", width);
              const widths = Array.from(
                { length: columnCount },
                (_, column) => {
                  const index = 1 + column * 4;
                  const native =
                    view && index + 4 <= view.byteLength
                      ? view.getFloat32(index, true) * 48
                      : 0;
                  return Number.isFinite(native) && native > 12
                    ? native
                    : Math.max(32, width / columnCount);
                }
              );
              return renderTable(
                cells.map((row) =>
                  row.map((cell) => ({
                    fill: cell.fill,
                    render: (width: number) => renderCell(cell.elements, width),
                  }))
                ),
                widths,
                borders
              );
            },
          };
        }
        case INK: {
          let strokes: OneNoteInkStroke[] | undefined;
          try {
            strokes = inkStrokes(object);
          } catch {
            strokes = undefined;
          }
          if (!strokes) return placeholder();
          let right = 0;
          let bottom = 0;
          for (const stroke of strokes) {
            for (const [x, y] of stroke.points) {
              right = Math.max(right, x + stroke.width / 2);
              bottom = Math.max(bottom, y + stroke.width / 2);
            }
          }
          position.width = right;
          position.height = bottom;
          return { ...result, type: "ink", ink: strokes };
        }
        default:
          return placeholder();
      }
    } finally {
      path.delete(id);
    }
  }
  function children(
    object: NativeObject | undefined,
    property = CHILDREN,
    level = 0
  ) {
    return refs(object, property)
      .map((id) => build(id, level))
      .filter((item) => item !== undefined);
  }
  const titleNode = refs(pageNode, 0x24001d5f)
    .map(space.object)
    .find((object) => object?.jcid === 0x6002c);
  if (titleNode) {
    const titleParts = [...descendants(children(titleNode))];
    if (!page.title.trim()) {
      page.title = titleParts
        .filter((item) => !item.titleField)
        .map((item) => item.text ?? "")
        .join(" ")
        .trim();
    }
    const displayDate = titleParts
      .filter((item) => item.titleField)
      .map((item) => item.text?.trim())
      .filter(Boolean)
      .join("  ");
    if (displayDate) page.displayDate = displayDate;
    const titles = refs(titleNode, CHILDREN).map(space.object).filter(
      (object) =>
        object?.jcid === 0x6000e &&
        object.properties.get(0x08001cb5) !== true &&
        object.properties.get(0x08001c87) !== true
    );
    const richTitle = titles[0];
    if (
      !readOnly &&
      page.title &&
      page.title.trim() === page.title &&
      titles.length === 1 &&
      string(richTitle, 0x1c001c22) === page.title &&
      !richTitle?.properties.has(0x1c003498) &&
      refs(richTitle, 0x24001e13).length <= 1 &&
      (!metadata?.properties.has(0x1c001cf3) ||
        string(metadata, 0x1c001cf3) === page.title) &&
      (!pageNode.properties.has(0x1c001d3c) ||
        string(pageNode, 0x1c001d3c) === page.title)
    ) {
      page.titleEditable = true;
    }
  }
  const roots = children(pageNode);
  const isRootOutline = (element: Element) => {
    const jcid = space.object(element.id)?.jcid;
    return jcid === OUTLINE || jcid === OUTLINE_GROUP;
  };
  // OneNote uses positioned outlines for both page text and independent boxes.
  // Choose the first text outline as page flow and keep subsequent positioned outlines separate.
  const mainOutline = roots.find(
    (root) =>
      isRootOutline(root) &&
      [...descendants(root.children)].some((item) => item.type === "text")
  );
  function escapeMarkdown(text: string) {
    return text
      .replace(/[\\`*_[\]<>~#{}|]/g, "\\$&")
      .replace(/^(\s*)([-+>]|\d+\.) (?=\S)/gm, "$1\\$2 ");
  }

  function asMarkdown(item: Element) {
    const runs = item.marker ? item.runs!.slice(1) : item.runs!;
    const content = runs
      .map(({ text, bold, italic }) => {
        const match = /^(\s*)(.*?)(\s*)$/s.exec(text)!;
        const body = escapeMarkdown(match[2]!);
        const marked =
          body &&
          (bold && italic
            ? "***" + body + "***"
            : bold
            ? "**" + body + "**"
            : italic
            ? "*" + body + "*"
            : body);
        return match[1]! + marked + match[3]!;
      })
      .join("");
    if (item.marker) {
      const marker = /^\d+[.)]$/.test(item.marker) ? item.marker : "-";
      return "    ".repeat(item.level ?? 0) + marker + " " + content;
    }
    return item.heading ? "#".repeat(item.heading) + " " + content : content;
  }

  function groupText(items: Iterable<Element>, markdown: boolean) {
    let first: Element | undefined;
    for (const item of items) {
      if (item.type === "outline") continue;
      if (item.type !== "text") {
        first = undefined;
        continue;
      }
      if (
        !first ||
        item.position.y !== undefined ||
        (markdown && item.level !== first.level && !item.marker) ||
        (!markdown &&
          (item.position.x !== first.position.x ||
            item.position.width !== first.position.width))
      ) {
        first = item;
      }
      if (markdown || item.styled || item.marker || item.heading) item.markdown = asMarkdown(item);
      item.styled = false;
      first.textBlock = first.id;
      item.textBlock = first.id;
    }
  }

  groupText(
    roots.filter((root) => !isRootOutline(root)),
    true
  );
  for (const root of roots.filter(isRootOutline)) {
    groupText(
      descendants(root.children),
      root === mainOutline ||
        (root.position.x === undefined && root.position.y === undefined)
    );
  }
  const ordered = [
    ...roots.filter((element) => !isRootOutline(element)),
    ...roots.filter(isRootOutline),
  ];
  const hasVisual = [...descendants(ordered)].some(
    (element) => element.visual || element.styled
  );
  layout(ordered, hasVisual ? { y: 0 } : {});
  const elements = [...descendants(ordered)];
  const printouts = new Map<string, Element[]>();
  for (const element of elements) {
    const [branch, ...siblings] = element.children;
    if (
      element.type !== "outline" ||
      branch?.type !== "outline" ||
      !siblings.length ||
      siblings.some((item) => item.type !== "outline")
    )
      continue;
    const files = [...descendants(branch.children)].filter(
      (item) => item.type !== "outline"
    );
    if (files.length !== 1 || files[0]!.type !== "pdf") continue;
    const images = [...descendants(siblings)].filter(
      (item) => item.type !== "outline"
    );
    if (
      images.length &&
      images.every((item) => item.type === "image") &&
      !printouts.has(files[0]!.id)
    ) {
      printouts.set(files[0]!.id, images);
    }
  }
  const printoutImages = new Set([...printouts.values()].flat());
  const visuals: OneNoteVisual[] = [];
  const attachmentsById = new Map(
    attachmentInfo.map((item) => [item.id, item])
  );
  function svgAsset({ width, height, markup }: Fragment) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${markup}</svg>`;
    return {
      mimeType: "image/svg+xml",
      dataURL:
        "data:image/svg+xml;base64," + base64(new TextEncoder().encode(svg)),
    };
  }
  const ids = new Set<string>();
  const payloads = attachmentPayloads;
  const inks: OneNoteInk[] = [];
  for (const element of elements) {
    if (printoutImages.has(element)) continue;
    if (element.ink?.length) {
      const { x, y } = element.position;
      inks.push({
        id: element.id,
        ...(x === undefined ? {} : { x }),
        ...(y === undefined ? {} : { y }),
        strokes: element.ink,
      });
    }
    if (element.fragment || element.bitmap) {
      const fragment = element.fragment;
      const { x, y, width, height } = element.position;
      const w = fragment?.width ?? width ?? 240;
      const h = fragment?.height ?? height ?? 120;
      visuals.push({
        id: element.id,
        x,
        y,
        width: w,
        height: h,
        ...(element.bitmap ?? svgAsset(fragment!)),
        textIds: element.styled ? [element.id] : element.textIds,
        warning: element.warning,
        ...(element.link ? { link: element.link } : {}),
        ...(element.fileName && !element.payload ? { link: null } : {}),
        ...(element.itonoxKey ? { itonoxKey: element.itonoxKey } : {}),
      });
      for (const attachment of fragment?.attachments ?? []) {
        const file = attachmentsById.get(attachment.id);
        if (!file) continue;
        visuals.push({
          id: attachment.id,
          x: (x ?? 40) + attachment.x,
          y: (y ?? 0) + attachment.y,
          width: attachment.width,
          height: attachment.height,
          ...svgAsset(renderAttachment(file.fileName, true, attachment.width)),
        });
      }
    }
    if (element.type !== "text" && element.type !== "pdf") continue;
    requireIdentity(element.id && !ids.has(element.id));
    ids.add(element.id);
    const { x, y, width } = element.position;
    const placement = {
      ...(x === undefined ? {} : { x }),
      ...(y === undefined ? {} : { y }),
    };
    if (element.type === "text") {
      page.objects.push({
        id: element.id,
        kind: "text",
        text: element.text!,
        ...(element.textBlock ? { textBlock: element.textBlock } : {}),
        ...(element.markdown !== undefined
          ? { markdown: element.markdown }
          : {}),
        editable: element.editable!,
        ...(element.link ? { link: element.link } : {}),
        ...placement,
        ...(width === undefined ? {} : { width, fontSize: element.fontSize }),
      });
    } else {
      const images = printouts.get(element.id);
      page.pdfAttachments.push({
        id: element.id,
        fileName: element.fileName!,
        size: element.payload?.length ?? null,
        printoutPages: images?.length ?? 0,
        ...placement,
        ...(images
          ? {
              printoutLayout: images.map(({ position }) =>
                Object.fromEntries(
                  Object.entries(position).filter(
                    ([, value]) => value !== undefined
                  )
                )
              ),
            }
          : {}),
      });
      if (element.payload) payloads.set(element.id, element.payload);
    }
  }
  if (visuals.length) page.visuals = visuals;
  if (inks.length) page.inks = inks;
  if (attachmentInfo.length) page.attachments = attachmentInfo;
  return { page, payloads };
}
