import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { maxSectionBytes } from "./analyze.mjs";
import { publishRevisionCopy } from "./publish-revision.mjs";
import { sharePoint } from "./sharepoint.mjs";

export async function publishDrawing({ origin, token, site, path, png, parserDirectory }) {
  const image = Buffer.from(png);
  if (image.length < 33 || image.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
      image.readUInt32BE(8) !== 13 || image.toString("ascii", 12, 16) !== "IHDR") {
    throw new Error("Export the canvas as a PNG image.");
  }
  const width = image.readUInt32BE(16);
  const height = image.readUInt32BE(20);
  if (!width || !height || width > 4096 || height > 4096) {
    throw new Error("The canvas image exceeds 4096 pixels per side.");
  }
  if (!parserDirectory) throw new Error("Configure ONENOTE_PARSER_DIR in the OneNote Explorer.");
  const load = path => import(pathToFileURL(resolve(parserDirectory, path)).href);
  const [{ parseSection }, { stageImages }] = await Promise.all([
    load("index.ts"), load("../../one-revision-writer/src/index.ts"),
  ]);
  const client = sharePoint(origin, token);
  const original = await client.downloadSection(site, path);
  const section = await parseSection(original);
  const page = section.pages.find(page => !page.readOnly);
  if (section.format !== "fsshttpb" || !page?.linkId) {
    throw new Error("Choose a OneNote section with a writable page in the FSSHTTPB format.");
  }
  const elementId = crypto.randomUUID();
  const y = [...page.objects, ...(page.visuals ?? [])].reduce(
    (bottom, item) => Math.max(bottom, (item.y ?? 0) + (item.height ?? 48)), 100,
  ) + 32;
  const bytes = await stageImages(original, page.id, [{
    elementId, extension: "png", bytes: image.toString("base64"), x: 48, y, width, height,
  }], { keepCurrentRevision: true });
  if (bytes.length > maxSectionBytes) throw new Error("The resulting OneNote section exceeds 32 MiB.");

  const folder = path.slice(0, path.lastIndexOf("/"));
  const name = `itonox-drawing-${elementId}.one`;
  const target = `${folder}/${name}`;
  await publishRevisionCopy({ source: "sharepoint", origin, site, folder, name }, bytes, token);
  try {
    const uploaded = await client.downloadSection(site, target);
    if (!Buffer.from(bytes).equals(uploaded)) throw new Error("Readback differs from the uploaded bytes.");
    const href = await client.sectionWebUrl(site, target, page.linkId, page.title);
    return { name, href };
  } catch (error) {
    throw new Error(`SharePoint created ${name}, but verification failed. ${error.message}`);
  }
}
