import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { inspect, render, sha } from "../desktop/image";
async function test() {
  const root = process.argv[2];
  const summary: Record<string, number> = {};
  let mismatch = 0,
    fail = 0;
  const times: number[] = [];
  for (const name of fs
    .readdirSync(root)
    .filter((n) => /\.(arw|jpe?g)$/i.test(n))) {
    const file = path.join(root, name);
    const b = fs.readFileSync(file),
      before = sha(b);
    try {
      const t = performance.now();
      const ext = name.toLowerCase().endsWith(".arw") ? "ARW" : "JPEG";
      const m = await inspect(b, ext);
      const preview = await render(b, ext, m.orientation);
      const result = await sharp(preview).metadata();
      times.push(performance.now() - t);
      if (result.width !== m.width || result.height !== m.height) throw Error();
      const key = [
        m.camera,
        m.kind,
        m.width,
        m.height,
        m.orientation,
        !!m.time,
        !!m.lens,
      ].join(" ");
      summary[key] = (summary[key] || 0) + 1;
    } catch {
      fail++;
    }
    if (sha(fs.readFileSync(file)) !== before) mismatch++;
  }
  console.log({
    summary,
    fail,
    mismatch,
    avg: times.reduce((s, n) => s + n, 0) / times.length,
    max: Math.max(...times),
  });
  if (fail || mismatch || !times.length) process.exitCode = 1;
}
test().catch(() => {
  process.exitCode = 1;
});
