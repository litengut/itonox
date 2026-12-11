import { FONT_FAMILY, IMAGE_MIME_TYPES } from "@excalidraw/common";
import { syncInvalidIndices } from "@excalidraw/element/fractionalIndex";
import {
  newFreeDrawElement,
  newImageElement,
  newLinearElement,
  newTextElement,
  refreshTextDimensions,
} from "@excalidraw/element/newElement";
import { pointFrom } from "@excalidraw/math";
import type { LocalPoint } from "@excalidraw/math";
import "@excalidraw/excalidraw/element/subtypes/markdown";
import type { ExcalidrawElement, FileId } from "@excalidraw/element/types";
import type { BinaryFiles, DataURL } from "@excalidraw/excalidraw/types";
import type { PdfPage } from "@itonox/ext-pdf";
import type {
  OneNoteInk,
  OneNoteObject,
  OneNotePlacement,
  PageSnapshot,
} from "./parser";

type RenderPdfPages = (bytes: ArrayBuffer) => Promise<PdfPage[]>;

/** Excalidraw draws a freedraw stroke `strokeWidth * 4.25` wide. */
const FREEDRAW_SIZE_PER_STROKE_WIDTH = 4.25;

/** Convert native OneNote ink into constant-width Excalidraw freehand strokes. */
function inkToFreedraw(
  ink: OneNoteInk,
  origin: { x: number; y: number },
  customData: ExcalidrawElement["customData"],
) {
  const groupIds = ink.strokes.length > 1 ? [crypto.randomUUID()] : [];
  return ink.strokes.flatMap((stroke) => {
    const [first] = stroke.points;
    if (!first) return [];
    const points = stroke.points.map(([x, y]) =>
      pointFrom<LocalPoint>(x - first[0], y - first[1]),
    );
    let [minX, minY, maxX, maxY] = [0, 0, 0, 0];
    for (const [x, y] of points) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
    const cap = !stroke.highlighter;
    return [
      newFreeDrawElement({
        type: "freedraw",
        x: origin.x + first[0],
        y: origin.y + first[1],
        width: maxX - minX,
        height: maxY - minY,
        points,
        pressures: points.map(() => 1),
        simulatePressure: false,
        strokeColor: stroke.color,
        backgroundColor: "transparent",
        strokeWidth: stroke.width / FREEDRAW_SIZE_PER_STROKE_WIDTH,
        roughness: 0,
        opacity: Math.round(Math.min(1, Math.max(0, stroke.opacity)) * 100),
        groupIds,
        customData: {
          ...customData,
          // Replay the pen's centre line at its native width instead of
          // reshaping it with perfect-freehand. The options remain for tools
          // that still need a freehand outline, such as the eraser.
          strokeOptions: {
            centerline: true,
            highlighter: !!stroke.highlighter,
            constantPressure: true,
            hasOutline: false,
            options: {
              thinning: 0,
              smoothing: 0.5,
              streamline: 0,
              easing: "linear",
              start: { cap, taper: 0 },
              end: { cap, taper: 0 },
            },
          },
        },
      }),
    ];
  });
}

function safeLink(link?: string | null) {
  const value = link?.trim();
  return value && /^(https?:|mailto:|onenote:)/i.test(value) ? value : null;
}

function textBlocks(objects: OneNoteObject[]) {
  const blocks: OneNoteObject[][] = [];
  for (const object of objects) {
    const previous = blocks.at(-1);
    const first = previous?.[0];
    if (
      previous &&
      first &&
      object.textBlock &&
      first.textBlock === object.textBlock &&
      first.fontSize === object.fontSize &&
      (first.markdown !== undefined || first.link === object.link) &&
      first.x === object.x &&
      first.width === object.width &&
      (first.markdown === undefined) === (object.markdown === undefined)
    ) {
      previous.push(object);
    } else {
      blocks.push([object]);
    }
  }
  return blocks;
}

function blockText(block: OneNoteObject[]) {
  if (block.length === 1 && block[0]!.markdown === undefined) {
    return block[0]!.text;
  }
  return block
    .map((object, index) => {
      let text = (object.markdown ?? object.text).replace(/\r\n?/g, "\n");
      if (index < block.length - 1) text = text.replace(/\n[ \t]*$/, "");
      if (index > 0) text = text.replace(/^[ \t]*\n/, "");
      const link = safeLink(object.link);
      if (object.markdown === undefined || !link || !text.trim()) return text;
      const prefix =
        /^(?:[ \t]*(?:[-+*]|\d+[.)]) |#{1,6} )/.exec(text)?.[0] ?? "";
      const destination = link.replace(/[<>\r\n]/g, encodeURIComponent);
      return (
        prefix + "[" + text.slice(prefix.length) + "](<" + destination + ">)"
      );
    })
    .join("\n")
    .replace(/^(?:[ \t]*\n)+/, "");
}

function pageHeader(page: PageSnapshot, body: readonly ExcalidrawElement[]) {
  const { x, top } = body.reduce(
    (bounds, element) => ({
      x: Math.min(bounds.x, element.x),
      top: Math.min(bounds.top, element.y),
    }),
    { x: Infinity, top: Infinity },
  );
  const created = Date.parse(page.createdAt ?? "");
  const date =
    page.displayDate ??
    (Number.isFinite(created)
      ? new Intl.DateTimeFormat(undefined, {
          dateStyle: "long",
          timeStyle: "short",
        }).format(created)
      : "");
  const fields = [
    { text: page.title.trim(), fontSize: 36, color: "#1e1e1e", title: true },
    { text: date, fontSize: 16, color: "#666666", title: false },
  ];
  const customData = { oneNotePageHeader: page.id };
  const header = fields
    .filter(({ text }) => text)
    .map((field) => ({
      title: field.title,
      element: newTextElement({
        x: Number.isFinite(x) ? x : 40,
        y: 0,
        text: field.text,
        rawText: field.text,
        fontFamily: FONT_FAMILY.Helvetica,
        fontSize: field.fontSize,
        strokeColor: field.color,
        locked: !field.title || page.titleEditable !== true,
        customData,
      }),
    }));
  const gap = (title: boolean) => (title ? 12 : 6);
  let y =
    (Number.isFinite(top) ? top : 144) -
    24 -
    header.reduce(
      (height, field) => height + field.element.height + gap(field.title),
      0,
    );
  const elements: ExcalidrawElement[] = [];
  for (const { element, title } of header) {
    elements.push({ ...element, y });
    if (title) {
      const width = Math.max(100, element.width);
      elements.push(
        newLinearElement({
          type: "line",
          x: element.x,
          y: y + element.height + 4,
          width,
          height: 0,
          points: [pointFrom(0, 0), pointFrom(width, 0)],
          strokeColor: "#adb0b3",
          strokeWidth: 1,
          roughness: 0,
          locked: true,
          customData,
        }),
      );
    }
    y += element.height + gap(title);
  }
  return elements;
}

export async function pageToCanvas(
  page: PageSnapshot,
  pdfs: ReadonlyMap<string, ArrayBuffer> | undefined,
  renderPdfPages: RenderPdfPages,
) {
  const elements: ExcalidrawElement[] = [];
  const printouts: ExcalidrawElement[] = [];
  const highlights: ExcalidrawElement[] = [];
  const files: BinaryFiles = {};
  const warnings: string[] = [];
  const writableBlocks: Array<{
    elementId: string;
    id: string;
    source: string;
    editorText: string;
    line?: number;
    lineCount?: number;
  }> = [];
  const fileIds = new Map<string, FileId>();
  let bottom = 0;
  const place = (source: OneNotePlacement) => ({
    x: source.x ?? 40,
    y: source.y ?? bottom,
  });
  const add = (element: ExcalidrawElement, layer = elements) => {
    layer.push(element);
    bottom = Math.max(bottom, element.y + element.height + 16);
  };

  function addImage(
    source: OneNotePlacement & {
      width: number;
      height: number;
      dataURL: string;
      mimeType: string;
      link?: string | null;
    },
    customData: ExcalidrawElement["customData"],
    locked = false,
  ) {
    const mimeType = Object.values(IMAGE_MIME_TYPES).find(
      (type) => type === source.mimeType,
    );
    if (!mimeType) return false;
    let fileId = fileIds.get(source.dataURL);
    if (!fileId) {
      fileId = crypto.randomUUID() as FileId;
      fileIds.set(source.dataURL, fileId);
      files[fileId] = {
        id: fileId,
        dataURL: source.dataURL as DataURL,
        mimeType,
        created: Date.now(),
      };
    }
    add(
      newImageElement({
        ...place(source),
        width: source.width,
        height: source.height,
        type: "image",
        status: "saved",
        fileId,
        locked,
        link: safeLink(source.link),
        customData,
      }),
      locked ? printouts : elements,
    );
    return true;
  }

  const objectIds = new Set(page.objects.map(({ id }) => id));
  const representedText = new Set<string>();
  const pdfIds = new Set(page.pdfAttachments.map(({ id }) => id));
  for (const visual of page.visuals ?? []) {
    if (pdfIds.has(visual.id)) continue;
    if (
      visual.textIds?.length === 1 &&
      visual.textIds[0] === visual.id &&
      objectIds.has(visual.id)
    )
      continue;
    if (visual.warning) warnings.push(visual.warning);
    if (
      addImage(visual, {
        oneNote: {
          pageId: page.id,
          objectId: visual.id,
          ...(visual.itonoxKey ? { itonoxKey: visual.itonoxKey } : {}),
        },
      })
    ) {
      for (const textId of visual.textIds ?? []) representedText.add(textId);
    }
  }

  for (const block of textBlocks(
    page.objects.filter(({ id }) => !representedText.has(id)),
  )) {
    const first = block[0]!;
    const markdown = first.markdown !== undefined;
    const source = blockText(block);
    if (!source.trim()) continue;
    const position = place(first);
    const width = first.width && first.width > 0 ? first.width : undefined;
    const text = newTextElement({
      ...position,
      text: source,
      rawText: source,
      fontFamily: FONT_FAMILY.Helvetica,
      fontSize: first.fontSize,
      subtype: markdown ? "markdown" : undefined,
      autoResize: width === undefined,
      link: !markdown || block.length === 1 ? safeLink(first.link) : null,
      customData: {
        oneNote: { pageId: page.id, objectIds: block.map(({ id }) => id) },
      },
    });
    const lines = source.split("\n");
    if (
      lines.length === block.length &&
      block.every(
        (item, line) =>
          lines[line] === item.text.trimEnd() || lines[line] === item.text,
      )
    ) {
      block.forEach((item, line) => {
        if (!item.editable || item.link) return;
        writableBlocks.push({
          elementId: text.id,
          id: item.id,
          source: lines[line]!,
          editorText: lines[line]!,
          ...(block.length > 1 ? { line, lineCount: block.length } : {}),
        });
      });
    }
    const element = width === undefined ? text : { ...text, width };
    add({
      ...element,
      ...refreshTextDimensions(element, null, new Map()),
      ...position,
    });
  }

  for (const attachment of page.pdfAttachments) {
    try {
      const bytes = pdfs?.get(attachment.id);
      if (!bytes) throw new Error("Missing PDF payload");
      const pages = await renderPdfPages(bytes);
      for (const pdf of pages) {
        const layout = attachment.printoutLayout?.[pdf.page - 1];
        const width = layout?.width ?? pdf.width;
        const height = layout?.height ?? (pdf.height * width) / pdf.width;
        addImage(
          {
            x: layout?.x ?? attachment.x,
            y: layout?.y,
            width,
            height,
            dataURL: pdf.image,
            mimeType: IMAGE_MIME_TYPES.png,
          },
          {
            oneNote: { pageId: page.id, objectId: attachment.id },
            pdfName: attachment.fileName,
            pdfPage: pdf.page,
            pdfText: pdf.text,
            pdfRotation: pdf.rotation,
          },
          true,
        );
      }
    } catch {
      const warning = `PDF preview unavailable for ${attachment.fileName}`;
      warnings.push(warning);
      add(
        newTextElement({
          ...place(attachment),
          text: warning,
          rawText: warning,
        }),
      );
    }
  }

  for (const ink of page.inks ?? []) {
    const origin = place(ink);
    for (const element of inkToFreedraw(ink, origin, {
      oneNote: { pageId: page.id, objectId: ink.id },
    })) {
      add(
        element,
        element.customData?.strokeOptions?.highlighter ? highlights : elements,
      );
    }
  }

  for (const attachment of page.attachments ?? []) {
    if (!pdfIds.has(attachment.id)) {
      warnings.push(`File attachment preview only for ${attachment.fileName}`);
    }
  }

  const body = [...printouts, ...highlights, ...elements];
  return {
    pageId: page.id,
    writeBack:
      page.linkId && !page.readOnly
        ? { linkId: page.linkId, blocks: writableBlocks }
        : undefined,
    title: page.title,
    createdAt: page.createdAt,
    modifiedAt: page.modifiedAt,
    elements: syncInvalidIndices([...body, ...pageHeader(page, body)]),
    files,
    warnings,
  };
}
