import { _electron as electron, type Page } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import sharp from "sharp";
import { sha } from "../desktop/image";
import { execFileSync } from "node:child_process";

async function run() {
  const zip = path.resolve(process.argv[2]);
  const input = await fs.readFile(zip);
  const digest = sha(input);
  assert.equal(
    digest,
    (await fs.readFile(zip + ".sha256", "utf8")).split(/\s/)[0].toLowerCase(),
  );
  const base = await fs.mkdtemp(path.resolve(".local/ky-"));
  const log = (...args: unknown[]) =>
    fs.appendFile(path.join(base, "checks.log"), JSON.stringify(args) + "\n");
  await log("ZIP", zip, digest);
  const folder = path.join(base, "展開用 フォルダー");
  const source = path.join(base, "合成写真");
  const appdata = path.join(base, "AppData");
  await fs.mkdir(source);
  await fs.mkdir(appdata);
  execFileSync(
    path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe"),
    ["-xf", zip, "-C", (await fs.mkdir(folder, { recursive: true })) || folder],
    { windowsHide: true },
  );
  const exe = path.join(folder, "KomaSort.exe"),
    profile = path.join(folder, "KomaSortData");
  assert(!(await fs.readdir(folder)).includes("KomaSortData"));
  const legacyDirs = [path.join(folder,"PhotoSortData"),path.join(folder,"KomaYoriData"),path.join(appdata,"PhotoSort"),path.join(folder,"KomaSiftData"),path.join(appdata,"KomaSift")];
  for(const d of legacyDirs) { await fs.mkdir(d); await fs.writeFile(path.join(d,"catalog.sqlite"),"legacy sentinel"); }
  const output=path.join(base,"copy-output"); await fs.mkdir(output);
  const file = path.join(source, "海辺.jpg");
  await sharp({
    create: { width: 800, height: 600, channels: 3, background: "#3181a1" },
  })
    .jpeg()
    .toFile(file);
  const hash = sha(await fs.readFile(file));
  const errors: string[] = [];
  for (const step of ["initial", "restart", "after-removal"]) {
    const app = await electron.launch({
      executablePath: exe,
      env: { ...process.env, APPDATA: appdata, LOCALAPPDATA: appdata },
      timeout: 20000,
    });
    let w: Page | undefined;
    try {
      const page = await app.firstWindow({ timeout: 15000 });
      w = page;
      page.setDefaultTimeout(9000);
      page.on("pageerror", (e) => errors.push(e.message));
      const guideRequests:string[]=[];
      page.on("request", (r) => {
        if(r.url().includes("/guide/")) guideRequests.push(r.url());
        if (/^https?:/.test(r.url())) errors.push(r.url());
      });
      const click = async (name: string) =>
        page.getByRole("button", { name, exact: true }).first().click();
      const capture = async (name: string, selectors: string[]) => {
        if (!process.env.KOMASORT_CAPTURE_GUIDE || step !== "initial") return;
        const boxes=[];
        for(const selector of selectors) {
          const el=page.locator(selector).first(); await el.scrollIntoViewIfNeeded();
          const box=await el.boundingBox(); if(!box) throw Error("missing capture"); boxes.push(box);
        }
        const x=Math.min(...boxes.map(b=>b.x)),y=Math.min(...boxes.map(b=>b.y));
        const right=Math.max(...boxes.map(b=>b.x+b.width)),bottom=Math.max(...boxes.map(b=>b.y+b.height));
        const buffer=await page.screenshot({clip:{x,y,width:right-x,height:bottom-y},animations:"disabled"});
        await fs.mkdir(process.env.KOMASORT_CAPTURE_GUIDE,{recursive:true});
        await sharp(buffer).webp({lossless:true}).toFile(path.join(process.env.KOMASORT_CAPTURE_GUIDE,name+".webp"));
      };
      const shot = async (name: string) =>
        page.screenshot({
          path: path.join(base, name + ".png"),
          animations: "disabled",
        });
      await page.getByText("撮影セッション", { exact: true }).first().waitFor();
      const info = await app.evaluate(({ app }) => [
        app.isPackaged,
        app.getVersion(),
        app.getPath("userData"),
        app.getPath("sessionData"),
      ]);
      assert.deepEqual(info, [true, "1.0.0", profile, profile]);
      await log(step, info);
      if(step === "initial") {
        const handle=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].getNativeWindowHandle().toString("base64"));
        execFileSync("powershell.exe",["-NoProfile","-NonInteractive","-File",path.resolve("tests/window-icon.ps1"),Buffer.from(handle,"base64").readBigUInt64LE().toString(),path.join(base,"window-icon.png")],{windowsHide:true});
        await log("explicit-window-icon");
      }
      const logo = page.locator(".brand .product-logo");
      await logo.evaluate(async node => (node as HTMLImageElement).decode());
      assert.equal(await logo.getAttribute("src"), "icon.png");
      assert.equal(await logo.evaluate(node => (node as HTMLImageElement).naturalWidth), 256);
      assert.deepEqual(guideRequests,[]);
      await click("使い方");
      const guideText=await page.locator(".guide-copy").count() ? await page.locator(".guide-copy").evaluateAll(nodes=>nodes.map(n=>n.textContent).join("")) : await page.locator(".guide-text").innerText();
      assert.equal(guideText.replace(/\r\n/g,"\n"), (await fs.readFile(path.join(folder,"使い方.txt"),"utf8")).replace(/^\ufeff/,"").replace(/\r\n/g,"\n"));
      assert.equal(await page.getByRole("button",{name:"設定を保存",exact:true}).count(),0);
      await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(800,570));
      if (!process.env.KOMASORT_CAPTURE_GUIDE) {
      for(const width of [1440,800]) {
      await app.evaluate(({BrowserWindow},width)=>BrowserWindow.getAllWindows()[0].setContentSize(width,width===800?570:900),width);
      const pictures=page.locator(".guide-figure img");
      assert.equal(await pictures.count(),6);
      for(let i=0;i<6;i++) {
        const img=pictures.nth(i); await img.scrollIntoViewIfNeeded();
        await img.evaluate(async(node)=>{await (node as HTMLImageElement).decode();});
        assert(await img.evaluate(n=>(n as HTMLImageElement).naturalWidth>0));
        assert(await img.getAttribute("alt"));
        await shot("guide-"+step+"-"+width+"-"+i);
      }
      await page.getByText("7. 製品情報とライセンス",{exact:false}).last().scrollIntoViewIfNeeded();
      await shot("guide-end-"+step+"-"+width);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      await log("guide-images",step,width,6);
      }
      }
      await shot("guide-"+step);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      await page.keyboard.press("Escape");
      await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1440,900));
      assert.equal(await page.getByTitle("支援",{exact:true}).count(),0);
      for(const d of legacyDirs) assert.equal(await fs.readFile(path.join(d,"catalog.sqlite"),"utf8"),"legacy sentinel");
      await page.getByTitle("設定",{exact:true}).click();
      assert.equal(await page.getByLabel("レイアウト",{exact:true}).count(),0);
      const theme=page.getByLabel("テーマ",{exact:true});
      assert.equal(await theme.inputValue(),step === "restart" ? "light" : "dark");
      await theme.selectOption(step === "initial" ? "light" : "dark");
      await page.getByRole("button",{name:"設定を保存",exact:true}).click();
      const openSettings = async () =>
        page.getByTitle("設定", { exact: true }).click();
      if (step === "after-removal") {
        assert.equal(await page.locator(".sessionName").count(), 0);
        assert.deepEqual(await fs.readdir(path.join(profile, "previews")), []);
        continue;
      }
      if (step === "initial") {
        await app.evaluate(({ dialog, shell, clipboard }, p) => {
          dialog.showOpenDialog = async () => ({
            canceled: false,
            filePaths: [p],
          });
          const seen: string[] = [];
          Object.assign(globalThis, { seen });
          shell.openExternal = async (url) => {
            seen.push(url);
            throw Error("simulated failure");
          };
          clipboard.writeText = async (text) => {
            seen.push(text);
          };
        }, source);
        await shot("home");
        await openSettings();
        await click("製品情報");
        await page.getByText(/バージョン 1\.0\.0/).waitFor();
        await page.getByText(/作成者 LaboxWorks/).waitFor();
        assert.equal(await page.getByRole("button", {name:"GitHubを開く",exact:true}).count(), 1);
        await shot("about");
        await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(800,570));
        await shot("about-800");
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
        await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1440,900));
        const events = () =>
          app.evaluate(
            () => (globalThis as typeof globalThis & { seen: string[] }).seen,
          );
        assert.deepEqual(await events(), []);
        assert.equal(await page.getByRole("button", {name:"GitHubを開く",exact:true}).count(), 1);
        assert.equal(await page.getByRole("button", {name:"GitHubのURLをコピー",exact:true}).count(), 1);
        for (const name of ["GitHub", "LaboxWorks"]) {
          await click(name + "を開く");
          await page.getByText(/開けませんでした/).waitFor();
          await click(name + "のURLをコピー");
          await page.getByText("URLをコピーしました。").waitFor();
        }
        assert.deepEqual(await events(), [
          "https://github.com/Kakeru347/KomaSort",
          "https://github.com/Kakeru347/KomaSort",
          "https://laboxworks.com/",
          "https://laboxworks.com/",
        ]);
        await click("ライセンス");
        const filter = page.getByLabel("ライセンスを検索");
        await filter.waitFor();
        await page.waitForFunction(() =>
          document
            .querySelector<HTMLTextAreaElement>(".notice-text")
            ?.value.startsWith("MIT License"),
        );
        const count = await page.locator(".notice-list button").count();
        assert(count > 40);
        const index = JSON.parse(
          await fs.readFile(
            path.join(folder, "resources", "third-party", "PACKAGES.json"),
            "utf8",
          ),
        );
        assert.equal(count, index.length + 1);
        for (let i = 0; i < count; i++) {
          const contents = await page.evaluate(
            async (id) => (await window.komasort.call("licenseText", id)).data,
            String(i),
          );
          const expected = await fs.readFile(
            i === 0
              ? path.join(folder, "LICENSE.txt")
              : path.join(
                  folder,
                  "resources",
                  "third-party",
                  index[i - 1].file,
                ),
            "utf8",
          );
          assert(
            typeof contents === "string" &&
              contents === expected &&
              expected.length > 0,
          );
        }
        await log("All notice texts match", count);
        await filter.fill("Chromium");
        await page.waitForFunction(
          () =>
            (document.querySelector<HTMLTextAreaElement>(".notice-text")?.value
              .length ?? 0) > 100000,
        );
        await filter.fill("KomaSort");
        await page.waitForFunction(() =>
          document
            .querySelector<HTMLTextAreaElement>(".notice-text")
            ?.value.includes("Copyright © 2026 LaboxWorks"),
        );
        await shot("license");
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].setContentSize(800, 570),
        );
        await page.waitForFunction(() => innerWidth === 800);
        await shot("license-800");
        assert(await page.locator(".notice-text").isVisible());
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].setContentSize(1440, 900),
        );
        await page.keyboard.press("Escape");
        await capture("folder", ['button:has-text("フォルダーを選択")']);
        await click("フォルダーを選択");
        await capture("scan", ['button:has-text("保存してスキャン")']);
        await app.evaluate((_,dir)=>{
          const io=process.getBuiltinModule("fs/promises")!;
          const original=io.open; Object.assign(globalThis,{scanOpen:original});
          io.open=async(file,...args)=>{if(String(file).startsWith(dir)) await new Promise(r=>setTimeout(r,1200)); return original(file,...args);};
        },source);
        await click("保存してスキャン");
        await click("中断");
        await page.locator(".task").waitFor({state:"hidden"});
        await app.evaluate(()=>{
          const io=process.getBuiltinModule("fs/promises")!;
          io.open=(globalThis as typeof globalThis & {scanOpen: typeof io.open}).scanOpen;
        });
        await click("読み込みを再開");
        await log("scan-interrupted-resumed");
      } else {
        const search=page.getByPlaceholder("名称・イベント・タグ・機材を検索");
        await search.fill("no-session-match");
        await page.getByText(/条件に一致するセッションがありません/).waitFor();
        await search.fill("");
        await page.locator(".sessionName").first().click();
      }
      await page.locator(".grid img").first().waitFor();
      await page.locator(".task").waitFor({ state: "hidden" });
      if (step === "initial") {
        await page.keyboard.press("a");
        await page.keyboard.press("Control+z");
        if (!(await page.locator(".info").isVisible())) await page.getByText("評価・情報",{exact:true}).first().click();
        await page.locator(".info .s0.marked").waitFor();
        await page.keyboard.press("a");
        await click("使い方");
        await page.locator(".guide-text").waitFor();
        await page.keyboard.press("Escape");
        await page.locator(".info .s1.marked").waitFor();
        await capture("rating", [".ratings", ".stars"]);
        await log("rating-undo-reapply-and-help-return");
      }
      if(step === "initial") {
        await click("出力");
        assert.equal(await page.locator(".modal select").nth(1).inputValue(),"copy");
        await capture("output", ['.modal label:has(option[value="copy"])']);
        assert.equal(await page.locator('optgroup[label="テスト中の機能"] option').count(),4);
        await app.evaluate(({dialog},out)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[out]});},output);
        await page.locator(".modal .dir").click();
        await click("内容を確認");
        await app.evaluate(({dialog})=>{dialog.showMessageBox=async()=>({response:1,checkboxChecked:false});});
        await click("確認して実行");
        await page.getByRole("button",{name:"条件に戻る・再試行",exact:true}).waitFor();
        assert.deepEqual(await fs.readFile(path.join(output,"海辺.jpg")),await fs.readFile(file));
        await log("default-copy-byte-match");
        await page.keyboard.press("Escape");
      }
      // Narrow mode collapses both side panels until explicitly reopened.
      if (!(await page.locator(".info").isVisible()))
        await page.getByText("評価・情報", { exact: true }).first().click();
      await page.locator(".info .s1.marked").waitFor();
      assert.equal(await page.locator(".info .s1 .fluent-regular").evaluate(n=>getComputedStyle(n).display),"none");
      assert.notEqual(await page.locator(".info .s1 .fluent-filled").evaluate(n=>getComputedStyle(n).display),"none");
      await openSettings();
      await click("ストレージ");
      await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(800,570));
      const mode =
        step === "initial" ? "キャッシュのみ削除" : "セッションを削除";
      const files = () => fs.readdir(path.join(profile, "previews"));
      const before = await files();
      assert(before.length > 0);
      await page.getByLabel("対象セッション").waitFor();
      await page.getByRole("button",{name:"セッションを削除",exact:true}).scrollIntoViewIfNeeded();
      await capture("cache", ['button:has-text("キャッシュのみ削除")']);
      await capture("delete", ['button:has-text("セッションを削除")']);
      await shot("storage-" + step);
      await page.getByText(/元の写真ファイルは削除されません。/).waitFor();
      await click(mode);
      await page.locator(".cleanup-confirm").waitFor();
      await page.locator(".cleanup-confirm").getByText("元の写真ファイルは削除されません。",{exact:true}).waitFor();
      await shot("confirm-" + step);
      await click("キャンセル");
      assert.deepEqual(await files(), before);
      await click(mode);
      await click("削除を実行");
      const result = page.locator(".cleanup-result");
      await result.waitFor();
      await shot("result-" + step);
      await log(step, await result.innerText());
      assert.match(
        await result.innerText(),
        step === "initial"
          ? /キャッシュの整理結果/
          : /セッションを削除しました/,
      );
      assert.deepEqual(await files(), []);
    } catch (e) {
      await log("ERROR", String(e));
      await w
        ?.screenshot({ path: path.join(base, "failure.png"), timeout: 3000 })
        .catch(() => {});
      throw e;
    } finally {
      await app.close();
    }
  }
  assert.deepEqual(errors, []);
  assert.equal(sha(await fs.readFile(file)), hash);
  await log(
    "PASS original unchanged, selection retained and session deletion persisted",
  );
}
run().catch(async (e) => {
  await fs.appendFile(".local/portable-ui-errors.log", String(e) + "\n");
  process.exitCode = 1;
});
