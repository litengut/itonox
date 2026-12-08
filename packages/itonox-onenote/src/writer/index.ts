import { createHash, randomUUID } from "node:crypto";

import { parseSectionWithAttachments } from "../parser";
import { nativeId, requireValid } from "../parser/binary";

import {
  addPageToPackage,
  guidBytes,
  objectRefs,
  one,
  openPackage,
  removePageFromPackage,
  u16,
  u32,
} from "./package";
import {
  binaryData,
  children,
  content,
  cStringData,
  newObject,
  replaceChildren,
  replaceText,
  stringData,
} from "./properties";

import type { Update } from "./package";

export interface TextEdit {
  pageId: string;
  objectId: string;
  text: string;
  expectedText: string;
}

export interface ImageInput {
  elementId: string;
  extension: "png" | "jpg";
  bytes: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface WriterOptions {
  signal?: AbortSignal;
}
export const maxWriterSectionBytes = 32 * 1024 * 1024;

export function readSectionForWriting(bytes: Uint8Array) {
  if (bytes.length > maxWriterSectionBytes) {
    throw new Error("The OneNote section exceeds 32 MiB.");
  }
  return parseSectionWithAttachments(bytes, new Set()).snapshot;
}

function stableGuid(key: string) {
  const hex = createHash("sha256")
    .update("onenote-sync:" + key)
    .digest("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join("-");
}

const asBuffer = (value: Uint8Array) =>
  Buffer.from(value.buffer, value.byteOffset, value.byteLength);
const isBytes = (value: unknown): value is Uint8Array =>
  value instanceof Uint8Array || ArrayBuffer.isView(value);
const unavailable =
  "The current OneNote page or object ID is unavailable or ambiguous.";
const unsupportedText =
  "The OneNote object is not a supported plain-text paragraph.";
const failed = "The staged OneNote revision did not pass local verification.";

function requireSingleLine(text: string) {
  if (
    typeof text !== "string" ||
    !text.length ||
    text.length > 256 * 1024 ||
    !text.isWellFormed() ||
    /[\u0000-\u001f\u007f-\u009f\u2028\u2029\ufffe\uffff]/.test(text)
  ) {
    throw new Error("Enter a nonempty plain-text paragraph on one line.");
  }
}

export async function stageTextEdit(
  bytes: Uint8Array,
  edit: TextEdit,
  options?: WriterOptions,
): Promise<Uint8Array> {
  options?.signal?.throwIfAborted();
  const { text, expectedText } = edit;
  requireSingleLine(text);
  const before = readSectionForWriting(bytes);
  if (before.format !== "fsshttpb")
    throw new Error("The writer supports FSSHTTPB OneNote sections.");
  const page = before.pages.find((item) => item.id === edit.pageId);
  const anchor = page?.objects.find((item) => item.id === edit.objectId);
  if (!anchor) throw new Error(unavailable);
  if (
    page?.readOnly ||
    !anchor.editable ||
    anchor.link ||
    (anchor.textBlock && anchor.textBlock !== anchor.id)
  ) {
    throw new Error(unsupportedText);
  }
  if (anchor.text !== expectedText) {
    throw new Error("The current OneNote text differs from expectedText.");
  }
  const pkg = openPackage(bytes, edit.pageId);

  const anchorObject = pkg.objects.get(anchor.id);
  const wrapped = anchorObject?.jcid === 0x6000d;
  const targetId = wrapped ? one(objectRefs(anchorObject, content)) : anchor.id;
  const target = pkg.objects.get(targetId);
  const styles = objectRefs(target, 0x24001e13);
  const style = pkg.objects.get(styles[0] ?? "");
  const font = style?.properties.get(0x1c001c0a);
  const fontSize = style?.properties.get(0x10001c0b);
  const paragraphStyle = pkg.objects.get(
    objectRefs(target, 0x2000342c)[0] ?? "",
  );
  const styleId = paragraphStyle?.properties.get(0x1c00345a);
  const decoded = (value: Uint8Array) =>
    Buffer.from(value).toString("utf16le").replace(/\0+$/, "");
  if (
    !target?.encoding ||
    target.jcid !== 0x6000e ||
    !target.properties.has(0x1c001c22) ||
    target.properties.has(0x1c003498) ||
    styles.length > 1 ||
    (font instanceof Uint8Array && decoded(font) !== "Calibri") ||
    (fontSize instanceof Uint8Array &&
      (fontSize.length !== 2 || Buffer.from(fontSize).readUInt16LE() !== 22)) ||
    (styleId instanceof Uint8Array && decoded(styleId) !== "p") ||
    [
      0x08001c04, 0x08001c05, 0x08001c06, 0x08001c07, 0x08001c08, 0x08001c09,
      0x08001e14, 0x08001e19, 0x08003401,
    ].some((key) => style?.properties.get(key) === true) ||
    [0x14001c0c, 0x14001c0d].some((key) => style?.properties.has(key)) ||
    [0x24001c26, 0x40003489].some((key) => anchorObject?.properties.has(key))
  ) {
    throw new Error(unsupportedText);
  }
  const owners = [...pkg.objects].filter(([, object]) =>
    object.encoding?.refs.includes(targetId),
  );
  if (owners.length !== 1 || (wrapped && owners[0]?.[0] !== anchor.id)) {
    throw new Error(unsupportedText);
  }
  if (text === expectedText) return Uint8Array.from(bytes);

  const update = replaceText(
    { id: targetId, jcid: target.jcid, ...target.encoding },
    text,
  );
  options?.signal?.throwIfAborted();
  const output = pkg.write([update]);
  const after = readSectionForWriting(output);
  const changed = after.pages.find((item) => item.id === edit.pageId);
  const produced = changed?.objects.find((item) => item.id === anchor.id);
  const reopened = openPackage(output, edit.pageId);
  const encoding = reopened.objects.get(targetId)?.encoding;
  if (
    produced?.text !== text ||
    !produced.editable ||
    !encoding ||
    !asBuffer(update.payload).equals(asBuffer(encoding.payload)) ||
    JSON.stringify(update.refs) !== JSON.stringify(encoding.refs) ||
    JSON.stringify(update.cells) !== JSON.stringify(encoding.cells) ||
    pkg.roots.size !== reopened.roots.size ||
    [...pkg.roots].some(([role, root]) => reopened.roots.get(role) !== root)
  ) {
    throw new Error(failed);
  }
  produced.text = anchor.text;
  if (anchor.markdown === undefined) delete produced.markdown;
  else produced.markdown = anchor.markdown;
  if (JSON.stringify(after) !== JSON.stringify(before)) throw new Error(failed);
  return output;
}

const dimensions = [0x14001c14, 0x14001c15, 0x14001c1b, 0x14001c1c] as const;
const float = (value: number) => {
  const bytes = Buffer.alloc(4);
  bytes.writeFloatLE(value / 48);
  return bytes;
};
const dimensionsMatch = (
  properties: Map<number, unknown>,
  fields: [number, number][],
) =>
  fields.every(([key, value]) => {
    const stored = properties.get(key);
    return (
      isBytes(stored) && asBuffer(stored).equals(float(value))
    );
  });

export interface TextBoxInput {
  elementId: string;
  text: string;
  x: number;
  y: number;
  width: number;
  fontSize?: number;
}

export function stageNewPage(
  bytes: Uint8Array,
  title: string,
): { bytes: Uint8Array; pageId: string } {
  const result = addPageToPackage(bytes, title);
  requireValid(result.bytes.length <= maxWriterSectionBytes);
  readSectionForWriting(result.bytes);
  return result;
}

export function stageDeletePage(
  bytes: Uint8Array,
  pageId: string,
): Uint8Array {
  const before = parseSectionWithAttachments(bytes, new Set()).snapshot;
  if (before.format !== "fsshttpb") {
    throw new Error("The writer supports FSSHTTPB OneNote sections.");
  }
  if (!before.pages.some((item) => item.id === pageId)) {
    throw new Error(unavailable);
  }
  const output = removePageFromPackage(bytes, pageId);
  requireValid(output.length <= maxWriterSectionBytes);
  const after = readSectionForWriting(output);
  const expectedPages = before.pages.filter((item) => item.id !== pageId);
  if (JSON.stringify(after.pages) !== JSON.stringify(expectedPages)) {
    throw new Error(failed);
  }
  return output;
}

export function stageTextBox(
  bytes: Uint8Array,
  box: TextBoxInput & { pageId: string },
): Uint8Array {
  return stageTextBoxes(bytes, box.pageId, [box]);
}

export function stageTextBoxes(
  bytes: Uint8Array,
  pageId: string,
  boxes: readonly TextBoxInput[],
): Uint8Array {
  requireValid(boxes.length > 0);
  const before = readSectionForWriting(bytes);
  if (before.format !== "fsshttpb")
    throw new Error("The writer supports FSSHTTPB OneNote sections.");
  const source = before.pages.find((page) => page.id === pageId);
  if (!source || source.readOnly || !source.objects.some((object) => object.text))
    throw new Error("Text boxes require a writable OneNote page with existing text.");

  const pkg = openPackage(bytes, pageId);
  const page = pkg.objects.get(pkg.page);
  requireValid(page?.encoding);

  // Reuse the page's existing "p" ParagraphStyle and Author objects when present.
  let paragraphStyleId: string | null = null;
  let authorId: string | null = null;
  for (const [, obj] of pkg.objects) {
    if (!paragraphStyleId && obj.jcid === 0x6000e) {
      const ref = objectRefs(obj, 0x2000342c)[0];
      if (ref) {
        const styleObj = pkg.objects.get(ref);
        const name = styleObj?.properties.get(0x1c00345a);
        if (
          isBytes(name) &&
          asBuffer(name).toString("utf16le").replace(/\0+$/, "") === "p"
        ) {
          paragraphStyleId = ref;
        }
      }
    }
    if (!authorId && obj.jcid === 0x6000d) {
      const ref = objectRefs(obj, 0x20001d78)[0] ?? objectRefs(obj, 0x20001d79)[0];
      if (ref) authorId = ref;
    }
  }
  const outlineIndents = Buffer.from(
    "04f5f5f50000003f000000000000403f0000403f",
    "hex",
  );
  const richEditLang = Buffer.from("31000000", "hex");

  const updates: Update[] = [];
  const outlines: string[] = [];
  const addedWrappers = new Set<string>();
  const checks: ((candidate: ReturnType<typeof openPackage>) => boolean)[] = [];
  const expectedBoxes: Array<{ wrapperId: string; text: string }> = [];

  for (const box of boxes) {
    const { elementId, text, x, y, width, fontSize } = box;
    requireSingleLine(text);
    requireValid(
      elementId.length > 0 &&
        elementId.length <= 256 &&
        width > 0 &&
        (fontSize === undefined || (Number.isFinite(fontSize) && fontSize > 0)) &&
        [x, y, width].every((value) => Number.isFinite(Math.fround(value / 48))),
    );
    const guid = stableGuid("text-box:" + pageId + ":" + elementId);
    const outlineId = nativeId(guid, 1);
    const wrapperId = nativeId(guid, 2);
    const textId = nativeId(guid, 3);
    const styleId = nativeId(guid, 4);
    const halfPoints =
      fontSize !== undefined
        ? Math.max(12, Math.min(288, Math.round(fontSize * 1.5)))
        : undefined;
    const placement: [number, number][] = [
      [dimensions[0], x],
      [dimensions[1], y],
      [dimensions[2], width],
    ];

    const hasBox = (candidate: ReturnType<typeof openPackage>) => {
      const { objects, page } = candidate;
      const outline = objects.get(outlineId);
      const wrapper = objects.get(wrapperId);
      const richText = objects.get(textId);
      const outlineChildren = objectRefs(outline, children);
      const wrapperContent = objectRefs(wrapper, content);
      const styleOk =
        halfPoints === undefined
          ? true
          : (() => {
              const style = objects.get(styleId);
              const storedSize = style?.properties.get(0x10001c0b);
              return (
                style?.jcid === 0x12004d &&
                objectRefs(richText, 0x24001e13).includes(styleId) &&
                isBytes(storedSize) &&
                asBuffer(storedSize).equals(u16(halfPoints))
              );
            })();
      return (
        outline?.jcid === 0x6000c &&
        wrapper?.jcid === 0x6000d &&
        richText?.jcid === 0x6000e &&
        objectRefs(objects.get(page), children).includes(outlineId) &&
        outlineChildren.length === 1 &&
        outlineChildren[0] === wrapperId &&
        wrapperContent.length === 1 &&
        wrapperContent[0] === textId &&
        dimensionsMatch(outline.properties, placement) &&
        styleOk
      );
    };

    if (pkg.objects.has(outlineId)) {
      if (
        hasBox(pkg) &&
        source.objects.some((object) => object.id === wrapperId && object.text === text)
      ) {
        continue;
      }
      throw new Error("This native text box already exists with different content or layout.");
    }
    requireValid(
      !pkg.objects.has(wrapperId) &&
        !pkg.objects.has(textId) &&
        (halfPoints === undefined || !pkg.objects.has(styleId)),
    );
    addedWrappers.add(wrapperId);
    outlines.push(outlineId);
    checks.push(hasBox);
    expectedBoxes.push({ wrapperId, text });

    const timestamp = u32(Math.floor(Date.now() / 1000) - 315532800);
    const empty = Buffer.alloc(0);
    const textRefs: string[] = [];
    const textFields: [number, Uint8Array][] = [
      [0x10001cfe, u16(0x0409)],
      [0x14001d7a, timestamp],
      [0x1c001c22, cStringData(text)],
      [0x1c001e5b, binaryData(richEditLang)],
    ];
    if (paragraphStyleId) {
      textRefs.push(paragraphStyleId);
      textFields.push([0x2000342c, empty]);
    }
    if (halfPoints !== undefined) {
      textRefs.push(styleId);
      textFields.push([0x24001e13, u32(1)]);
    }

    const wrapperRefs: string[] = [];
    const wrapperFields: [number, Uint8Array][] = [
      [0xc001c03, Buffer.of(1)],
      [0x14001d09, timestamp],
      [0x14001d7a, timestamp],
    ];
    if (authorId) {
      wrapperRefs.push(authorId, authorId);
      wrapperFields.push([0x20001d78, empty], [0x20001d79, empty]);
    }
    wrapperRefs.push(textId);
    wrapperFields.push([content, u32(1)]);

    updates.push(
      newObject(outlineId, 0x6000c, wrapperId, [
        [0xc001c03, Buffer.of(1)],
        [0xc001c13, Buffer.of(0)],
        ...placement.map(([key, value]): [number, Uint8Array] => [key, float(value)]),
        [0x14001c84, u32(9)],
        [0x14001d7a, timestamp],
        [0x1c001c12, binaryData(outlineIndents)],
        [children, u32(1)],
      ]),
      newObject(wrapperId, 0x6000d, wrapperRefs, wrapperFields),
      newObject(textId, 0x6000e, textRefs, textFields),
    );
    if (halfPoints !== undefined) {
      updates.push(
        newObject(styleId, 0x12004d, null, [
          [0x08001e14, empty],
          [0x08001e16, empty],
          [0x08001e19, empty],
          [0x08003401, empty],
          [0x0c001d01, Buffer.of(0)],
          [0x10001c0b, u16(halfPoints)],
          [0x14001c3b, u32(0x0409)],
        ]),
      );
    }
  }

  if (!outlines.length) return Uint8Array.from(bytes);
  updates.push(
    replaceChildren({ id: pkg.page, jcid: page.jcid, ...page.encoding }, [], outlines),
  );
  const output = pkg.write(updates);
  const after = readSectionForWriting(output);
  const updated = after.pages.find((page) => page.id === pageId);
  const reopened = openPackage(output, pageId);
  if (
    !updated ||
    !expectedBoxes.every(({ wrapperId, text }) =>
      updated.objects.some((object) => object.id === wrapperId && object.text === text),
    ) ||
    !checks.every((check) => check(reopened))
  )
    throw new Error(failed);
  updated.objects = updated.objects.filter((object) => !addedWrappers.has(object.id));
  if (JSON.stringify(after) !== JSON.stringify(before)) throw new Error(failed);
  return output;
}

export function stagedTextBoxId(pageId: string, elementId: string) {
  return nativeId(stableGuid("text-box:" + pageId + ":" + elementId), 3);
}

export function stagedImageId(pageId: string, elementId: string) {
  return nativeId(stableGuid("image:" + pageId + ":" + elementId), 1);
}

export async function stageImages(
  bytes: Uint8Array,
  pageId: string,
  images: readonly ImageInput[],
  options?: WriterOptions,
): Promise<Uint8Array> {
  options?.signal?.throwIfAborted();
  requireValid(
    images.length > 0 &&
      images.reduce((size, image) => size + image.bytes.length, 0) <=
        32 * 1024 * 1024,
  );
  const before = readSectionForWriting(bytes);
  if (before.format !== "fsshttpb")
    throw new Error("The writer supports FSSHTTPB OneNote sections.");
  const pkg = openPackage(bytes, pageId);
  const page = pkg.objects.get(pkg.page)!;
  if (!before.pages.some((item) => item.id === pageId))
    throw new Error(unavailable);
  if (page.properties.get(0x08001cde))
    throw new Error("Image staging requires a writable OneNote page.");
  requireValid(page.encoding);
  const updates: Update[] = [];
  const outlines: string[] = [];
  const seen = new Set<string>();
  const addedImages = new Set<string>();
  const updatedImages = new Set<string>();
  const checks: ((candidate: ReturnType<typeof openPackage>) => boolean)[] = [];
  for (const image of images) {
    const { elementId, extension, x, y, width, height } = image;
    const data = Buffer.from(image.bytes, "base64");
    const signature =
      extension === "png"
        ? "89504e470d0a1a0a"
        : extension === "jpg"
        ? "ffd8ff"
        : "";
    requireValid(
      signature &&
        data.subarray(0, signature.length / 2).toString("hex") === signature &&
        data.length <= 16 * 1024 * 1024 &&
        elementId.length > 0 &&
        elementId.length <= 256 &&
        [x, y, width, height].every((value) =>
          Number.isFinite(Math.fround(value / 48)),
        ) &&
        width > 0 &&
        height > 0,
    );
    const guid = stableGuid("image:" + pageId + ":" + elementId);
    const [imageId, wrapperId, outlineId, dataId] = [1, 2, 3, 4].map((value) =>
      nativeId(guid, value),
    ) as [string, string, string, string];
    requireValid(!seen.has(imageId));
    seen.add(imageId);
    const position: [number, number][] = [
      [dimensions[0], x],
      [dimensions[1], y],
    ];
    const size: [number, number][] = [
      [dimensions[2], width],
      [dimensions[3], height],
    ];
    const check = ({ objects, page }: ReturnType<typeof openPackage>) => {
      const image = objects.get(imageId),
        outline = objects.get(outlineId),
        wrapper = objects.get(wrapperId);
      const payload = objects.get(dataId)?.payload;
      return (
        image?.jcid === 0x60011 &&
        outline?.jcid === 0x6000c &&
        objectRefs(objects.get(page), children).includes(outlineId) &&
        objectRefs(outline, children).includes(wrapperId) &&
        objectRefs(wrapper, content).includes(imageId) &&
        objectRefs(image, 0x20001c3f).includes(dataId) &&
        dimensionsMatch(outline.properties, position) &&
        dimensionsMatch(image.properties, size) &&
        payload !== undefined &&
        data.equals(asBuffer(payload))
      );
    };
    const isUpdate = pkg.objects.has(imageId);
    if (isUpdate) {
      if (check(pkg)) continue;
      updatedImages.add(imageId);
    } else {
      requireValid(
        ![wrapperId, outlineId, dataId].some((id) => pkg.objects.has(id)),
      );
      addedImages.add(imageId);
    }
    checks.push(check);
    if (!objectRefs(page, children).includes(outlineId)) {
      outlines.push(outlineId);
    }
    const blobGuid = randomUUID();
    updates.push(
      newObject(outlineId, 0x6000c, wrapperId, [
        ...position.map(([key, value]): [number, Uint8Array] => [
          key,
          float(value),
        ]),
        [dimensions[2], float(Math.max(48, width))],
        [children, u32(1)],
      ]),
      newObject(wrapperId, 0x6000d, imageId, [[content, u32(1)]]),
      newObject(imageId, 0x60011, dataId, [
        ...size.map(([key, value]): [number, Uint8Array] => [
          key,
          float(value),
        ]),
        [0x140034cd, float(width)],
        [0x140034ce, float(height)],
        [0x20001c3f, Buffer.alloc(0)],
        [0x1c001dd7, stringData("Image." + extension)],
      ]),
      {
        ...newObject(dataId, 0x80039, null, [
          [0x1c00343e, binaryData(guidBytes(blobGuid))],
          [0x1c003424, stringData("." + extension)],
        ]),
        blob: { id: nativeId(blobGuid, 1), bytes: data },
      },
    );
  }
  if (!updates.length) return Uint8Array.from(bytes);
  if (outlines.length) {
    updates.push(
      replaceChildren(
        { id: pkg.page, jcid: page.jcid, ...page.encoding },
        [],
        outlines,
      ),
    );
  }
  options?.signal?.throwIfAborted();
  const output = pkg.write(updates);
  const after = readSectionForWriting(output);
  const reopened = openPackage(output, pageId);
  const imported = after.pages.find((item) => item.id === pageId);
  const beforePage = before.pages.find((item) => item.id === pageId);
  const touchedImages = new Set([...addedImages, ...updatedImages]);
  const touched = imported?.visuals?.filter((visual) =>
    touchedImages.has(visual.id),
  );
  if (touched?.length !== touchedImages.size) throw new Error(failed);
  imported!.visuals = imported!.visuals!.filter(
    (visual) => !touchedImages.has(visual.id),
  );
  if (!imported!.visuals.length) delete imported!.visuals;
  if (beforePage?.visuals && updatedImages.size) {
    beforePage.visuals = beforePage.visuals.filter(
      (visual) => !updatedImages.has(visual.id),
    );
    if (!beforePage.visuals.length) delete beforePage.visuals;
  }
  if (
    JSON.stringify(after) !== JSON.stringify(before) ||
    !checks.every((check) => check(reopened))
  )
    throw new Error(failed);
  return output;
}
