import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { rating, writeSide } from "../desktop/xmp";
import { sha } from "../desktop/image";

for (const fallback of [false, true]) {
  test(
    `XMP 最終確認後の外部更新を保持する（Windows代替=${fallback}）`,
    { skip: fallback && process.platform !== "win32" },
    async (t) => {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ps-xmp-race-"));
      t.after(() => fs.rm(dir, { recursive: true, force: true }));
      const file = path.join(dir, "写真'$(test).xmp");
      const original = rating(undefined, 1).xml;
      const changed = rating(original, 4).xml;
      const proposed = rating(original, 5).xml;
      await fs.writeFile(file, original);
      await fs.writeFile(file + ".existing.bak", "existing backup");
      const link = fs.link;
      let injected = false;
      t.mock.method(fs, "link", async (source: string, target: string) => {
        if (target.endsWith(".xmp")) {
          injected = true;
          // The last comparison has finished; another application now saves.
          await fs.writeFile(file, changed);
        }
        if (fallback)
          throw Object.assign(Error("unsupported"), { code: "ENOTSUP" });
        return link(source, target);
      });
      const saved = await writeSide(file, sha(Buffer.from(original)), proposed);
      assert.equal(injected, true);
      assert.equal(saved.separate, true);
      assert.notEqual(saved.file, file);
      assert.equal(await fs.readFile(file, "utf8"), changed);
      assert.equal(await fs.readFile(saved.file, "utf8"), proposed);
      assert.equal(
        await fs.readFile(file + ".existing.bak", "utf8"),
        "existing backup",
      );
      const names = await fs.readdir(dir);
      const backup = names.find(
        (n) => n.endsWith(".bak") && !n.endsWith("existing.bak"),
      );
      assert.ok(backup);
      assert.equal(await fs.readFile(path.join(dir, backup), "utf8"), original);
      assert.ok(!names.some((n) => n.endsWith(".tmp")));
    },
  );

  test(
    `新規XMPの確定直前の同名競合を上書きしない（Windows代替=${fallback}）`,
    { skip: fallback && process.platform !== "win32" },
    async (t) => {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ps-xmp-new-"));
      t.after(() => fs.rm(dir, { recursive: true, force: true }));
      const file = path.join(dir, "new.xmp");
      const rival = rating(undefined, 2).xml;
      const link = fs.link;
      t.mock.method(fs, "link", async (source: string, target: string) => {
        await fs.writeFile(target, rival, { flag: "wx" });
        if (fallback)
          throw Object.assign(Error("unsupported"), { code: "ENOTSUP" });
        return link(source, target);
      });
      await assert.rejects(writeSide(file, "", rating(undefined, 5).xml));
      assert.equal(await fs.readFile(file, "utf8"), rival);
      assert.deepEqual(await fs.readdir(dir), ["new.xmp"]);
    },
  );
}

test("XMPバックアップ名の競合・出力確定失敗で他者ファイルを削除しない", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ps-xmp-backup-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, "existing.xmp");
  const original = rating(undefined, 1).xml;
  await fs.writeFile(file, original);
  const link = fs.link;
  const mock = t.mock.method(
    fs,
    "link",
    async (source: string, target: string) => {
      await fs.writeFile(target, "rival backup", { flag: "wx" });
      return link(source, target);
    },
  );
  await assert.rejects(
    writeSide(file, sha(Buffer.from(original)), rating(original, 5).xml),
  );
  mock.mock.restore();
  const rival = (await fs.readdir(dir)).find((n) => n.endsWith(".bak"));
  assert.ok(rival);
  assert.equal(
    await fs.readFile(path.join(dir, rival), "utf8"),
    "rival backup",
  );
  t.mock.method(fs, "link", async (source: string, target: string) => {
    if (target.endsWith(".xmp"))
      throw Object.assign(Error("failure"), { code: "EIO" });
    return link(source, target);
  });
  await assert.rejects(
    writeSide(file, sha(Buffer.from(original)), rating(original, 5).xml),
  );
  assert.equal(await fs.readFile(file, "utf8"), original);
  const names = await fs.readdir(dir);
  assert.equal(names.filter((n) => n.endsWith(".xmp")).length, 1);
  assert.ok(!names.some((n) => n.endsWith(".tmp")));
});
