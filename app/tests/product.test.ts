import test from "node:test";
import assert from "node:assert/strict";
import { notices, productLink } from "../desktop/product";
import fs from "node:fs";
import path from "node:path";

function fixture() {
  fs.mkdirSync(".local", { recursive: true });
  return fs.mkdtempSync(path.resolve(".local/product-"));
}

test("links accept only two fixed product page keys", () => {
  assert.equal(productLink("website"), "https://laboxworks.com/");
  assert.equal(productLink("github"), "https://github.com/Kakeru347/KomaSort");
  for (const invalid of [
    "https://example.com",
    "file://file",
    "__proto__",
    "constructor",
    ["website"],
  ])
    assert.throws(() => productLink(invalid), /path/);
});

test("offline notices reject invalid IDs, traversal and paths from the index", async () => {
  const root = fixture(),
    own = path.join(root, "LICENSE.txt");
  fs.writeFileSync(own, "本文");
  const idx = path.join(root, "PACKAGES.json");
  const entry = {
    name: "sample",
    version: "1",
    license: "test",
    file: "sample.txt",
  };
  fs.writeFileSync(idx, JSON.stringify([entry]));
  fs.writeFileSync(path.join(root, entry.file), "sample text");
  const n = notices(root, own, "1.0.0");
  assert.equal((await n.list()).length, 2);
  assert.equal((await n.list())[0].license, "MIT");
  assert.equal(await n.text("0"), "本文");
  assert.equal(await n.text("1"), "sample text");
  for (const key of ["01", "../LICENSE.txt", "2", "1.0", 1])
    await assert.rejects(n.text(key), /path/);
  for (const file of ["../outside", "C:\\data", "nested/file", ".env"]) {
    fs.writeFileSync(idx, JSON.stringify([{ ...entry, file }]));
    await assert.rejects(notices(root, own, "1.0.0").list(), /format/);
  }
});

