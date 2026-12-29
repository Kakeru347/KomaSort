import sharp from "sharp";
import exifr from "exifr";
import { raw, type Meta } from "../src/model";
import { createHash } from "node:crypto";
sharp.cache({ memory: 64, files: 0, items: 32 });
sharp.concurrency(2);
export const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
export const MAX = 256 * 1024 * 1024;
const open = (b: Buffer) =>
  sharp(b, { limitInputPixels: 100_000_000, failOn: "warning" }).timeout({
    seconds: 18,
  });
export async function source(data: Buffer, ext: string) {
  if (!raw(ext)) {
    if (
      ext === "JPEG"
        ? data.readUInt16BE() !== 0xffd8
        : ext !== "PNG" || data.readUInt32BE() !== 0x89504e47
    )
      throw Error("format");
    return data;
  }
  const start = Buffer.from([255, 216, 255]),
    end = Buffer.from([255, 217]);
  let i = -1,
    best: Buffer | undefined,
    area = 0;
  for (let n = 0; n < 32; n++) {
    i = data.indexOf(start, i + 1);
    if (i < 0) break;
    const stop = data.indexOf(end, i + 3);
    if (stop < 0) break;
    const b = data.subarray(i, stop + 2);
    try {
      const m = await open(b).metadata();
      if (m.width * m.height > area) {
        area = m.width * m.height;
        best = b;
      }
    } catch {}
  }
  if (!best) throw Error("raw");
  return best;
}
function dateTime(value: unknown, sub: unknown) {
  const m = String(value).match(/^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d:\d\d)$/);
  if (!m) return;
  const s = m[1] + "-" + m[2] + "-" + m[3] + "T" + m[4];
  if (
    !Number.isFinite(Date.parse(s + "Z")) ||
    !new Date(s + "Z").toISOString().startsWith(s)
  )
    return;
  return (
    s +
    (/^\d+$/.test(String(sub))
      ? "." + String(sub).slice(0, 6).padEnd(3, "0")
      : "")
  );
}
export async function inspect(
  data: Buffer,
  ext: string,
  extracted?: Buffer,
): Promise<Meta> {
  const b = extracted ?? (await source(data, ext));
  const m = await open(b).metadata();
  const parse = async (buffer: Buffer) =>
    (await exifr
      .parse(buffer, {
        gps: false,
        translateValues: false,
        reviveValues: false,
        ifd1: false,
        exif: true,
        iptc: false,
        xmp: false,
      })
      .catch(() => null)) || {};
  const h = data.subarray(0, Math.min(data.length, 2 ** 22));
  const one = h.indexOf("CMT1"),
    two = h.indexOf("CMT2");
  const x =
    ext === "CR3" && one >= 0 && two > one
      ? {
          ...(await parse(h.subarray(one + 4))),
          ...(await parse(h.subarray(two + 4))),
        }
      : await parse(h);
  if (ext === "CR3")
    for (const [id, key] of Object.entries({
      33434: "ExposureTime",
      33437: "FNumber",
      34855: "ISO",
      36867: "DateTimeOriginal",
      36881: "OffsetTimeOriginal",
      37386: "FocalLength",
      37521: "SubSecTimeOriginal",
      42036: "LensModel",
    }))
      x[key] = x[id];
  const str = (v: unknown) =>
    typeof v === "string" ? v.trim().slice(0, 150) : undefined;
  const num = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined;
  const orientation = num(x.Orientation) || m.orientation || 1;
  const swap = orientation >= 5 && orientation <= 8;
  return {
    kind: raw(ext) ? "埋込 JPEG" : ext,
    width: swap ? m.height : m.width,
    height: swap ? m.width : m.height,
    orientation,
    camera: str(x.Model),
    lens: str(x.LensModel),
    mm: num(x.FocalLength),
    sec: num(x.ExposureTime),
    iso: num(x.ISO),
    f: num(x.FNumber),
    time: dateTime(
      x.DateTimeOriginal,
      x.SubSecTimeOriginal ?? x.SubsecTimeOriginal,
    ),
    zone: str(x.OffsetTimeOriginal),
  };
}
async function pipeline(b: Buffer, ext: string, orientation = 1) {
  return fromSource(await source(b, ext), ext, orientation);
}
function fromSource(b: Buffer, ext: string, orientation = 1) {
  const img = open(b);
  if (!raw(ext)) return img.autoOrient();
  if ([2, 5, 7].includes(orientation)) img.flop();
  if (orientation === 4) img.flip();
  return img.rotate(
    ({ 3: 180, 5: 270, 6: 90, 7: 90, 8: 270 } as Record<number, number>)[
      orientation
    ] || 0,
  );
}
export async function render(
  b: Buffer,
  ext: string,
  o: number | undefined,
  size = 0,
  quality = 94,
  extracted = false,
) {
  const img = extracted ? fromSource(b, ext, o) : await pipeline(b, ext, o);
  if (size) img.resize(size, size, { fit: "inside", withoutEnlargement: true });
  return img.jpeg({ quality }).toBuffer();
}
