import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { maxSectionBytes } from "./analyze.mjs";

export async function makeTestRevision(bytes, parserDirectory = process.env.ONENOTE_PARSER_DIR) {
  if (!parserDirectory) throw new Error("Configure ONENOTE_PARSER_DIR to stage a test revision.");
  const load = path => import(pathToFileURL(resolve(parserDirectory, path)).href);
  const writer = "../../one-revision-writer/src/";
  const [{ parseSection }, { nativeId }, { readFsshttpb }, { openPackage, u32, objectRefs }, props] = await Promise.all([
    load("index.ts"), load("binary.ts"), load("fsshttpb.ts"), load(writer + "package.ts"), load(writer + "properties.ts"),
  ]);
  const before = await parseSection(bytes);
  if (before.format !== "fsshttpb") throw new Error("The revision writer supports FSSHTTPB .one files.");
  const page = before.pages.find(item => !item.readOnly);
  if (!page) throw new Error("This section has no writable page for the test box.");
  const pkg = openPackage(bytes, page.id);
  const nativePage = pkg.objects.get(pkg.page);
  if (!nativePage?.encoding) throw new Error("The writer could not locate the native page properties.");

  const marker = `[OneNote explorer test revision ${new Date().toISOString()}]`;
  const guid = crypto.randomUUID();
  const [outline, wrapper, text] = [1, 2, 3].map(index => nativeId(guid, index));
  const bottom = Math.max(100, ...[...page.objects, ...(page.visuals ?? [])]
    .map(item => (item.y ?? 0) + (item.height ?? 48)));
  const dimension = value => {
    const data = Buffer.alloc(4);
    data.writeFloatLE(value / 48);
    return data;
  };
  const { newObject, children, content, replaceChildren, stringData } = props;
  const modified = u32(Math.floor(Date.now() / 1000) - 315532800);
  const level = Uint8Array.of(0);
  const language = Buffer.alloc(2);
  language.writeUInt16LE(1033); // The generated marker is in English.
  const formatting = [...pkg.objects.values()]
    .filter(object => object.jcid === 0x6000e)
    .flatMap(object => objectRefs(object, 0x24001e13))
    .find(id => pkg.objects.has(id));
  const richFields = [
    [0x10001cfe, language], [0x14001d7a, modified], [0x1c001c22, stringData(marker)],
  ];
  if (formatting) richFields.push([0x24001e13, u32(1)]);
  const candidate = pkg.write([
    newObject(outline, 0x6000c, wrapper, [
      [0x0c001c03, level],
      [0x14001c14, dimension(48)], [0x14001c15, dimension(bottom + 32)],
      [0x14001c1b, dimension(520)], [0x14001d7a, modified], [children, u32(1)],
    ]),
    newObject(wrapper, 0x6000d, text, [[0x0c001c03, level], [0x14001d7a, modified], [content, u32(1)]]),
    newObject(text, 0x6000e, formatting ?? null, richFields),
    replaceChildren({ id: pkg.page, jcid: nativePage.jcid, ...nativePage.encoding }, [], [outline]),
  ], { keepCurrentRevision: true });
  if (candidate.byteLength > maxSectionBytes) throw new Error("The revised section exceeds 32 MiB.");

  const after = await parseSection(candidate);
  const changed = after.pages.find(item => item.id === page.id);
  const added = changed?.objects.find(item => item.text === marker && [wrapper, text].includes(item.id));
  const reopened = openPackage(candidate, page.id);
  const current = readFsshttpb(candidate).current.get(page.id);
  if (!current || reopened.roots.size !== pkg.roots.size ||
      [...pkg.roots].some(([role, root]) => reopened.roots.get(role) !== root) || !added ||
      !objectRefs(reopened.objects.get(reopened.page), children).includes(outline) ||
      !objectRefs(reopened.objects.get(outline), children).includes(wrapper) ||
      !objectRefs(reopened.objects.get(wrapper), content).includes(text)) {
    throw new Error("The new text box did not pass native readback.");
  }
  changed.objects = changed.objects.filter(item => item !== added);
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    throw new Error("The test revision changed other page content.");
  }
  return { bytes: candidate, marker, pageLinkId: page.linkId, pageTitle: page.title };
}
