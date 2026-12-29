import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import sharp from "sharp";
import { publishExclusive } from "../desktop/publish";
import { prepare, execute } from "../desktop/jobs";
import { writeSide, rating } from "../desktop/xmp";
import { Cache } from "../desktop/cache";
import { Catalog } from "../desktop/catalog";
import type { Session } from "../src/model";

async function fixture(t: TestContext, cleanup = true) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "output-cache-"));
  const input = path.join(root, "in"), out = path.join(root, "out");
  await fs.mkdir(input); await fs.mkdir(out);
  const jpeg = await sharp({ create: { width: 120, height: 80, channels: 3, background: "red" } }).jpeg().toBuffer();
  await fs.writeFile(path.join(input, "photo.jpg"), jpeg);
  if (cleanup) t.after(() => fs.rm(root, { recursive: true }));
  return { root, input, out, jpeg };
}

test("対象外の件数・拡張子・一覧を計画と結果で保持しコピーしない", async (t) => {
  const f = await fixture(t);
  for (const n of ["clip.mp4", "image.avif", "memo.txt", "side.xmp", "noext"])
    await fs.writeFile(path.join(f.input, n), "excluded");
  const job = await prepare(f.input, [f.out], "", "ingest", []);
  assert.equal(job.files.length, 1); assert.equal(job.problems.length, 5);
  const logs = await execute(job, () => {}, new AbortController().signal);
  assert.match(logs[0], /対象外 5 件.*コピーされていません/);
  for (const n of job.problems) assert.ok(logs.some(l => l.includes(n)));
  assert.deepEqual(await fs.readdir(f.out), ["photo.jpg"]);
});

test("EISDIR fallbackは非上書き・同時競合を維持しディレクトリを拒否", async (t) => {
  const f = await fixture(t);
  t.mock.method(fs, "link", async () => { throw Object.assign(Error("exfat"), { code: "EISDIR" }); });
  const a = path.join(f.out, "a.part"), b = path.join(f.out, "b.part"), dest = path.join(f.out, "done");
  await fs.writeFile(a, "a"); await fs.writeFile(b, "b");
  const results = await Promise.allSettled([publishExclusive(a, dest), publishExclusive(b, dest)]);
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
  const winner = await fs.readFile(dest, "utf8");
  const remaining = winner === "a" ? b : a;
  await assert.rejects(publishExclusive(remaining, dest));
  assert.equal(await fs.readFile(dest, "utf8"), winner);
  await assert.rejects(publishExclusive(f.input, path.join(f.out, "invalid")), /link/);
  await assert.rejects(publishExclusive(remaining, f.input));
});

test("publish失敗時コピーとXMPの部分出力を残さず原本を保持", async (t) => {
  const f = await fixture(t);
  t.mock.method(fs, "link", async () => { throw Object.assign(Error("full"), { code: "ENOSPC" }); });
  const job = await prepare(f.input, [f.out], "", "ingest", []);
  assert.match((await execute(job, () => {}, new AbortController().signal))[0], /失敗/);
  await assert.rejects(writeSide(path.join(f.out, "photo.xmp"), "", rating(undefined, 3).xml));
  assert.deepEqual(await fs.readdir(f.out), []);
  assert.deepEqual(await fs.readFile(path.join(f.input, "photo.jpg")), f.jpeg);
});

test("不正キャッシュ・中断残骸・並行要求と再生成で原本と評価を保持", async (t) => {
  const f = await fixture(t, false), dir = path.join(f.root, "previews");
  const cat = new Catalog(path.join(f.root, "catalog.sqlite"), dir);
  t.after(async () => { cat.db.close(); await fs.rm(f.root, { recursive: true }); });
  const s = cat.save({ name: "synthetic", root: f.input } as Session);
  const { items: [p] } = await cat.scan(s.id, () => {}, new AbortController().signal);
  cat.change(s.id, [{ id: p.id, value: { stars: 4, status: 1 } }]);
  await fs.mkdir(dir, { recursive: true });
  const key = `${p.hash}-v1-384.jpg`, file = path.join(dir, key);
  await fs.writeFile(file, f.jpeg.subarray(0, f.jpeg.length - 20));
  await fs.writeFile(file + ".interrupted.part", "partial");
  const cache = new Cache(dir, cat); await cache.init();
  const values = await Promise.all(Array.from({ length: 6 }, () => cache.get(p.id)));
  assert.ok(values.every(v => v.startsWith("data:image/jpeg;base64,")));
  assert.equal(new Set(values).size, 1);
  await sharp(await fs.readFile(file), { failOn: "warning" }).raw().toBuffer();
  assert.equal(cache.disk.size, 1);
  await cache.trim(true);
  const started = Promise.withResolvers<void>(), resume = Promise.withResolvers<void>();
  const original = fs.open;
  const fault = t.mock.method(fs, "open", async (...args: Parameters<typeof original>) => {
    const handle = await original(...args);
    if (String(args[0]).endsWith(".part") && args[1] === "wx") {
      const write = handle.writeFile.bind(handle);
      handle.writeFile = async (...data: Parameters<typeof handle.writeFile>) => {
        started.resolve(); await resume.promise; return write(...data);
      };
    }
    return handle;
  });
  const ctl = new AbortController();
  const request = cache.get(p.id, false, 1, ctl.signal);
  await started.promise; assert.equal(await fs.stat(file).then(() => true, () => false), false);
  ctl.abort(); resume.resolve(); assert.equal(await request, "中断"); fault.mock.restore();
  assert.equal(cache.memory.size, 0); assert.equal(cache.disk.size, 0);
  assert.deepEqual(await fs.readdir(dir), [key + ".interrupted.part"]);
  assert.match(await cache.get(p.id), /^data:/);
  await cache.trim(true);
  const diskFailure = t.mock.method(fs, "open", async (...args: Parameters<typeof original>) => {
    const handle = await original(...args);
    if (String(args[0]).endsWith(".part") && args[1] === "wx") {
      handle.writeFile = async () => {
        await handle.write(Buffer.from("partial"));
        throw Object.assign(Error("full"), { code: "ENOSPC" });
      };
    }
    return handle;
  });
  assert.match(await cache.get(p.id), /^data:/);
  diskFailure.mock.restore();
  assert.equal(cache.disk.size, 0);
  assert.deepEqual(await fs.readdir(dir), [key + ".interrupted.part"]);
  // Restart regenerates after an interrupted or failed write; two instances
  // competing for the same name can only publish a complete JPEG.
  const first = new Cache(dir, cat), second = new Cache(dir, cat);
  await first.init(); await second.init();
  assert.ok((await Promise.all([first.get(p.id), second.get(p.id)])).every(v => v.startsWith("data:")));
  await sharp(await fs.readFile(file), { failOn: "warning" }).raw().toBuffer();
  assert.deepEqual((await fs.readdir(dir)).sort(), [key, key + ".interrupted.part"].sort());
  assert.equal(cat.photo(p.id).stars, 4); assert.equal(cat.photo(p.id).status, 1);
  assert.deepEqual(await fs.readFile(path.join(f.input, "photo.jpg")), f.jpeg);
});
