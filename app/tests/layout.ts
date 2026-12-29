import { _electron as electron, type Page } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const evidence = path.resolve(".local/astryx-evidence", String(Date.now()));
const source = path.join(evidence, "合成写真のみ");
const observations: unknown[] = [];
let capture: () => Promise<string>;
async function run() {
  await fs.mkdir(source, { recursive: true });
  for (let i = 0; i < 6; i++) {
    const svg = `<svg width="960" height="640"><rect width="960" height="640" fill="${["#253f54", "#405a48", "#684e3c"][i % 3]}"/><circle cx="480" cy="300" r="160" fill="#d9b579"/><path d="M0 640L300 240L600 640Z" fill="#849fa5"/><text x="48" y="80" font-size="40" fill="white">SYNTHETIC ${i + 1}</text></svg>`;
    await sharp(Buffer.from(svg))
      .jpeg()
      .toFile(path.join(source, `検証写真_${i}.jpg`));
  }
  for (const dpi of [1, 1.25, 1.5]) {
    const profile = path.join(evidence, `profile-${dpi}`);
    const launch = () =>
      electron.launch({
        args: [".", `--force-device-scale-factor=${dpi}`],
        env: { ...process.env, KOMASORT_TEST: profile },
      });
    const app = await launch();
    capture = () =>
      app.evaluate(async ({ BrowserWindow }) =>
        (
          await BrowserWindow.getAllWindows()[0].webContents.capturePage()
        ).toDataURL(),
      );
    try {
      const page = await app.firstWindow();
      page.setDefaultTimeout(10000);
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      assert.equal(
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].isVisible(),
        ),
        false,
      );
      await page.getByText("撮影セッション", { exact: true }).first().waitFor();
      assert.equal(
        await page.locator("html").getAttribute("data-layout"),
        "astryx",
      );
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
      for (const theme of ["dark", "light"]) {
        await page.getByTitle("設定", { exact: true }).click();
        await page.getByLabel("テーマ", { exact: true }).selectOption(theme);
        await page
          .getByRole("button", { name: "設定を保存", exact: true })
          .click();
        await page.getByRole("dialog").waitFor({ state: "hidden" });
        assert.equal(
          await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource),
          theme,
        );
        for (const width of [1440, 800]) {
          await app.evaluate(
            ({ BrowserWindow }, width) =>
              BrowserWindow.getAllWindows()[0].setContentSize(width, 860),
            width,
          );
          await page.waitForTimeout(150);
          if (width === 1440) {
            for (const title of ["フィルター", "写真情報"]) {
              const toggle = page.getByTitle(title, { exact: true });
              if ((await toggle.getAttribute("aria-expanded")) === "false")
                await toggle.click();
            }
          } else {
            assert.equal(await page.locator(".workspace aside").count(), 0);
            const center = await page.locator(".center").boundingBox();
            assert.ok(
              center && center.width >= 790,
              "narrow photo area keeps full width",
            );
          }
          await inspect(page, `${dpi}-${theme}-${width}-grid`);
          if (width === 800) {
            await page.getByTitle("フィルター", { exact: true }).click();
            await page
              .getByRole("button", { name: "採用 0", exact: true })
              .click();
            await page.getByText("条件に一致する写真がありません").waitFor();
            await page
              .getByRole("button", { name: "リセット", exact: true })
              .click();
            await page.getByTitle("写真情報", { exact: true }).click();
            assert.equal(await page.locator("#filters").count(), 0);
            await inspect(page, `${dpi}-${theme}-${width}-info`);
            await page.getByTitle("写真情報を閉じる", { exact: true }).click();
          }
          await page.getByRole("button", { name: "単体", exact: true }).click();
          await page.locator(".viewport img").waitFor();
          await inspect(page, `${dpi}-${theme}-${width}-preview`);
          await page.getByRole("button", { name: "一覧", exact: true }).click();
          if (width === 800) {
            for (let i = 0; i < 4; i++)
              await page
                .locator(".grid")
                .getByRole("button", {
                  name: `選択 検証写真_${i}.jpg`,
                  exact: true,
                })
                .click();
            assert.equal(
              await page.locator('.strip .pick[aria-pressed="true"]').count(),
              4,
            );
            await page
              .getByRole("button", { name: "比較", exact: true })
              .click();
            await page.locator(".frame img").nth(3).waitFor();
            // Keep four selected photos and comparison active while exercising
            // both panel exits and the responsive boundary in both directions.
            for (const id of ["filters", "photo-info"]) {
              const toggle = page.locator(`[aria-controls="${id}"]`);
              for (const direction of ["Tab", "Shift+Tab"]) {
                await toggle.click();
                const controls = page
                  .locator(`#${id}`)
                  .locator(
                    "button:enabled, input:enabled, select:enabled, summary",
                  )
                  .filter({ visible: true });
                await (
                  direction === "Tab" ? controls.last() : controls.first()
                ).focus();
                await page.keyboard.press(direction);
                await page.locator(`#${id}`).waitFor({ state: "detached" });
                assert.ok(
                  await page.evaluate(
                    () => document.activeElement !== document.body,
                  ),
                );
              }
              await app.evaluate(({ BrowserWindow }) =>
                BrowserWindow.getAllWindows()[0].setContentSize(1001, 860),
              );
              await toggle.click();
              await page
                .locator(`#${id} button`)
                .filter({ visible: true })
                .first()
                .focus();
              await app.evaluate(({ BrowserWindow }) =>
                BrowserWindow.getAllWindows()[0].setContentSize(1000, 860),
              );
              await page.locator(`#${id}`).waitFor({ state: "detached" });
              assert.equal(
                await toggle.evaluate((el) => el === document.activeElement),
                true,
              );
              await app.evaluate(({ BrowserWindow }) =>
                BrowserWindow.getAllWindows()[0].setContentSize(1001, 860),
              );
              await toggle.click();
              await page.getByLabel("写真を検索").focus();
              await app.evaluate(({ BrowserWindow }) =>
                BrowserWindow.getAllWindows()[0].setContentSize(800, 860),
              );
              await page.locator(`#${id}`).waitFor({ state: "detached" });
              assert.equal(
                await page
                  .getByLabel("写真を検索")
                  .evaluate((el) => el === document.activeElement),
                true,
              );
              assert.equal(
                await page.locator('.strip .pick[aria-pressed="true"]').count(),
                4,
              );
              assert.equal(await page.locator(".frame img").count(), 4);
            }
            await inspect(page, `${dpi}-${theme}-${width}-compare`);
            await page
              .getByRole("button", { name: "一覧", exact: true })
              .click();
            await page
              .getByRole("button", { name: "4 枚選択", exact: true })
              .click();
          }
        }
        await page.getByTitle("設定", { exact: true }).click();
        const modal = page.getByRole("dialog");
        await modal
          .getByRole("button", { name: "閉じる", exact: true })
          .focus();
        await page.keyboard.press("Shift+Tab");
        assert.equal(
          await page.evaluate(() => document.activeElement?.textContent),
          "設定を保存",
        );
        await page.keyboard.press("Tab");
        assert.equal(
          await page.evaluate(() =>
            document.activeElement?.getAttribute("aria-label"),
          ),
          "閉じる",
        );
        await inspect(page, `${dpi}-${theme}-settings`);
        await page.keyboard.press("Escape");
      }
      // Browser text zoom reproduces restricted CSS space without moving a visible window.
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(1.25),
      );
      await page.waitForFunction(() => innerWidth <= 640);
      await page.getByTitle("設定", { exact: true }).click();
      await inspect(page, `${dpi}-text125-settings`);
      assert.equal(await page.getByLabel("レイアウト", {exact:true}).count(),0);
      await page
        .getByRole("button", { name: "設定を保存", exact: true })
        .click();
      await page.waitForFunction(
        () => document.documentElement.dataset.layout === "astryx",
      );
      assert.equal(
        await page.locator("html").getAttribute("data-layout"),
        "astryx",
      );
      assert.deepEqual(errors, []);
    } finally {
      await app.close();
    }
    const restarted = await launch();
    try {
      const page = await restarted.firstWindow();
      await page.waitForFunction(
        () => document.documentElement.dataset.layout === "astryx",
      );
      await page.getByTitle("設定", { exact: true }).click();
      assert.equal(await page.getByLabel("レイアウト", {exact:true}).count(),0);
      assert.equal(
        await page.getByLabel("テーマ", { exact: true }).inputValue(),
        "light",
      );
      assert.equal(await page.getByLabel("レイアウト", {exact:true}).count(),0);
      await page
        .getByRole("button", { name: "設定を保存", exact: true })
        .click();
    } finally {
      await restarted.close();
    }
  }
  await fs.writeFile(
    path.join(evidence, "observations.json"),
    JSON.stringify(observations, null, 2),
  );
  console.log(
    "Astryx layout pass: 100/125/150% DPI, dark/light, 1440/800, zoom, modal focus, persisted explicit settings",
    evidence,
  );
}
async function inspect(page: Page, name: string) {
  if (await page.locator(".grid .tile").count()) {
    await page.waitForFunction(
      () =>
        (document.querySelector(".grid .tile")?.getBoundingClientRect().width ||
          0) > 100,
    );
  }
  // Native capture respects Electron page zoom; Playwright viewport clipping
  // can crop the physical image when CSS zoom and device scale differ.
  // Request a compositor frame first: hidden windows may otherwise return
  // the previous painted frame even though the DOM has already changed.
  await page.screenshot({ animations: "disabled" });
  await fs.writeFile(
    path.join(evidence, name + ".png"),
    Buffer.from((await capture()).split(",")[1], "base64"),
  );
  const result = await page.evaluate(() => {
    const visible = Array.from(
      document.querySelectorAll<HTMLElement>(
        ".top button, .top nav, .tools > button, .tools > select, .modal header, .modal > label",
      ),
    ).filter((el) => el.getClientRects().length);
    return {
      width: innerWidth,
      height: innerHeight,
      dpi: devicePixelRatio,
      overflow: document.documentElement.scrollWidth > innerWidth,
      outside: visible
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.left < -1 || r.right > innerWidth + 1;
        })
        .map((el) => el.textContent),
    };
  });
  observations.push({ name, ...result });
  assert.equal(result.overflow, false, `${name}: page overflow`);
  assert.deepEqual(result.outside, [], `${name}: clipped controls`);
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
