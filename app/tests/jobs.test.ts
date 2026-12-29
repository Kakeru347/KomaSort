import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { csv, prepare, execute } from "../desktop/jobs";
import { rating, writeSide } from "../desktop/xmp";
import { sha } from "../desktop/image";
import { stats } from "../src/stats";
import type { Photo } from "../src/model";
test("CSVと統計", () => {
  assert.equal(
    csv([["日本語", '"x\ny', "=SUM()", " @1"]]),
    '\ufeff"日本語","""x\ny","\'=SUM()","\' @1"\r\n',
  );
  const a = {
    id: "1",
    pair: "a",
    ext: "ARW",
    status: 1,
    mm: 30,
    dhash: "0".repeat(64),
  } as Photo;
  const b = {
    ...a,
    id: "2",
    status: 0,
    ext: "JPEG",
    dhash: "1" + "0".repeat(63),
  };
  assert.equal(stats([a, b], 0, 10, 1).total, 1);
  assert.equal(stats([a, b], 0, 10, 0).rated, 1);
});
test("検証コピー・予備失敗・再試行・同名・中断・XMP保全", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "ps-"));
  const [src, dest, backup] = ["src", "out", "backup"].map((d) =>
    path.join(base, d),
  );
  for (const dir of [src, dest, backup]) await fs.mkdir(dir);
  const file = path.join(src, "A.ARW");
  await fs.writeFile(file, "raw");
  const job = await prepare(src, [dest, backup], "test", "ingest", []);
  const ctl = new AbortController(),
    run = () => execute(job, () => {}, ctl.signal);
  await fs.rmdir(backup);
  assert.match((await run())[1], /失敗/);
  await fs.mkdir(backup);
  const logs = await run();
  assert.match(logs[0], /同一/);
  assert.match(logs[1], /検証完了/);
  await fs.writeFile(file, "other");
  assert.match((await run())[0], /失敗/);
  job.rename = true;
  assert.match((await run())[0], /_1/);
  ctl.abort();
  assert.match((await run())[0], /中断/);
  const xml = rating(undefined, 3).xml.replace(
    "xmp:Rating",
    'xmlns:crs="urn:foo" crs:Exposure="1" xmp:Rating',
  );
  const side = path.join(dest, "A.xmp");
  await fs.writeFile(side, xml);
  const newer = rating(xml, 5);
  assert.equal(newer.old, 3);
  assert.match(newer.xml, /crs:Exposure="1"/);
  const saved = await writeSide(side, sha(Buffer.from(xml)), newer.xml);
  assert.equal(saved.separate, true);
  assert.equal(rating(await fs.readFile(saved.file, "utf8")).old, 5);
  assert.equal(await fs.readFile(side, "utf8"), xml);
  assert.ok((await fs.readdir(dest)).some((n) => n.endsWith(".bak")));
  await assert.rejects(writeSide(side, sha(Buffer.from(newer.xml)), newer.xml));
  assert.equal(await fs.readFile(file, "utf8"), "other");
  await fs.rm(base, { recursive: true });
});
