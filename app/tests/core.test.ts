import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { Catalog } from "../desktop/catalog";
import { Cache } from "../desktop/cache";
import { sha, inspect, render } from "../desktop/image";
import { groups, initialRating, type Session, type Photo } from "../src/model";
import { safe } from "../desktop/files";
export const jpeg = () =>
  sharp({ create: { width: 50, height: 20, channels: 3, background: "red" } })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
test("回転、RAW、破損、キャッシュ、評価、再起動、変更保護、削除", async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "ps-")),
    root = path.join(tmp, "写真");
  await fs.mkdir(root);
  const file = path.join(root, "写真.jpg"),
    b = await jpeg();
  await fs.writeFile(file, b);
  await fs.writeFile(
    path.join(root, "写真.arw"),
    Buffer.concat([Buffer.alloc(20), await sharp(b).jpeg().toBuffer()]),
  );
  await fs.writeFile(path.join(root, "broken.jpg"), "no");
  const db = path.join(tmp, "test.sqlite");
  let c = new Catalog(db);
  const sid = c.save({ name: "試験", deep: true, root } as Session).id;
  const scan = () => c.scan(sid, () => {}, new AbortController().signal);
  await scan();
  const { items } = await scan();
  assert.equal(items.length, 3);
  assert.ok(items.find((p) => p.error));
  const a = items.find((p) => p.ext === "ARW")!,
    p = items.find((p) => p.name === "写真.jpg")!;
  assert.equal(p.pair, a.pair);
  assert.ok(a.kind);
  assert.equal(p.width, 20);
  assert.equal((await sharp(await render(b, p.ext, 6)).metadata()).width, 20);
  const cache = new Cache(path.join(tmp, "cache"), c);
  await cache.init();
  assert.match(await cache.get(p.id), /^data:/);
  await cache.trim(true);
  assert.equal(cache.bytes, 0);
  c.change(sid, [
    { id: p.id, value: { status: 1 } },
    { id: a.id, value: { status: 2 } },
  ]);
  c.change(sid, [{ id: p.id, value: { stars: 4 } }]);
  c.db.close();
  c = new Catalog(db);
  assert.equal(c.photo(p.id).stars, 4);
  c.undo(sid);
  assert.equal(c.photo(p.id).status, 1);
  c.undo(sid);
  assert.equal(c.photo(a.id).status, 0);
  assert.equal(sha(await fs.readFile(file)), sha(b));
  await fs.writeFile(file, "changed");
  await scan();
  assert.ok(c.photo(p.id).issue);
  await fs.unlink(file);
  await scan();
  assert.ok(c.photo(p.id).issue);
  await fs.writeFile(file, b);
  await scan();
  assert.ok(!c.photo(p.id).issue);
  c.remove(sid);
  assert.equal(c.photos(sid).length, 0);
  assert.equal(sha(await fs.readFile(file)), sha(b));
  assert.throws(() => safe(root, "../evil"));
  await assert.rejects(inspect(b, "HEIC"));
  c.db.close();
  await fs.rm(tmp, { recursive: true });
});
test("時刻と手動グループ", () => {
  const list = [0, 1, 3, 4, 5].map(
    (n) =>
      ({
        ...initialRating,
        id: String(n),
        rel: String(n),
        time: n === 5 ? undefined : "2026-10-10T10:10:0" + n + ".111",
        manual: n === 4,
      }) as Photo,
  );
  groups(list);
  assert.ok(list[0].group);
  assert.equal(list[0].group, list[1].group);
  assert.ok(list.slice(2).every((p) => !p.group));
});
