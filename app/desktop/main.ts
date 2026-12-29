import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  session,
  nativeTheme,
  shell,
  clipboard,
} from "electron";
import { links, notices, productLink } from "./product";
import path from "node:path";
import fs from "node:fs/promises";
import { mkdirSync } from "node:fs";
import { chart } from "./chart";
import { prepareCatalog, prepareDataDir } from "./storage";
import { Catalog } from "./catalog";
import { Cache } from "./cache";
import { guard, read, safe, reason } from "./files";
import { csv, execute, prepare, selection, side, type Job } from "./jobs";
import { optional, rating } from "./xmp";
import { JobLog } from "./job-log";
import type { Session, Task } from "../src/model";
app.setName("KomaSort");
const testDir = !app.isPackaged && process.env.KOMASORT_TEST;
let portableDir: string | undefined;
app.commandLine.appendSwitch("disable-background-networking");
function start() {
  // Select the profile before Chromium starts and before taking the lock.
  // A development run must never treat node_modules/electron as a portable app.
  try {
    if (testDir) {
      mkdirSync(testDir, { recursive: true });
      app.setPath("userData", testDir);
      app.setPath("sessionData", testDir);
    }
    if (app.isPackaged) {
      const data = prepareDataDir(process.execPath);
      portableDir = data;
      app.setPath("userData", data);
      app.setPath("sessionData", data);
    }
  } catch {
    dialog.showErrorBox(
      "KomaSort",
      "KomaSort.exe と同じ場所に KomaSortData を作成・使用できません。書き込み可能な個人用フォルダーにアプリ一式を置き、空き容量とアクセス権を確認してください。",
    );
    app.quit();
    return;
  }
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  app
    .whenReady()
    .then(init)
    .catch(() => {
      dialog.showErrorBox(
        "KomaSort",
        "保存先またはカタログを開けません。空き容量・アクセス権・バックアップを確認してください。別の保存先への切り替えは行いません。",
      );
      app.quit();
    });
}
start();
app.on("window-all-closed", () => app.quit());
async function init() {
  const dir = app.getPath("userData");
  if (app.isPackaged) {
    if (
      !portableDir ||
      path.relative(portableDir, dir) ||
      path.relative(portableDir, app.getPath("sessionData"))
    )
      throw Error("path");
    await prepareCatalog(dir);
  }
  const profile = app.isPackaged ? dir : undefined;
  const cat = new Catalog(path.join(dir, "catalog.sqlite"), profile);
  function applyTheme() {
    nativeTheme.themeSource = cat.settings.theme === "light" ? "light" : "dark";
  }
  applyTheme();
  const cache = new Cache(path.join(dir, "previews"), cat);
  await cache.init();
  const win = new BrowserWindow({
    show: !testDir,
    width: 1440,
    height: 940,
    minWidth: 800,
    minHeight: 570,
    backgroundColor: "#101216",
    icon: path.join(__dirname, "icon.png"),
    autoHideMenuBar: true,
    webPreferences: {
      backgroundThrottling: !testDir,
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  let closing = false;
  win.once("close", () => { closing = true; });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  session.defaultSession.setPermissionRequestHandler((_w, _p, cb) => cb(false));
  session.defaultSession.webRequest.onBeforeRequest(
    { urls: ["http://*/*", "https://*/*", "ws://*/*", "wss://*/*"] },
    (_d, cb) => cb({ cancel: true }),
  );
  app.on("second-instance", () => {
    win.restore();
    win.focus();
  });
  const allowed = new Set<string>();
  const licenses = notices(
    path.join(
      app.isPackaged ? process.resourcesPath : __dirname,
      "third-party",
    ),
    path.join(
      app.isPackaged ? path.dirname(process.execPath) : app.getAppPath(),
      "LICENSE.txt",
    ),
    app.getVersion(),
  );
  function outsideProfile(folder: string) {
    const rel = path.relative(dir, folder);
    if (
      !path.isAbsolute(rel) &&
      rel !== ".." &&
      !rel.startsWith(".." + path.sep)
    )
      throw Error("path");
    return folder;
  }
  function permitted(d: string) {
    if (!allowed.has(d)) throw Error("path");
    return outsideProfile(d);
  }
  let controller: AbortController | undefined, job: Job | undefined;
  const tick = (t: Task | null) => {
    if (!win.isDestroyed()) win.webContents.send("progress", t);
  };
  async function task<T>(
    message: string,
    run: (signal: AbortSignal) => Promise<T>,
  ) {
    if (controller) throw Error("conflict");
    controller = new AbortController();
    tick({ done: 0, total: 0, message });
    try {
      return await run(controller.signal);
    } finally {
      controller = undefined;
      tick(null);
    }
  }
  async function confirm(message: string) {
    return (
      (
        await dialog.showMessageBox(win, {
          type: "question",
          message,
          buttons: ["キャンセル", "実行"],
          cancelId: 0,
          defaultId: 0,
        })
      ).response === 1
    );
  }
  // A plan or an export may be suspended on a native dialog. Do not delete
  // its session or run a conflicting mutation until it has settled.
  let mutations = 0, regenerating = false;
  const writers = new Set([
    "settings",
    "save",
    "scan",
    "warm",
    "change",
    "undo",
    "group",
    "backup",
    "plan",
    "execute",
    "export",
  ]);
  ipcMain.handle("komasort", async (event, op, ...args) => {
    try {
      if (event.senderFrame !== win.webContents.mainFrame) throw Error();
      const [a, b, c, d] = args;
      const run = async () => {
        switch (op) {
          case "productInfo": {
            const disk = await fs.statfs(dir).catch(() => null);
            return {
              version: app.getVersion(),
              dataPath: dir,
              freeBytes: disk ? disk.bavail * disk.bsize : null,
              ...links,
            };
          }
          case "openLink":
            return shell.openExternal(productLink(a));
          case "copyLink":
            return clipboard.writeText(productLink(a));
          case "licenses":
            return licenses.list();
          case "licenseText":
            return licenses.text(a);
          case "usage":
            if (typeof a !== "string") throw Error("invalid");
            return cache.usage(a);
          case "pendingCleanup":
            return cache.pendingCleanup();
          case "cleanup":
          case "retryCleanup": {
            if (controller || mutations || cache.cleaning)
              throw Error("conflict");
            if (op === "retryCleanup") return cache.retryCleanup();
            if (typeof a !== "string" || (b !== "cache" && b !== "session"))
              throw Error("invalid");
            job = undefined;
            return cache.cleanup(a, b);
          }
          case "list":
            return {
              sessions: cat.list(),
              settings: cat.settings,
              bytes: cache.bytes,
              storage: profile,
            };
          case "settings":
            cat.saveSettings(a);
            applyTheme();
            await cache.trim();
            return cat.settings;
          case "folder": {
            const p = await dialog.showOpenDialog(win, {
              properties: ["openDirectory", "createDirectory"],
            });
            if (p.canceled) return "";
            const folder = outsideProfile(await guard(p.filePaths[0]));
            allowed.add(folder);
            return folder;
          }
          case "save": {
            const s: Session = a;
            if (s.id) {
              const existing = cat.session(s.id);
              s.root = existing.root;
              s.partial = existing.partial;
            } else permitted(s.root);
            return cat.save(s);
          }
          case "photos":
            return cat.photos(a);
          case "scan":
            return task("フォルダーを確認中", (signal) =>
              cat.scan(a, tick, signal, b ? permitted(b) : undefined, {
                token: c,
                seed: (photo, src, signal, extracted) =>
                  cache.seed(photo, src, signal, extracted),
              }),
            );
          case "stop":
            controller?.abort(Error("cancel"));
            return;
          case "image":
            return cache.get(a, !!b, b ? 3 : 2);
          case "prefetch":
            await cache.prefetch(a);
            return;
          case "warm":
            return task("プレビュー準備中", (signal) =>
              cache.warm(a, tick, signal),
            );
          case "regenerate":
            if (controller || mutations || cache.cleaning) throw Error("conflict");
            cat.session(a);
            return task("キャッシュ再生成中", async (signal) => {
              regenerating = true;
              try {
                await cache.trim(true);
                if (!signal.aborted) await cache.warm(a, tick, signal);
              } finally {
                regenerating = false;
              }
            });
          case "change":
            return cat.change(a, b);
          case "undo":
            return cat.undo(a);
          case "group":
            if (controller || cat.session(a).partial) throw Error("conflict");
            return cat.group(a, b, c);
          case "backup": {
            const file = safe(
              permitted(a),
              "KomaSort-" + Date.now() + ".sqlite",
            );
            await guard(a);
            return cat.backup(file).then(() => file);
          }
          case "ratings": {
            const result = [];
            for (const id of a) {
              const p = cat.photo(id),
                file = cat.file(p);
              await read(file, p.hash);
              const x = await optional(side(file));
              if (x) {
                const stars = rating(x.toString("utf8")).old;
                if (stars !== undefined && stars !== p.stars)
                  result.push({ id, name: p.rel, old: p.stars, stars });
              }
            }
            return result;
          }
          case "plan": {
            const { action = "copy", root, dest, sub, ids, rename, size, quality } = a;
            const photos =
              action === "ingest"
                ? []
                : (ids as string[]).map((id) => cat.photo(id));
            if (photos.length && cat.session(photos[0].sid).partial)
              throw Error("conflict");
            const folder =
              action === "ingest"
                ? permitted(root)
                : cat.session(photos[0].sid).root;
            if (
              action === "xmp" &&
              cat.list().some((s) =>
                dest.some((dir: string) => {
                  const rel = path.relative(s.root, sub ? safe(dir, sub) : dir);
                  return !path.isAbsolute(rel) && !rel.startsWith("..");
                }),
              )
            )
              throw Error("path");
            if (photos.some((p) => p.sid !== photos[0].sid))
              throw Error("conflict");
            job = await prepare(
              folder,
              dest.map(permitted),
              sub,
              action,
              photos,
              rename,
              size,
              quality,
              profile,
            );
            return { ...job, items: undefined };
          }
          case "execute": {
            const j = job;
            if (!j || !j.files.length) throw Error();
            job = undefined;
            if (
              !(await confirm(
                j.files.length +
                  " 件を出力します。\n" +
                  j.dest.join("\n") +
                  "\n" +
                  j.sub +
                  "\n" +
                  (j.action === "xmp"
                    ? "既存XMPは更新せず保持します。バックアップと別名XMPを作成し、反映は手動確認が必要です。Lightroom Classic 互換性未確認。"
                    : "既存ファイルは上書きしません。"),
              ))
            )
              return;
            const audit = new JobLog(
              j.action,
              j.files.length,
              j.dest.length,
              j.problems.length,
            );
            try {
              return await task("コピー中", (signal) =>
                execute(j, tick, signal, (outcome) => audit.record(outcome)),
              );
            } catch (e) {
              audit.record("failed");
              throw e;
            } finally {
              audit.save(cat.db);
            }
          }
          case "export": {
            const dir = permitted(a);
            await guard(dir);
            const report = b === "report" || b === "graph",
              items = report ? [] : (c as string[]).map((id) => cat.photo(id));
            if (items.length && cat.session(items[0].sid).partial)
              throw Error("conflict");
            if (!d.name.trim() || /[\\/]/.test(d.name)) throw Error("path");
            const file = safe(
              dir,
              d.name +
                (b === "graph" ? ".svg" : b === "list" ? ".txt" : ".csv"),
            );
            const value =
              b === "graph"
                ? chart(c, d.metric, d.unit)
                : report
                  ? csv(c)
                  : b === "list"
                    ? items
                        .map((p) =>
                          d.absolute
                            ? safe(cat.session(p.sid).root, p.rel)
                            : p.rel,
                        )
                        .join("\r\n") + "\r\n"
                    : selection(items, d.original);
            if (
              !(await confirm(
                file +
                  "\n" +
                  c.length +
                  " 件（行）・同名時は中止" +
                  (d.original
                    ? "\n原文の数式が表計算ソフトで実行されるおそれがあります"
                    : ""),
              ))
            )
              return false;
            const audit = new JobLog(b, c.length);
            try {
              await fs.writeFile(file, value, { encoding: "utf8", flag: "wx" });
              audit.record("completed");
            } catch (e) {
              audit.record("failed");
              throw e;
            } finally {
              audit.save(cat.db);
            }
            return true;
          }
          default:
            throw Error("invalid");
        }
      };
      if (!writers.has(op)) return { data: await run() };
      if (cache.cleaning || regenerating) throw Error("conflict");
      mutations++;
      try {
        return { data: await run() };
      } finally {
        mutations--;
      }
    } catch (e) {
      return { error: reason(e) };
    }
  });
  try {
    await win.loadFile(path.join(__dirname, "index.html"));
  } catch {
    // Closing the window can reject a pending load before it is destroyed.
    if (closing) return;
    dialog.showErrorBox(
      "KomaSort",
      "画面を読み込めません。アプリを終了し、同じ版の配布ZIPを別の空フォルダーへ全展開してください。既存のKomaSortDataは削除せず、退避して保管してください。",
    );
    app.quit();
  }
}
