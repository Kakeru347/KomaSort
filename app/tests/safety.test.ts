import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs/promises";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { Catalog } from "../desktop/catalog";
import { walk, read } from "../desktop/files";
import { sha, MAX } from "../desktop/image";
import { execute, prepare, selection } from "../desktop/jobs";
import { initialRating, type Photo, type Session } from "../src/model";
import sharp from "sharp";
const signal = new AbortController().signal;
test("強制終了後の確定評価、バックアップ、旧版移行", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ps-"));
  const file = path.join(root, "db.sqlite"),
    copy = file + ".bak";
  let cat = new Catalog(file);
  cat.save({ name: "session", root, id: "s" } as Session);
  cat.put([{ ...initialRating, id: "p", sid: "s", rel: "one.jpg" } as Photo]);
  cat.db.close();
  const result = spawnSync(process.execPath, [
    "--import",
    "tsx",
    "-e",
    "const {Catalog}=require('./desktop/catalog.ts');const c=new Catalog(process.argv[1]);c.change('s',[{id:'p',value:{stars:4}}]);process.exit(7)",
    file,
  ]);
  assert.equal(result.status, 7);
  cat = new Catalog(file);
  assert.equal(cat.photo("p").stars, 4);
  await cat.backup(copy);
  cat.db.exec("PRAGMA user_version=0");
  cat.db.close();
  for (const f of [file, copy]) {
    const db = new Catalog(f);
    assert.equal(db.photo("p").stars, 4);
    db.db.close();
  }
  assert.ok((await fs.readdir(root)).some((k) => k.includes(".before-v1-")));
  await fs.rm(root, { recursive: true });
});
test("リンク循環・切断・過大ファイル・再リンクの照合", async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "ps-"));
  const dir = path.join(tmp, "in"),
    dest = path.join(tmp, "out");
  await fs.mkdir(dir);
  await fs.mkdir(dest);
  const loop = path.join(dir, "loop");
  await fs.symlink(dir, loop, "junction");
  assert.deepEqual((await walk(dir, true)).problems, ["loop"]);
  await fs.unlink(loop);
  const huge = path.join(tmp, "huge");
  await fs.writeFile(huge, "");
  await fs.truncate(huge, MAX + 1);
  await assert.rejects(read(huge), /size/);
  const data = await sharp({
    create: { width: 120, height: 80, channels: 3, background: "grey" },
  })
    .png()
    .toBuffer();
  for (const d of [dir, dest])
    await fs.writeFile(path.join(d, "png.png"), data);
  const c = new Catalog(path.join(tmp, "test.sqlite"));
  const sid = c.save({ root: dir, deep: true, name: "試験" } as Session).id;
  const scan = (d?: string) => c.scan(sid, () => {}, signal, d);
  const [p] = (await scan()).items;
  assert.equal(p.width, 120);
  c.change(sid, [{ id: p.id, value: { status: 2 } }]);
  await scan(dest);
  assert.equal(c.photo(p.id).status, 2);
  await fs.writeFile(path.join(dir, "png.png"), "wrong");
  await assert.rejects(scan(dir), /conflict/);
  assert.equal(c.session(sid).root, dest);
  await fs.rename(dest, dest + "2");
  await assert.rejects(scan(), /offline/);
  assert.equal(c.photo(p.id).status, 2);
  c.db.close();
  await fs.rm(tmp, { recursive: true });
});
test("SNS・選別CSV・解析・XMP別出力で原本不変", async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "ps-")),
    src = path.join(tmp, "src"),
    dest = path.join(tmp, "dest");
  await fs.mkdir(src);
  await fs.mkdir(dest);
  const b = await sharp({
    create: { width: 400, height: 200, channels: 3, background: "navy" },
  })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
  const file = path.join(src, "A.jpg"),
    raw = path.join(src, "B.arw");
  await fs.writeFile(file, b);
  await fs.writeFile(raw, b);
  const cat = new Catalog(path.join(tmp, "test.sqlite"));
  const sid = cat.save({ name: "SNS", root: src } as Session).id;
  await cat.scan(sid, () => {}, signal);
  const [photo, r] = cat.photos(sid);
  assert.match(selection([photo]), /A.jpg/);
  const sns = await prepare(src, [dest], "", "sns", [photo], false, 128, 80);
  await execute(sns, () => {}, signal);
  const m = await sharp(
    await fs.readFile(path.join(dest, "A.jpg.sns.jpg")),
  ).metadata();
  assert.equal(m.height, 128);
  assert.equal(m.exif, undefined);
  const job = await prepare(src, [dest], "", "xmp", [{ ...r, stars: 3 }]);
  assert.match((await execute(job, () => {}, signal))[0], /出力済/);
  assert.match(
    await fs.readFile(path.join(dest, "B.xmp"), "utf8"),
    /Rating="3"/,
  );
  assert.equal(sha(await read(file)), sha(b));
  assert.equal(sha(await read(raw)), sha(b));
  assert.equal(cat.photo(photo.id).status, 0);
  cat.db.close();
  await fs.rm(tmp, { recursive: true });
});
