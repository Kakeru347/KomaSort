import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import fs from "node:fs/promises";
import { read } from "./files";
import { sha } from "./image";
import { randomUUID } from "node:crypto";
import { publishExclusive } from "./publish";
const ns = "http://ns.adobe.com/xap/1.0/",
  rdf = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const blank =
  '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="' +
  rdf +
  '"><rdf:Description rdf:about="" xmlns:xmp="' +
  ns +
  '"/></rdf:RDF></x:xmpmeta>';
export function rating(xml: string = blank, stars?: number) {
  if (xml.length > 4000000 || /<!DOCTYPE|<!ENTITY/i.test(xml))
    throw Error("format");
  const doc = new DOMParser({
    onError: () => {
      throw Error("format");
    },
  }).parseFromString(xml, "application/xml");
  const desc = Array.from(doc.getElementsByTagNameNS(rdf, "Description"));
  const attrs = desc.filter((d) => d.hasAttributeNS(ns, "Rating"));
  const nodes = doc.getElementsByTagNameNS(ns, "Rating");
  if (!desc.length || nodes.length + attrs.length > 1) throw Error("conflict");
  const v = nodes[0]?.textContent ?? attrs[0]?.getAttributeNS(ns, "Rating");
  if (v != null && !/^[0-5]$/.test(v.trim())) throw Error("format");
  if (stars !== undefined) {
    if (!Number.isInteger(stars) || stars < 0 || stars > 5)
      throw Error("format");
    if (nodes[0]) nodes[0].textContent = String(stars);
    else (attrs[0] || desc[0]).setAttributeNS(ns, "xmp:Rating", String(stars));
  }
  return {
    old: v == null ? undefined : Number(v),
    xml: new XMLSerializer().serializeToString(doc),
  };
}
export async function optional(file: string) {
  try {
    const st = await fs.lstat(file);
    if (st.size > 4000000) throw Error("size");
    return await read(file);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
    throw e;
  }
}
export async function writeSide(file: string, previous: string, xml: string) {
  const b = await optional(file);
  if ((b ? sha(b) : "") !== previous) throw Error("conflict");
  // A hash check cannot make a later replacing rename safe against other apps.
  // Existing sidecars stay untouched; write an explicitly named alternative.
  const target = b
    ? file.replace(/\.xmp$/i, "") + ".komasort-" + randomUUID() + ".xmp"
    : file;
  if (b) {
    await writeExclusive(file + "." + randomUUID() + ".bak", b);
    if (sha(await read(file)) !== previous) throw Error("conflict");
  }
  await writeExclusive(target, Buffer.from(xml));
  return { file: target, separate: !!b };
}
async function writeExclusive(file: string, bytes: Buffer) {
  const temp = file + "." + randomUUID() + ".tmp";
  const handle = await fs.open(temp, "wx");
  try {
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
    if (sha(await read(temp)) !== sha(bytes)) throw Error("verify");
    await publishExclusive(temp, file);
  } finally {
    await fs.unlink(temp).catch(() => {});
  }
}
