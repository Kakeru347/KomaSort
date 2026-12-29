import fs from "node:fs";
import { createHash } from "node:crypto";
import sharp from "sharp";

export async function generateIcon(outdir, pack) {
  const source = fs.readFileSync("assets/komasort-film-k-public.png");
  if (createHash("sha256").update(source).digest("hex") !== "04f25b8fc43e13a6c764e30505af6636fe8962a42387125c1d897160a919eb73")
    throw Error("Product icon source mismatch");
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const images = await Promise.all(sizes.map(size => sharp(source).resize(size, size).png().toBuffer()));
  fs.writeFileSync(outdir + "/icon.png", images.at(-1));
  if (!pack) return;
  const header = Buffer.alloc(6 + sizes.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  for (let i = 0; i < sizes.length; i++) {
    const start = 6 + i * 16;
    header[start] = header[start + 1] = sizes[i] % 256;
    header.writeUInt16LE(1, start + 4);
    header.writeUInt16LE(32, start + 6);
    header.writeUInt32LE(images[i].length, start + 8);
    header.writeUInt32LE(offset, start + 12);
    offset += images[i].length;
  }
  fs.writeFileSync("packaged/icon.ico", Buffer.concat([header, ...images]));
}
