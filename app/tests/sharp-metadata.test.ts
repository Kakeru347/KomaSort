import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
const { checked, preserve } = require("../build/sharp-metadata.cjs");
test("sharp metadata preserves exact official bytes and delegates other files", () => {
 const target = path.resolve(path.dirname(require.resolve("sharp")), "..", "package.json");
 const original = fs.readFileSync(target);
 const seen: string[] = [];
 const transform = preserve((file: string) => { seen.push(file); return "normal transform"; }, target);
 assert.deepEqual(transform(target), original);
 const metadata=JSON.parse(original.toString());
 assert(metadata.scripts && metadata.contributors && metadata.keywords);
 for (const other of [path.resolve("package.json"),path.resolve("node_modules/react/package.json"),path.resolve("node_modules/sharp/lib/index.js")]) assert.equal(transform(other),"normal transform");
 assert.equal(seen.length,3);
});
test("sharp metadata rejects stripped or changed bytes rather than silently shipping", () => {
 const raw=fs.readFileSync(path.resolve(path.dirname(require.resolve("sharp")), "..", "package.json"));
 const stripped=JSON.parse(raw.toString());delete stripped.contributors;delete stripped.scripts;delete stripped.keywords;
 assert.throws(()=>checked(Buffer.from(JSON.stringify(stripped))),/mismatch/);
 assert.throws(()=>checked(Buffer.concat([raw,Buffer.from("\n")])),/mismatch/);
});
