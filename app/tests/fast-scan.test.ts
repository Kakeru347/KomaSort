import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { Catalog } from "../desktop/catalog";
import { Cache } from "../desktop/cache";
import { sha } from "../desktop/image";
import type { Session, Photo } from "../src/model";

async function fixture() {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "ps-fast-"));
  const root = path.join(tmp, "photos"),
    db = path.join(tmp, "test.db");
  await fs.mkdir(root);
  const b = await sharp({
    create: { width: 512, height: 200, channels: 3, background: "teal" },
  })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
  for (let i = 0; i < 25; i++) {
    const raw = Buffer.concat([Buffer.alloc(1024, i), b, Buffer.alloc(100, i)]);
    await fs.writeFile(
      path.join(root, String(i).padStart(2, "0") + ".arw"),
      raw,
    );
  }
  const hashes = async () =>
    Promise.all(
      (await fs.readdir(root))
        .sort()
        .map(async (f) => sha(await fs.readFile(path.join(root, f)))),
    );
  const original = await hashes();
  let cat = new Catalog(db);
  const sid = cat.save({ name: "test", root, deep: true } as Session).id;
  let cache = new Cache(path.join(tmp, "thumbs"), cat);
  await cache.init();
  const options = {
    token: "test",
    seed: (p: Photo, b: Buffer, s: AbortSignal, extracted: boolean) =>
      cache.seed(p, b, s, extracted),
  };
  return {
    root,
    sid,
    original,
    hashes,
    options,
    get cat() {
      return cat;
    },
    get cache() {
      return cache;
    },
    async reopen() {
      cat.db.close();
      cat = new Catalog(db);
      cache = new Cache(path.join(tmp, "thumbs"), cat);
      await cache.init();
    },
    async close() {
      cat.db.close();
      await fs.rm(tmp, { recursive: true });
    },
  };
}

test("first batch is durable, can rate and undo while scanning, then resume unread files first", async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const stop = new AbortController();
  let first = "";
  await assert.rejects(
    f.cat.scan(
      f.sid,
      (ev) => {
        if (ev.done === 1) {
          const [p] = f.cat.photos(f.sid);
          first = p.id;
          assert.equal(f.cat.session(f.sid).partial, true);
          assert.equal(ev.scan?.added[0].id, first);
          f.cat.change(f.sid, [{ id: first, value: { stars: 5 } }]);
          f.cat.change(f.sid, [{ id: first, value: { stars: 3 } }]);
          f.cat.undo(f.sid);
        }
        if (ev.done === 16) stop.abort(Error("cancel"));
      },
      stop.signal,
      undefined,
      f.options,
    ),
    /cancel/,
  );
  await f.reopen();
  assert.equal(f.cat.session(f.sid).count, 16);
  assert.equal(f.cat.photo(first).stars, 5);
  assert.equal(f.cat.session(f.sid).partial, true);
  const old = new Set(f.cat.photos(f.sid).map((p) => p.id));
  const { items } = await f.cat.scan(
    f.sid,
    (ev) => {
      if (ev.done === 1) {
        assert.equal(ev.scan?.added.length, 1);
        assert(!old.has(ev.scan?.added[0].id ?? ""));
        f.cat.change(f.sid, [{ id: first, value: { status: 2 } }]);
      }
    },
    new AbortController().signal,
    undefined,
    f.options,
  );
  assert.equal(items.length, 25);
  assert.equal(new Set(items.map((p) => p.id)).size, 25);
  await f.reopen();
  assert(!f.cat.session(f.sid).partial);
  assert.equal(f.cat.photo(first).stars, 5);
  assert.equal(f.cat.photo(first).status, 2);
  assert.deepEqual(await f.hashes(), f.original);
});

test("one scan seeds oriented RAW thumbnails without rereading originals; full preview stays available", async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const { items } = await f.cat.scan(
    f.sid,
    () => {},
    new AbortController().signal,
    undefined,
    f.options,
  );
  assert.equal(f.cache.disk.size, 25);
  assert.equal(items[0].kind, "埋込 JPEG");
  await f.reopen();
  const file = f.cat.file.bind(f.cat);
  f.cat.file = () => {
    throw Error("unexpected source reread");
  };
  for (const p of items) {
    const data = await f.cache.get(p.id);
    assert.match(data, /^data:image/);
    const m = await sharp(Buffer.from(data.split(",")[1], "base64")).metadata();
    assert.equal(m.height, 384);
    assert(m.width < m.height);
  }
  f.cat.file = file;
  await Promise.all([
    f.cache.prefetch(items[1].id),
    f.cache.prefetch(items[2].id),
  ]);
  assert.match(await f.cache.get(items[1].id, true, 3), /^data:image/);
  assert.deepEqual(await f.hashes(), f.original);
});

test("resume protects a changed or missing original and keeps ratings, rescan remains atomic", async (t) => {
  const f = await fixture();
  t.after(() => f.close());
  const stop = new AbortController();
  await assert.rejects(
    f.cat.scan(
      f.sid,
      (e) => {
        if (e.done === 16) stop.abort(Error("cancel"));
      },
      stop.signal,
      undefined,
      f.options,
    ),
    /cancel/,
  );
  const [a, b] = f.cat.photos(f.sid);
  f.cat.change(f.sid, [{ id: a.id, value: { stars: 4 } }]);
  const file = path.join(f.root, a.rel);
  const buf = await fs.readFile(file);
  buf[0] ^= 1;
  await fs.writeFile(file, buf);
  await fs.unlink(path.join(f.root, b.rel));
  await f.cat.scan(
    f.sid,
    () => {},
    new AbortController().signal,
    undefined,
    f.options,
  );
  assert.match(f.cat.photo(a.id).issue ?? "", /内容変更/);
  assert.equal(f.cat.photo(a.id).stars, 4);
  assert.match(f.cat.photo(b.id).issue ?? "", /欠損/);
  const before = f.cat.photos(f.sid);
  const stop2 = new AbortController();
  await assert.rejects(
    f.cat.scan(
      f.sid,
      (e) => {
        assert.equal(e.scan?.added.length, 0);
        stop2.abort(Error("cancel"));
      },
      stop2.signal,
      undefined,
      f.options,
    ),
    /cancel/,
  );
  assert.deepEqual(f.cat.photos(f.sid), before);
  assert(!f.cat.session(f.sid).partial);
});
