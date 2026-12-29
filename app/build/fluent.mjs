import fs from "node:fs";
import { createHash } from "node:crypto";
export function verifyFluent() {
 const map=JSON.parse(fs.readFileSync("third-party/FLUENT-ICONS.json","utf8"));
 const pkg=JSON.parse(fs.readFileSync("node_modules/@fluentui/svg-icons/package.json","utf8"));
 if(pkg.version!==map.version) throw Error("Fluent version mismatch");
 for(const entry of map.files) {
  const data=fs.readFileSync("node_modules/@fluentui/svg-icons/icons/"+entry.file);
  if(createHash("sha256").update(data).digest("hex")!==entry.sha256) throw Error("Fluent source mismatch: "+entry.file);
 }
}
