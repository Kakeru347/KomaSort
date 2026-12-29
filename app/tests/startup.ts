import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const localRequire = createRequire(__filename);
const executable = localRequire("electron") as string;
async function run() {
const root = path.resolve(".local/startup-" + Date.now());
await fs.mkdir(root, { recursive: true });
const cases = ["before-load", "during-load", "after-load", "missing-page", "bad-catalog", "bad-data"];
for (const name of cases) {
  const folder = path.join(root, name);
  const profile = path.join(folder, "profile");
  await fs.mkdir(folder);
  await fs.cp("dist", path.join(folder, "dist"), { recursive: true });
  if (name === "bad-data") await fs.writeFile(profile, "synthetic non-directory");
  else await fs.mkdir(profile);
  if (name === "bad-catalog")
    await fs.writeFile(path.join(profile, "catalog.sqlite"), "synthetic invalid SQLite fixture");
  if (name === "missing-page") await fs.unlink(path.join(folder, "dist/index.html"));
  const log = path.join(folder, "events.jsonl");
  const bootstrap = path.join(folder, "bootstrap.cjs");
  await fs.writeFile(bootstrap, `
const fs = require('node:fs');
const { app, BrowserWindow, dialog } = require('electron');
const record = (event, detail) => fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({event,detail,pid:process.pid})+'\\n');
dialog.showErrorBox = (title, message) => record('dialog', {title,message});
app.on('before-quit', () => record('before-quit'));
app.on('quit', (_e, code) => record('quit', code));
const mode = ${JSON.stringify(name)};
if (mode === 'before-load') {
  const load = BrowserWindow.prototype.loadFile;
  BrowserWindow.prototype.loadFile = function(...args) { this.close(); return load.apply(this,args); };
}
app.on('browser-window-created', (_e, win) => {
  win.on('close', () => record('close'));
  if (mode === 'during-load') win.webContents.once('did-start-loading', () => win.close());
  if (mode === 'after-load') win.webContents.once('did-finish-load', () => setTimeout(() => win.close(), 0));
});
require('./dist/main.js');
`);
  const env: NodeJS.ProcessEnv = { ...process.env, KOMASORT_TEST: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(executable, [bootstrap], { env, stdio: "pipe" });
  let stderr = "";
  child.stderr.on("data", (data) => { stderr += data; });
  const timer = setTimeout(() => child.kill(), 15000);
  const exit = await new Promise<number | null>((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", resolve);
  });
  clearTimeout(timer);
  await fs.writeFile(path.join(folder, "stderr.log"), stderr);
  assert.equal(exit, 0, name);
  const events = (await fs.readFile(log, "utf8")).trim().split("\n").map((line) => JSON.parse(line));
  const dialogs = events.filter((event) => event.event === "dialog");
  assert.equal(events.filter((event) => event.event === "before-quit").length, 1, name);
  assert.equal(events.filter((event) => event.event === "quit").length, 1, name);
  if (name.endsWith("load")) assert.equal(dialogs.length, 0, name);
  else {
    assert.equal(dialogs.length, 1, name);
    const expected = name === "missing-page" ? "画面を読み込めません" : name === "bad-data" ? "KomaSortData を作成・使用できません" : "保存先またはカタログを開けません";
    assert.ok(dialogs[0].detail.message.includes(expected), name);
  }
}
console.log("Startup close and genuine failure cases passed", root);
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
