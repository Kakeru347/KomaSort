import { _electron as electron } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { sha } from "../desktop/image";
async function verify() {
  const dir = await fs.mkdtemp(path.resolve(".local/camera-test-"));
  const root = path.resolve(process.argv[2]);
  const hashes = async () => {
    const a = [];
    for (const f of (await fs.readdir(root)).filter((n) => /\.arw$/i.test(n)))
      a.push(sha(await fs.readFile(path.join(root, f))));
    return a;
  };
  const original = await hashes();
  const app = await electron.launch({
    executablePath: path.resolve(".local/test-install/KomaSort.exe"),
    args: ["--user-data-dir=" + dir],
  });
  try {
    const w = await app.firstWindow();
    w.setDefaultTimeout(60000);
    await app.evaluate(({ dialog }, d) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] });
    }, root);
    await w.getByRole("button", { name: "新規セッション" }).click();
    await w.locator(".dir").click();
    await w.getByRole("button", { name: "保存してスキャン" }).click();
    await w.locator(".grid img").nth(3).waitFor();
    await w.locator(".task").waitFor({ state: "hidden", timeout: 120000 });
    await w.keyboard.press("g");
    await w.locator(".viewport img").waitFor();
    await w.keyboard.press("a");
    await w.locator(".ratings .s1.marked").waitFor();
    for (let i = 0; i < 4; i++)
      await w.locator(".strip .pick").nth(i).click({ force: true });
    await w.keyboard.press("c");
    await w.locator(".frame img").nth(3).waitFor();
    await w.keyboard.press("Space");
    await w.keyboard.press("5");
    await w.keyboard.press("Control+z");
    await w.keyboard.press("Escape");
    await w.keyboard.press("ArrowRight");
    await w.locator(".viewport img").waitFor();
    const times = [];
    for (let i = 0; i < 5; i++) {
      await w.waitForTimeout(700);
      const prior = await w.locator(".viewport img").getAttribute("alt");
      const start = performance.now();
      await w.keyboard.press(i % 2 ? "ArrowRight" : "ArrowLeft");
      await w.waitForFunction((previous) => {
        const img = document.querySelector<HTMLImageElement>(".viewport img");
        return img?.complete && img.alt !== previous && img.naturalWidth > 0;
      }, prior);
      times.push(Math.round(performance.now() - start));
    }
    assert.deepEqual(await hashes(), original);
    console.log(
      "Verified ARW files",
      original.length,
      "switch times ms",
      times,
    );
  } finally {
    await app.close();
    if (
      path.dirname(dir) === path.resolve(".local") &&
      path.basename(dir).startsWith("camera-test-")
    )
      await fs.rm(dir, { recursive: true, maxRetries: 5 });
  }
}
verify().catch((e) => {
  console.error("Camera verification failed", e.name);
  process.exitCode = 1;
});
