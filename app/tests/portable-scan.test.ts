import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs/promises";
import { walk } from "../desktop/files";
import { Catalog } from "../desktop/catalog";
import { prepare } from "../desktop/jobs";
import type { Session } from "../src/model";
import sharp from "sharp";

test("scans and ingest do not import generated previews below the selected drive", async () => {
  await fs.mkdir(".local", { recursive: true });
  const tmp = await fs.mkdtemp(path.resolve(".local/drive-"));
  const root = path.join(tmp, "source"),
    dest = path.join(tmp, "out");
  const storage = path.join(root, "apps", "KomaSortData");
  const previews = path.join(storage, "previews");
  await fs.mkdir(previews, { recursive: true });
  await fs.mkdir(dest);
  const jpg = await sharp({
    create: { width: 100, height: 100, channels: 3, background: "teal" },
  })
    .jpeg()
    .toBuffer();
  await fs.writeFile(path.join(root, "photo.jpg"), jpg);
  await fs.writeFile(path.join(previews, "cached.jpg"), jpg);
  const cat = new Catalog(path.join(storage, "catalog.sqlite"), storage);
  try {
    const { id } = cat.save({ name: "test", deep: true, root } as Session);
    const { items } = await cat.scan(
      id,
      () => {},
      new AbortController().signal,
    );
    assert.deepEqual(
      items.map((p) => p.rel),
      ["photo.jpg"],
    );
    const job = await prepare(
      root,
      [dest],
      "",
      "ingest",
      [],
      false,
      2048,
      85,
      storage,
    );
    assert.equal(job.files.length, 1);
    await assert.rejects(walk(previews, true, storage), /path/);
    await assert.rejects(walk(storage, true, storage), /path/);
  } finally {
    cat.db.close();
  }
});
