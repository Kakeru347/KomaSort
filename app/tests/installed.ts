import { _electron as electron } from "playwright";
import path from "node:path";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
async function run() {
  const executablePath = path.resolve(
    process.argv[2] || "release/win-unpacked/KomaSort.exe",
  );
  const dir = path.resolve(".local/packtest");
  await fs.mkdir(dir, { recursive: true });
  const app = await electron.launch({
    executablePath,
    args: ["--user-data-dir=" + dir],
    timeout: 20000,
  });
  try {
    const w = await app.firstWindow({ timeout: 12000 });
    await w
      .getByText("撮影セッション", { exact: true })
      .waitFor({ timeout: 6000 });
    const root = path.resolve(".local/samples");
    await app.evaluate(({ dialog }, p) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] });
    }, root);
    await w.getByRole("button", { name: "新規セッション" }).click();
    await w.locator(".dir").click();
    await w.getByRole("button", { name: "保存してスキャン" }).click();
    await w.locator(".grid img").nth(2).waitFor({ timeout: 20000 });
    assert.equal(await w.locator(".grid img").count(), 3);
    console.log(
      "Packaged binary RAW pass",
      await app.evaluate(({ app }) => app.isPackaged),
    );
  } finally {
    await app.close();
  }
}
run();
