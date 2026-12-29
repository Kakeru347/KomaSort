import { Catalog } from "../desktop/catalog";
import { Cache } from "../desktop/cache";
import sharp from "sharp";
import fs from "node:fs/promises";
import path from "node:path";
import type { Session } from "../src/model";
import assert from "node:assert/strict";
async function run() {
  await fs.mkdir(".local", { recursive: true });
  const base = await fs.mkdtemp(path.resolve(".local/load-"));
  const root = path.join(base, "synthetic");
  await fs.mkdir(root);
  const b = await sharp({
    create: { width: 640, height: 480, channels: 3, background: "#157582" },
  })
    .jpeg()
    .toBuffer();
  for (let i = 0; i < 5000; i++)
    await fs.writeFile(
      path.join(root, "撮影" + String(i).padStart(4, "0") + ".jpg"),
      Buffer.concat([b, Buffer.from(String(i))]),
    );
  const cat = new Catalog(path.join(base, "load.sqlite"));
  const sid = cat.save({ name: "負荷試験", deep: true, root } as Session).id;
  const cache = new Cache(path.join(base, "thumbs"), cat);
  await cache.init();
  let peak = 0,
    registered = 0,
    firstCommitMs = 0,
    first16Ms = 0;
  const t = performance.now();
  const { items } = await cat.scan(
    sid,
    (ev) => {
      peak = Math.max(peak, process.memoryUsage().rss);
      registered += ev.scan?.added.length ?? 0;
      if (registered && !firstCommitMs) firstCommitMs = performance.now() - t;
      if (registered >= 16 && !first16Ms) first16Ms = performance.now() - t;
    },
    new AbortController().signal,
    undefined,
    { token: "load", seed: cache.seed.bind(cache) },
  );
  const elapsed = performance.now() - t;
  assert.equal(registered, 5000);
  assert.equal(items.length, 5000);
  assert.equal(new Set(items.map((p) => p.rel)).size, 5000);
  assert.equal(cache.disk.size, 5000);
  assert(!cat.session(sid).partial);
  const thumbBytes = cache.bytes;
  const changes = [],
    switches = [];
  for (let i = 0; i < 100; i++) {
    const id = items[i].id;
    await cache.get(id, true);
    const start = performance.now();
    await cache.get(id, true);
    switches.push(performance.now() - start);
    const mark = performance.now();
    cat.change(sid, [{ id, value: { status: 1 } }]);
    changes.push(performance.now() - mark);
  }
  console.log({
    elapsed,
    firstCommitMs,
    first16Ms,
    registered,
    thumbBytes,
    bytes: cache.bytes,
    peak,
    changeMax: Math.max(...changes),
    switchMax: Math.max(...switches),
  });
  cat.settings.limit = 1;
  await cache.trim();
  assert.ok(cache.bytes <= 1048576);
  cat.db.close();
}
run();
