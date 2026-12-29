import { _electron as electron } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import assert from "node:assert/strict";
const root = path.resolve(".local/panels-" + Date.now());
const records: unknown[] = [];
async function run() {
  const source = path.join(root, "合成");
  await fs.mkdir(source, { recursive: true });
  for (let i = 0; i < 4; i++)
    await sharp({
      create: { width: 600, height: 400, channels: 3, background: "#456789" },
    })
      .jpeg()
      .toFile(path.join(source, `${i}.jpg`));
  const app = await electron.launch({
    args: ["."],
    env: { ...process.env, KOMASORT_TEST: path.join(root, "profile") },
  });
  try {
    const page = await app.firstWindow();
    await app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [dir],
      });
    }, source);
    await page
      .getByRole("button", { name: "フォルダーを選択", exact: true })
      .click();
    await page
      .getByRole("button", { name: "保存してスキャン", exact: true })
      .click();
    await page.locator(".grid img").first().waitFor();
    await page.locator(".task").waitFor({ state: "hidden" });
    await page.locator(".toast").waitFor({ state: "hidden" });
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setContentSize(800, 860),
    );
    await page.waitForTimeout(200);
    async function observe(label: string) {
      const value = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement;
        const box = el.getBoundingClientRect();
        const hit = document.elementFromPoint(
          box.x + box.width / 2,
          box.y + box.height / 2,
        );
        return {
          width: innerWidth,
          target: el.outerHTML.slice(0, 220),
          panel: el.closest("aside")?.id,
          x: box.x,
          y: box.y,
          visible: !!hit && (el.contains(hit) || hit.contains(el)),
          open: Array.from(document.querySelectorAll(".workspace aside")).map(
            (p) => p.id,
          ),
        };
      });
      records.push({ label, ...value });
      return value;
    }
    for (const id of ["filters", "photo-info"]) {
      const toggle = page.locator(`[aria-controls="${id}"]`);
      for (const key of ["Tab", "Shift+Tab"]) {
        if (await page.locator(`#${id}`).count()) await toggle.click();
        await toggle.click();
        const start = await observe(`${id} open ${key}`);
        if (!process.env.REPRO) assert.equal(start.panel, id);
        for (let i = 0; i < 18; i++) {
          await page.keyboard.press(key);
          const result = await observe(`${id} ${key} ${i}`);
          if (!process.env.REPRO) assert.equal(result.visible, true);
        }
        if (await page.locator(`#${id}`).count()) await toggle.click();
      }
      if (!(await page.locator(`#${id}`).count())) await toggle.click();
      // Real pointer sequence from inside the panel to its own toolbar toggle.
      await page
        .locator(`#${id}`)
        .getByRole("button", {
          name: id === "filters" ? "リセット" : "星1",
          exact: true,
        })
        .click();
      await toggle.click();
      const closed = await observe(`${id} same toggle click`);
      if (!process.env.REPRO) {
        assert.ok(!closed.open.includes(id));
        assert.equal(
          await toggle.evaluate((el) => el === document.activeElement),
          true,
        );
      }
    }
    if (!process.env.REPRO) {
      await page.locator('[aria-controls="filters"]').click();
      await page.locator('[aria-controls="photo-info"]').click();
      assert.equal(await page.locator("#filters").count(), 0);
      assert.equal((await observe("switch left to right")).panel, "photo-info");
      await page.getByTitle("写真情報を閉じる", { exact: true }).click();
      assert.equal((await observe("inside close right")).open.length, 0);
      await page.locator('[aria-controls="filters"]').click();
      await page
        .getByRole("button", { name: "絞り込みを閉じる", exact: true })
        .click();
      assert.equal((await observe("inside close left")).open.length, 0);
    }
    await page.screenshot({ path: path.join(root, "panels.png") });
  } finally {
    await fs.writeFile(
      path.join(root, "records.json"),
      JSON.stringify(records, null, 2),
    );
    await app.close();
    console.log(root);
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
