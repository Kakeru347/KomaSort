import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";
import { Catalog } from "../desktop/catalog";
import { prepareDataDir, prepareCatalog } from "../desktop/storage";
test("independent portable profile preserves existing data and ignores all legacy catalogs", async () => {
 const base=fs.mkdtempSync(path.resolve(".local/ks-storage-"));
 for(const name of ["PhotoSortData", "KomaYoriData", "KomaSiftData", "PhotoSort", "KomaSift"]) {
  fs.mkdirSync(path.join(base,name));
  fs.writeFileSync(path.join(base,name,"catalog.sqlite"),"invalid legacy sentinel");
 }
 const dir=prepareDataDir(path.join(base,"KomaSort.exe"));
 assert.equal(path.basename(dir),"KomaSortData");
 assert(await prepareCatalog(dir));
 assert.deepEqual(fs.readdirSync(dir),[]);
 const file=path.join(dir,"catalog.sqlite");
 const cat=new Catalog(file); cat.saveSettings({...cat.settings,theme:"light"}); cat.db.close();
 const before=fs.readFileSync(file);
 assert(await prepareCatalog(dir)); assert.deepEqual(fs.readFileSync(file),before);
 const reopened=new Catalog(file); assert.equal(reopened.settings.theme,"light"); reopened.db.close();
 for(const name of ["PhotoSortData", "KomaYoriData", "KomaSiftData", "PhotoSort", "KomaSift"]) assert.equal(fs.readFileSync(path.join(base,name,"catalog.sqlite"),"utf8"),"invalid legacy sentinel");
});
test("portable profile rejects redirected and empty catalogs",async()=>{
 const base=fs.mkdtempSync(path.resolve(".local/ks-invalid-"));
 const dir=prepareDataDir(path.join(base,"KomaSort.exe"));
 fs.writeFileSync(path.join(dir,"catalog.sqlite"),"");
 await assert.rejects(prepareCatalog(dir),/corrupt/);
});
