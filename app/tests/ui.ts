import { _electron as electron } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import sharp from "sharp";
import { sha } from "../desktop/image";
import { Catalog } from "../desktop/catalog";
const base = path.resolve(".local/ui-" + Date.now());
const src = path.join(base, "写真"),
  out = path.join(base, "export");
async function run() {
  await fs.mkdir(src, { recursive: true });
  await fs.mkdir(out);
  const files = Array.from({ length: 10 }, (_, i) =>
    path.join(src, "試験" + i + ".jpg"),
  );
  for (const [i, f] of files.entries())
    await sharp({
      create: {
        width: i % 2 ? 400 : 900,
        height: 600,
        channels: 3,
        background: ["#ad6144", "#5b89ad", "#795485", "#497865"][i % 4],
      },
    })
      .jpeg()
      .toFile(f);
  const hashes = () =>
    Promise.all(files.map(async (f) => sha(await fs.readFile(f))));
  const before = await hashes();
  const app = await electron.launch({
    args: [".", "--force-device-scale-factor=" + (process.env.DPI || "1")],
    env: { ...process.env, KOMASORT_TEST: path.join(base, "profile") },
  });
  try {
    const w = await app.firstWindow();
    w.setDefaultTimeout(8000);
    const errors: string[] = [];
    w.on("pageerror", (e) => errors.push(e.message));
    w.on("console", (e) => {
      if (e.type() === "error") console.log(e.text().slice(0, 160));
    });
    w.on("request", (req) => {
      if (/^https?:/.test(req.url())) errors.push("network");
    });
    await app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [dir],
      });
      dialog.showMessageBox = async () => ({
        response: 1,
        checkboxChecked: false,
      });
    }, src);
    const click = (name: string) =>
      w.getByRole("button", { name, exact: true }).first().click();
    const key = (k: string) => w.keyboard.press(k);
    await w.getByText("撮影セッション").waitFor();
    // Disable automatic movement so successive ratings address the same photo.
    await w.getByTitle("設定", { exact: true }).click();
    assert.equal(await w.getByLabel("評価後に次へ移動").isChecked(), true);
    await w.getByLabel("評価後に次へ移動").uncheck();
    await click("設定を保存");
    await w.screenshot({ path: ".local/start.png" });
    await click("フォルダーを選択");
    await click("保存してスキャン");
    await w.locator(".grid img").first().waitFor();
    await w.locator(".task").waitFor({ state: "hidden" });
    await key("a");
    await key("5");
    await w.locator(".info .s1.marked").waitFor();
    await key("Control+z");
    // Simulate a disconnected source without moving a photo. Only the
    // synthetic originals are affected, never the cache or user directories.
    await app.evaluate((_, dir) => {
      const io = process.getBuiltinModule("fs/promises");
      if (!io) throw Error("fs/promises not available");
      const open = io.open;
      Object.assign(globalThis, { savedOpen: open });
      io.open = async (file, ...args) => {
        if (String(file).startsWith(dir)) throw Error("offline");
        return open(file, ...args);
      };
    }, src);
    await key("g");
    await w
      .locator(".viewport .placeholder")
      .filter({ hasText: /.+/ })
      .waitFor();
    const selected = await w.locator(".strip .active").first().innerText();
    await app.evaluate(() => {
      const io = process.getBuiltinModule("fs/promises");
      if (!io) throw Error("fs/promises not available");
      io.open = (
        globalThis as typeof globalThis & { savedOpen: typeof io.open }
      ).savedOpen;
    });
    await w.locator('[title="再スキャン"]').click();
    await w.locator(".viewport img").waitFor();
    assert.equal(
      await w.locator(".strip .active").first().innerText(),
      selected,
    );
    await w.locator(".info .s1.marked").waitFor();
    console.log("Offline preview recovered with selection and rating intact");
    await key("ArrowRight");
    await w.locator(".viewport img").waitFor();
    await key("Space");
    await w.getByText(/100%/).waitFor();
    await key("g");
    for (const i of [0, 1, 2, 3]) await click("選択 試験" + i + ".jpg");
    assert.equal(
      await w.locator('.grid .pick[aria-pressed="true"]').count(),
      4,
    );
    assert.equal(
      await w.locator('.strip .pick[aria-pressed="true"]').count(),
      4,
    );
    await key("c");
    await w.locator(".frame img").nth(3).waitFor();
    await key("Space");
    await key("s");
    await w.locator(".info .s2.marked").waitFor();
    assert.equal(await w.getByText(/100%/).count(), 4);
    await w.screenshot({ path: ".local/compare.png" });
    await key("Escape");
    await key("Escape");
    await key("g");
    await w.locator(".grid").waitFor();
    const search = w.getByPlaceholder("ファイル名・タグ・メモ");
    await search.fill("試験3");
    await key("d");
    assert.equal(await search.inputValue(), "試験3d");
    await search.fill("試験3");
    assert.equal(await w.locator(".grid .tile").count(), 1);
    await search.fill("");
    await w.screenshot({ path: ".local/grid.png" });
    await app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [dir],
      });
    }, out);
    await click("出力");
    assert.equal(await w.locator(".modal select").nth(1).inputValue(), "copy");
    await w.locator(".modal select").nth(1).selectOption("csv");
    await w.locator(".modal select").first().selectOption({ label: "全件" });
    await w.locator(".modal .dir").click();
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({
        response: 0,
        checkboxChecked: false,
      });
    });
    await click("内容を確認");
    assert.deepEqual(await fs.readdir(out), []);
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({
        response: 1,
        checkboxChecked: false,
      });
    });
    await click("内容を確認");
    await w.getByText("出力しました", { exact: true }).waitFor();
    assert.equal(
      (await fs.readFile(path.join(out, "KomaSort.csv"), "utf8"))
        .trim()
        .split("\r\n").length,
      11,
    );
    const exportFile = path.join(out, "KomaSort.csv");
    const preserved = await fs.readFile(exportFile);
    await click("内容を確認");
    await w.getByText("同名あり", { exact: true }).waitFor();
    assert.deepEqual(await fs.readFile(exportFile), preserved);
    await w.locator(".modal select").nth(1).selectOption("list");
    await click("内容を確認");
    await w.waitForTimeout(200);
    const names = (await fs.readFile(path.join(out, "KomaSort.txt"), "utf8"))
      .trim()
      .split("\r\n");
    assert.equal(names.length, 10);
    assert.ok(!path.isAbsolute(names[0]));
    await w.locator(".modal input[type=checkbox]").check();
    await w.locator(".modal input:not([type=checkbox])").fill("Absolute");
    await click("内容を確認");
    await w.waitForTimeout(200);
    const absolute = (await fs.readFile(path.join(out, "Absolute.txt"), "utf8"))
      .trim()
      .split("\r\n");
    assert.equal(absolute[0], files[0]);
    await key("Escape");
    await w.locator('[title="分析"]').click();
    await w.locator(".bars").first().waitFor();
    await click("グラフを出力（SVG）");
    await w.getByText("グラフを出力しました").waitFor();
    assert.ok((await fs.readdir(out)).some((n) => n.endsWith(".svg")));
    // Exercise the real main-process job-log wiring, including skipped/failed
    // outputs. All inputs and the catalog belong to this isolated synthetic run.
    const ingest = async () =>
      w.evaluate(
        async ({ root, dest }) => {
          const plan = await window.komasort.call("plan", {
            action: "ingest",
            root,
            dest: [dest],
            sub: "",
            ids: [],
          });
          if (plan.error) throw Error(plan.error);
          return window.komasort.call("execute");
        },
        { root: src, dest: out },
      );
    assert.equal((await ingest()).error, undefined);
    assert.equal((await ingest()).error, undefined);
    await fs.writeFile(
      path.join(out, path.basename(files[0])),
      "concurrent synthetic output",
    );
    assert.match(JSON.stringify((await ingest()).data), /失敗/);
    assert.deepEqual(await hashes(), before);
    assert.deepEqual(errors, []);
    console.log(
      "UI pass",
      await w.evaluate(() => [
        window.innerWidth,
        window.innerHeight,
        window.devicePixelRatio,
      ]),
    );
  } finally {
    await app.close();
  }
  const c = new Catalog(path.join(base, "profile", "catalog.sqlite"));
  const jobRows = c.db.prepare("SELECT action,result FROM jobs").all();
  assert.ok(jobRows.some((row) => JSON.parse(row.result as string).failed > 0));
  assert.ok(
    jobRows.some((row) => JSON.parse(row.result as string).skipped > 0),
  );
  for (const row of jobRows) {
    const result = JSON.parse(row.result as string);
    assert.deepEqual(
      Object.keys(result).sort(),
      [
        "version",
        "items",
        "destinations",
        "excluded",
        "completed",
        "skipped",
        "failed",
        "cancelled",
      ].sort(),
    );
    assert.ok(
      Object.values(result).every((value) => typeof value === "number"),
    );
  }
  assert.ok(!JSON.stringify(jobRows).includes(base));
  assert.ok(!JSON.stringify(jobRows).includes("試験"));
  assert.equal(
    c.photos(c.list()[0].id).filter((p) => p.status === 2).length,
    1,
  );
  c.db.close();
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
