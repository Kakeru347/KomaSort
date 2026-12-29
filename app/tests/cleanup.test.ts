import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import sharp from "sharp";
import { Cache } from "../desktop/cache";
import { Catalog } from "../desktop/catalog";
import type { Session } from "../src/model";

async function fixture(t: TestContext) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "komasort-storage-"));
  const file = path.join(temp, "test.sqlite"),
    dir = path.join(temp, "previews");
  const image = (background: string) =>
    sharp({ create: { width: 640, height: 160, channels: 3, background } })
      .jpeg()
      .toBuffer();
  const mine = await image("red"),
    common = await image("blue");
  const root = path.join(temp, "album"),
    second = path.join(temp, "second");
  await fs.mkdir(root);
  await fs.mkdir(second);
  await fs.writeFile(path.join(root, "1.jpg"), mine);
  await fs.writeFile(path.join(root, "2.jpg"), mine);
  await fs.writeFile(path.join(root, "3.jpg"), common);
  await fs.writeFile(path.join(second, "4.jpg"), common);
  const output = path.join(temp, "export.jpg");
  await fs.writeFile(output, mine);
  let cat = new Catalog(file, dir);
  t.after(async () => {
    cat.db.close();
    await fs.rm(temp, { recursive: true });
  });
  const a = cat.save({ name: "first", root } as Session).id;
  const b = cat.save({ name: "second", root: second } as Session).id;
  const scan = (id: string) =>
    cat.scan(id, () => {}, new AbortController().signal);
  const {
    items: [first, , shared],
  } = await scan(a);
  const {
    items: [other],
  } = await scan(b);
  cat.change(a, [{ id: first.id, value: { stars: 5 } }]);
  cat.change(b, [{ id: other.id, value: { status: 1 } }]);
  const cache = new Cache(dir, cat);
  await cache.init();
  for (const { id } of [first, shared]) {
    assert.match(await cache.get(id), /^data:/);
    assert.match(await cache.get(id, true), /^data:/);
  }
  const unique = cache.bytes - (await cache.usage(b)).bytes;
  return {
    dir,
    a,
    b,
    cache,
    first,
    other,
    unique,
    output,
    thumbnail: path.join(dir, `${first.hash}-v1-384.jpg`),
    full: path.join(dir, `${first.hash}-v1-0.jpg`),
    get cat() {
      return cat;
    },
    async verify() {
      assert.deepEqual(await fs.readFile(output), mine);
      assert.deepEqual(await fs.readFile(path.join(root, "1.jpg")), mine);
      assert.deepEqual(await fs.readFile(path.join(root, "2.jpg")), mine);
      assert.deepEqual(await fs.readFile(path.join(root, "3.jpg")), common);
      assert.deepEqual(await fs.readFile(path.join(second, "4.jpg")), common);
      assert.equal(cat.photo(other.id).status, 1);
    },
    async reopen() {
      cat.db.close();
      cat = new Catalog(file, dir);
      const again = new Cache(dir, cat);
      await again.init();
      return again;
    },
  };
}

test("同一内容の重複・共有を区別し、キャッシュのみ削除後も評価・設定・再生成を維持", async (t) => {
  const f = await fixture(t);
  const { cache, a, b } = f;
  const total = cache.bytes;
  const bytes = total - f.unique;
  assert.equal(cache.disk.size, 4);
  assert.deepEqual(await cache.usage(a), {
    bytes: total,
    shared: bytes,
    unknown: 0,
  });
  assert.deepEqual(await cache.usage(b), { bytes, shared: bytes, unknown: 0 });
  const settings = { ...f.cat.settings, theme: "light" };
  f.cat.saveSettings(settings);
  assert.deepEqual(await cache.cleanup(a, "cache"), {
    removed: f.unique,
    remaining: 0,
    failed: 0,
  });
  assert.equal(cache.disk.size, 2);
  assert.equal(cache.memory.size, 2);
  assert.equal(cache.bytes, bytes);
  assert.equal((await fs.readdir(f.dir)).length, 2);
  const again = await f.reopen();
  assert.equal(f.cat.photo(f.first.id).stars, 5);
  assert.deepEqual(f.cat.settings, settings);
  assert.deepEqual(await again.usage(a), { bytes, shared: bytes, unknown: 0 });
  assert.match(await again.get(f.first.id), /^data:/);
  assert.match(await again.get(f.first.id, true), /^data:/);
  assert.equal(again.bytes, total);
  await f.verify();
});

test("DB確定失敗時に削除せず、再試行で対象セッションのみ削除", async (t) => {
  const f = await fixture(t);
  f.cat.db.exec(
    "CREATE TEMP TRIGGER locked BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT,'blocked'); END;",
  );
  await assert.rejects(f.cache.cleanup(f.a, "session"), /blocked/);
  assert.equal(f.cat.photo(f.first.id).stars, 5);
  assert.equal(f.cache.pendingCleanup(), 0);
  assert.equal((await fs.readdir(f.dir)).length, 4);
  f.cat.db.exec("DROP TRIGGER locked");
  assert.deepEqual(await f.cache.cleanup(f.a, "session"), {
    removed: f.unique,
    remaining: 0,
    failed: 0,
  });
  assert.equal(f.cat.photos(f.a).length, 0);
  assert.equal(f.cat.session(f.b).count, 1);
  assert.equal(f.cat.undo(f.a).length, 0);
  assert.equal(f.cache.pendingCleanup(), 0);
  assert.equal((await f.cache.usage(f.b)).shared, 0);
  assert.equal((await fs.readdir(f.dir)).length, 2);
  await f.verify();
});

test("削除失敗を容量から引かず、登録削除後も再起動して再試行できる", async (t) => {
  const f = await fixture(t),
    total = f.cache.bytes;
  const size = (await fs.stat(f.thumbnail)).size;
  const unlink = fs.unlink;
  const fault = t.mock.method(fs, "unlink", async (file: string) => {
    if (file === f.thumbnail) throw Error("blocked");
    return unlink(file);
  });
  assert.deepEqual(await f.cache.cleanup(f.a, "session"), {
    removed: f.unique - size,
    remaining: size,
    failed: 1,
  });
  fault.mock.restore();
  assert.equal(f.cache.bytes, total - f.unique + size);
  assert.equal(f.cache.pendingCleanup(), 1);
  const again = await f.reopen();
  assert.equal(again.pendingCleanup(), 1);
  assert.deepEqual(await again.retryCleanup(), {
    removed: size,
    remaining: 0,
    failed: 0,
  });
  assert.equal(again.pendingCleanup(), 0);
  assert.equal(again.bytes, total - f.unique);
  await f.verify();
});

test("未完了の削除を再試行しても新規セッションが再利用したプレビューは保持", async (t) => {
  const f = await fixture(t);
  const fault = t.mock.method(fs, "unlink", async () => {
    throw Error("busy");
  });
  assert.equal((await f.cache.cleanup(f.a, "session")).failed, 2);
  fault.mock.restore();
  assert.equal(f.cache.pendingCleanup(), 2);
  f.cat.put([{ ...f.first, id: "new", sid: f.b }]);
  assert.deepEqual(await f.cache.retryCleanup(), {
    removed: 0,
    remaining: 0,
    failed: 0,
  });
  assert.equal(f.cache.pendingCleanup(), 0);
  assert.equal((await fs.readdir(f.dir)).length, 4);
  await f.verify();
});

test("削除済みのプレビューは使用量から除くが、削除成功量に加算しない", async (t) => {
  const f = await fixture(t);
  const size = (await fs.stat(f.thumbnail)).size,
    total = f.cache.bytes;
  await fs.unlink(f.thumbnail);
  assert.equal((await f.cache.usage(f.a)).bytes, total - size);
  const result = await f.cache.cleanup(f.a, "cache");
  assert.equal(result.removed, f.unique - size);
  assert.equal(f.cache.bytes, total - f.unique);
  await f.verify();
});

test("中断後、同じ名前のファイルに置き換えられたものは再試行でも削除しない", async (t) => {
  const f = await fixture(t);
  const fault = t.mock.method(fs, "unlink", async () => {
    throw Error("busy");
  });
  assert.equal((await f.cache.cleanup(f.a, "session")).failed, 2);
  fault.mock.restore();
  await fs.writeFile(f.thumbnail, "different");
  const again = await f.reopen();
  const result = await again.retryCleanup();
  assert.equal(result.failed, 1);
  assert.equal(again.pendingCleanup(), 1);
  assert.equal(await fs.readFile(f.thumbnail, "utf8"), "different");
  await f.verify();
});

test("リンクと対象外ファイルは削除せず、リンクを解消するまで登録を保持", async (t) => {
  const f = await fixture(t);
  await fs.unlink(f.thumbnail);
  await fs.link(f.output, f.thumbnail);
  const extra = path.join(f.dir, "not-a-preview.jpg");
  await fs.writeFile(extra, "keep");
  assert.equal((await f.cache.usage(f.a)).unknown, 1);
  await assert.rejects(f.cache.cleanup(f.a, "session"), /link/);
  assert.equal(f.cat.photo(f.first.id).stars, 5);
  assert.equal((await f.cache.cleanup(f.a, "cache")).failed, 1);
  assert.equal((await fs.stat(f.thumbnail)).nlink, 2);
  assert.equal(await fs.readFile(extra, "utf8"), "keep");
  await f.verify();
});

test("生成中の書き込みを待って削除し、二重実行を拒否する", async (t) => {
  const f = await fixture(t);
  await f.cache.cleanup(f.a, "cache");
  const started = Promise.withResolvers<void>(),
    resume = Promise.withResolvers<void>();
  const write = fs.open;
  const fault = t.mock.method(
    fs,
    "open",
    async (...args: Parameters<typeof write>) => {
      if (String(args[0]).startsWith(f.thumbnail + ".")) {
        started.resolve();
        await resume.promise;
      }
      return write(...args);
    },
  );
  const get = f.cache.get(f.first.id);
  await started.promise;
  const clearing = f.cache.cleanup(f.a, "cache");
  await assert.rejects(f.cache.cleanup(f.b, "session"), /conflict/);
  assert.equal(await f.cache.get(f.first.id), "中断");
  resume.resolve();
  assert.equal(await get, "中断");
  const result = await clearing;
  fault.mock.restore();
  assert.equal(result.removed, 0);
  assert.equal(result.failed, 0);
  assert.equal(f.cache.cleaning, false);
  assert.equal(f.cache.pending.size, 0);
  assert.equal((await fs.readdir(f.dir)).length, 2);
  await f.verify();
});
