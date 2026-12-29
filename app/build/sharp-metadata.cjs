const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const expected = "dac77acb8339ad0deca997398efb2ffbfbeb73b81d884c07dd94385873abbaa7";
function checked(bytes) {
  if (createHash("sha256").update(bytes).digest("hex") !== expected)
    throw Error("Official sharp 0.35.6 package.json mismatch");
  return bytes;
}
function preserve(original, target) {
  return file => path.resolve(file) === target
    ? checked(fs.readFileSync(target))
    : original(file);
}
let installed = false;
function install() {
  if (installed) return;
  const modulePath = require.resolve("app-builder-lib/out/fileTransformer.js");
  if (require("app-builder-lib/package.json").version !== "26.18.1" ||
      createHash("sha256").update(fs.readFileSync(modulePath)).digest("hex") !== "0c4e855d5c9c6682a165c78dfc7206f35b17fd57321627cbb5259dce433c6ec9")
    throw Error("Review sharp metadata preservation for this packager version");
  const target = path.resolve(path.dirname(require.resolve("sharp")), "..", "package.json");
  checked(fs.readFileSync(target));
  const transformer = require(modulePath);
  const original = transformer.createTransformer;
  // Scope the exception to one verified data file before ASAR and its integrity
  // are generated. All other files keep electron-builder's normal transforms.
  transformer.createTransformer = (...args) => preserve(original(...args), target);
  installed = true;
}
module.exports = { checked, preserve, install, expected };
