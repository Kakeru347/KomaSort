import { _electron as electron } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import sharp from "sharp";
async function run() {
 const root=await fs.mkdtemp(path.resolve(".local/xmp-review-"));
 const unpack=path.join(root,"app"),source=path.join(root,"synthetic"),out=path.join(root,"output"),profile=path.join(root,"system-profile");
 for(const d of [unpack,source,out,profile]) await fs.mkdir(d);
 execFileSync("tar.exe",["-xf",path.resolve(process.argv[2]),"-C",unpack],{windowsHide:true});
 const original=await sharp({create:{width:100,height:80,channels:3,background:"#174c71"}}).jpeg().toBuffer();
 await fs.writeFile(path.join(source,"sample.arw"),original);
 const app=await electron.launch({executablePath:path.join(unpack,"KomaSort.exe"),env:{...process.env,APPDATA:profile,LOCALAPPDATA:profile}});
 try {
  const page=await app.firstWindow(); page.setDefaultTimeout(10000);
  const click=async(name:string)=>page.getByRole("button",{name,exact:true}).first().click();
  await app.evaluate(({dialog},source)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[source]});dialog.showMessageBox=async()=>({response:1,checkboxChecked:false});},source);
  await click("フォルダーを選択"); await click("保存してスキャン");
  await page.locator(".grid img").first().waitFor(); await page.locator(".task").waitFor({state:"hidden"});
  await click("出力"); await page.locator(".modal select").first().selectOption("全件");
  await page.locator(".modal select").nth(1).selectOption("xmp");
  assert.match(await page.locator(".xmp-caution").innerText(),/中断後も処理中のXMP/);
  await page.getByLabel("今回のみ試験出力を有効化").check();
  await app.evaluate(({dialog},out)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[out]});},out);
  await page.locator(".modal .dir").click();
  for(let pass=0;pass<2;pass++) {
   await click("内容を確認"); await page.locator(".xmp-caution").waitFor(); await click("確認して実行");
   await page.getByText(/処理ログ（/).waitFor();
   assert.match(await page.locator(".xmp-caution").innerText(),/先に出力済みのXMPとバックアップ/);
   await page.getByText(/行数や進捗は成功件数ではありません/).waitFor();
   await page.screenshot({path:path.join(root,`result-${pass}.png`)});
   if(pass===0) await click("条件に戻る・再試行");
  }
  assert((await fs.readdir(out)).filter(n=>n.endsWith(".xmp")).length>=2);
  assert.deepEqual(await fs.readFile(path.join(source,"sample.arw")),original);
  await fs.writeFile(path.join(root,"result.json"),JSON.stringify({zip:process.argv[2],files:await fs.readdir(out),originalUnchanged:true,noticeInInputPlanAndResult:true}));
  console.log(root);
 } finally { await app.close(); }
}
run().catch(async e=>{await fs.appendFile(".local/xmp-errors.log",String(e)+"\n");process.exitCode=1;});
