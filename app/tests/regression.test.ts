import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Catalog } from "../desktop/catalog";
import { execute, prepare } from "../desktop/jobs";
import { walk, reason } from "../desktop/files";
import { initialRating, groups, type Photo, type Session } from "../src/model";
import { matches, stats } from "../src/stats";
import { chart } from "../desktop/chart";
import { rating } from "../desktop/xmp";
import { spawnSync } from "node:child_process";

test("グループの移動・結合・分離・代表と手動保護、星と絞込", () => {
  const c = new Catalog(":memory:");
  const sid = c.save({ name: "group" } as Session).id;
  const items = [0, 1, 4, 5].map(
    (i) =>
      ({
        ...initialRating,
        id: "p" + i,
        rel: String(i),
        name: "撮影" + i + ".jpg",
        sid,
        ext: "JPEG",
        time: "2026-12-19T15:00:0" + i + ".123",
      }) as Photo,
  );
  groups(items);
  c.put(items);
  assert.notEqual(items[0].group, items[2].group);
  c.group(sid, ["p0", "p4"], "merge");
  const all = c.photos(sid);
  assert.equal(new Set(all.map((p) => p.group)).size, 1);
  c.group(sid, ["p4"], "rep");
  c.group(sid, ["p5"], "split");
  c.group(sid, [], "reset");
  assert.equal(c.photo("p5").group, undefined);
  assert.equal(c.photo("p4").rep, true);
  c.group(sid, ["p0", "p5"], "group");
  assert.equal(c.photo("p5").group, c.photo("p0").group);
  c.group(sid, ["p0", "p1"], "link");
  assert.equal(c.photo("p0").link, c.photo("p1").link);
  c.change(sid, [
    { id: "p0", value: { stars: 5, color: "赤", note: "note" } },
    { id: "p1", value: { status: 1 } },
  ]);
  assert.ok(
    matches(
      c.photo("p0"),
      "note",
      0,
      5,
      "JPEG",
      "2026-12-18",
      "2026-12-19",
      "赤",
      "",
    ),
  );
  c.undo(sid);
  assert.equal(c.photo("p0").stars, 0);
  assert.equal(c.photo("p1").status, 0);
  c.db.close();
});
test("容量不足とアクセス拒否の例外を注入し、コピー元を保全", async (t) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "ps-")),
    root = path.join(tmp, "src"),
    dir = path.join(tmp, "out");
  for (const d of [root, dir]) await fs.mkdir(d);
  const file = path.join(root, "one.jpg");
  await fs.writeFile(file, "intact");
  const plan = await prepare(root, [dir], "", "ingest", []);
  const original = fs.open;
  const mock = t.mock.method(fs, "open", async (f: string, flags: string) => {
    if (flags === "wx") throw Object.assign(Error(), { code: "ENOSPC" });
    return original(f, flags);
  });
  const logs = await execute(plan, () => {}, new AbortController().signal);
  assert.match(logs[0], /失敗 空き容量不足/);
  mock.mock.restore();
  assert.deepEqual(await fs.readdir(dir), []);
  assert.equal(await fs.readFile(file, "utf8"), "intact");
  const denied = Object.assign(Error(), { code: "EACCES" });
  assert.equal(reason(denied), "アクセス拒否");
  const m = t.mock.method(fs, "readdir", async () => {
    throw denied;
  });
  await assert.rejects(walk(root, true), /offline/);
  m.mock.restore();
  await fs.rm(tmp, { recursive: true });
});
test("破損・未知スキーマを初期化しない", async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "ps-"));
  for (const type of ["bad", "future"]) {
    const f = path.join(tmp, type);
    if (type === "bad") await fs.writeFile(f, "corrupt");
    else {
      const db = new DatabaseSync(f);
      db.exec("PRAGMA user_version=999");
      db.close();
    }
    const before = await fs.readFile(f);
    const p = spawnSync(process.execPath, [
      "--import",
      "tsx",
      "-e",
      "const {Catalog}=require('./desktop/catalog.ts');try{new Catalog(process.argv[1])}catch{process.exit(9)}",
      f,
    ]);
    assert.equal(p.status, 9);
    assert.deepEqual(before, await fs.readFile(f));
  }
  await fs.rm(tmp, { recursive: true });
});
test("向き・不明値・採用母数・SVGのエスケープ・XMP競合", () => {
  const items = [
    { id: "a", width: 2, height: 4, status: 1 },
    { id: "b", width: 2, height: 4, status: 3 },
    { id: "c", status: 0 },
  ] as Photo[];
  const r = stats(items, 6, 10, 0);
  assert.equal(r.rated, 2);
  assert.equal(r.accepted, 1);
  assert.equal(r.total, 3);
  assert.equal(r.rows.find((row) => row.key === "不明")?.n, 1);
  assert.equal(r.rows.find((row) => row.key === "縦位置")?.n, 2);
  const svg = chart(
    [{ ...r, name: "<script>", condition: "A & B" }],
    "向き",
    "ファイル",
  );
  assert.ok(!svg.includes("<script>"));
  assert.match(svg, /A &amp; B/);
  assert.throws(() => rating("<!DOCTYPE foo><foo/>"));
  const x = rating(undefined, 4).xml;
  assert.throws(() =>
    rating(x.replace("/>", "><xmp:Rating>0</xmp:Rating></rdf:Description>")),
  );
});
