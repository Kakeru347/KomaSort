import { _electron as electron } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
async function run() {
  // Use a unique, disposable profile, including when repeating a benchmark.
  const root = await fs.mkdtemp(path.resolve(".local/ui-load-"));
  const zip = process.argv[3];
  const data = zip ? path.join(root, "KomaSortData") : root;
  const log = async (value: unknown) =>
    fs.writeFile(path.join(root, "scale.json"), JSON.stringify(value, null, 2));
  if (zip) {
    execFileSync(
      path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe"),
      ["-xf", path.resolve(zip), "-C", root],
      { windowsHide: true },
    );
    await fs.mkdir(data);
  }
  await fs.copyFile(
    process.argv[2] || ".local/load.sqlite",
    path.join(data, "catalog.sqlite"),
  );
  const app = await electron.launch({
    args: zip ? [] : ["."],
    executablePath: zip ? path.join(root, "KomaSort.exe") : undefined,
    env: {
      ...process.env,
      KOMASORT_TEST: root,
      APPDATA: root,
      LOCALAPPDATA: root,
    },
  });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(12000);
    await page.locator(".sessionName").click();
    await page.locator(".grid img").first().waitFor();
    const count = await page.locator(".grid .tile").count();
    const search = page.locator(".search input");
    await search.fill("撮影4321");
    assert.equal(await page.locator(".grid .tile").count(), 1);
    await search.fill("");
    await search.blur();
    await page.keyboard.press("g");
    await page.locator(".viewport img").waitFor();
    const times = [],
      marks = [];
    const ids = await page.evaluate(async () => {
      const call = window.komasort.call;
      const { sessions } = (await call("list")).data as {
        sessions: { id: string }[];
      };
      const photos = (await call("photos", sessions[0].id)).data as {
        id: string;
        name: string;
      }[];
      return Object.fromEntries(photos.map((p) => [p.name, p.id]));
    });
    assert.equal(Object.keys(ids).length, 5000);
    for (let i = 1; i <= 100; i++) {
      const name = "撮影" + String(i).padStart(4, "0") + ".jpg";
      // Warm this exact full-size preview before measuring the cached path.
      assert(
        await page.evaluate(
          async (id) =>
            String(
              (await window.komasort.call("image", id, true)).data,
            ).startsWith("data:image/jpeg"),
          ids[name],
        ),
      );
      const t = performance.now();
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction(
        (expected) => {
          const img = document.querySelector<HTMLImageElement>(".viewport img");
          return img?.alt === expected && img.naturalWidth > 0;
        },
        name,
        { polling: 5 },
      );
      times.push(performance.now() - t);
      const t2 = performance.now();
      await page.keyboard.press("s");
      await page.waitForFunction(
        () => !!document.querySelector(".info .ratings .s2.marked"),
        undefined,
        { polling: 5 },
      );
      marks.push(performance.now() - t2);
    }
    const stats = (xs: number[]) => ({
      n: xs.length,
      p95: xs.toSorted((a, b) => a - b)[94],
      max: Math.max(...xs),
    });
    const result = {
      zip,
      count,
      switches: stats(times),
      ratings: stats(marks),
      memory: await app.evaluate(({ app }) =>
        app.getAppMetrics().map((m) => [m.type, m.memory.workingSetSize]),
      ),
    };
    await log(result);
    console.log(result);
  } catch (e) {
    await log({ error: String(e) });
    throw e;
  } finally {
    await app.close();
  }
}
run();
