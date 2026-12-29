import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import sharp from "sharp";
import { Catalog } from "../desktop/catalog";
import { walk } from "../desktop/files";
import { prepare, execute } from "../desktop/jobs";
import type { Session } from "../src/model";

test("再リンクは対象外通常ファイルを無視し、実際のリンク・読取問題と写真不一致を拒否", async (t) => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "relink-"));
  const source = path.join(base, "source"), target = path.join(base, "target"), out = path.join(base, "out");
  for (const dir of [source, target, out]) await fs.mkdir(dir);
  const image = await sharp({ create: { width: 120, height: 80, channels: 3, background: "navy" } }).jpeg().toBuffer();
  for (const dir of [source, target]) {
    await fs.writeFile(path.join(dir, "photo.jpg"), image);
    await fs.writeFile(path.join(dir, "photo.xmp"), "synthetic sidecar");
    await fs.writeFile(path.join(dir, "notes.txt"), "synthetic text");
  }
  const cat = new Catalog(path.join(base, "catalog.sqlite"));
  t.after(async () => { cat.db.close(); await fs.rm(base, { recursive: true }); });
  const s = cat.save({ root: source, deep: true, name: "synthetic" } as Session);
  const scan = (root?: string) => cat.scan(s.id, () => {}, new AbortController().signal, root);
  const { items: [photo] } = await scan();
  cat.change(s.id, [{ id: photo.id, value: { stars: 4, status: 1 } }]);
  const walked = await walk(target, true);
  assert.deepEqual(walked.problems, []);
  assert.deepEqual(walked.excluded.sort(), ["notes.txt", "photo.xmp"]);
  await scan(target);
  assert.equal(cat.session(s.id).root, target);
  const verify = async () => {
    assert.equal(cat.photo(photo.id).stars, 4); assert.equal(cat.photo(photo.id).status, 1);
    for (const dir of [source, target]) {
      assert.deepEqual(await fs.readFile(path.join(dir, "photo.jpg")), image);
      assert.equal(await fs.readFile(path.join(dir, "photo.xmp"), "utf8"), "synthetic sidecar");
    }
  };
  await verify();
  const job = await prepare(target, [out], "", "ingest", []);
  assert.equal(job.problems.length, 2);
  const logs = await execute(job, () => {}, new AbortController().signal);
  assert.match(logs[0], /対象外 2 件/); assert.deepEqual(await fs.readdir(out), ["photo.jpg"]);
  const link = path.join(source, "linked");
  await fs.symlink(target, link, "junction");
  await assert.rejects(scan(source), /conflict/);
  await fs.unlink(link);
  await fs.mkdir(path.join(source, "unreadable"));
  const original = fs.readdir;
  const fault = t.mock.method(fs, "readdir", async (...args: Parameters<typeof original>) => {
    if (String(args[0]) === path.join(source, "unreadable")) throw Object.assign(Error("denied"), { code: "EACCES" });
    return original(...args);
  });
  await assert.rejects(scan(source), /conflict/); fault.mock.restore();
  assert.equal(cat.session(s.id).root, target); await verify();
  const missing = path.join(base, "missing"); await fs.mkdir(missing);
  await assert.rejects(scan(missing), /conflict/);
  assert.equal(cat.session(s.id).root, target); await verify();
});
