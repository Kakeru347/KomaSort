const fs = require("node:fs");
const path = require("node:path");
const asar = require("@electron/asar");
const source = require("./package.json");

function equal(left, right) {
  if (!fs.readFileSync(left).equals(fs.readFileSync(right)))
    throw Error("Packaged file mismatch " + right);
}

module.exports = async function verify({ appOutDir }) {
  const { runtime } = await import("./build/notices.mjs");
  const file = path.join(appOutDir, "resources", "app.asar");
  require("./build/sharp-metadata.cjs").checked(asar.extractFile(file, path.join("node_modules", "sharp", "package.json")));
  const pkg = JSON.parse(asar.extractFile(file, "package.json"));
  if (
    pkg.version !== source.version ||
    pkg.name !== source.name ||
    pkg.license !== "MIT" ||
    source.license !== "MIT" ||
    require("./package-lock.json").packages[""].license !== "MIT"
  )
    throw Error("Package metadata mismatch");
  const files = new Set(["package.json"]);
  for (const name of source.build.files[0].filter) {
    const target = path.join("dist", name);
    files.add("dist/" + name);
    if (
      !asar
        .extractFile(file, target)
        .equals(fs.readFileSync(path.join("packaged", target)))
    )
      throw Error("Archive mismatch " + name);
  }
  for (const name of runtime) {
    const target = path.join("node_modules", name, "package.json");
    if (
      JSON.parse(asar.extractFile(file, target)).version !==
      JSON.parse(fs.readFileSync(target)).version
    )
      throw Error("Runtime package mismatch " + name);
  }
  for (const entry of asar.listPackage(file)) {
    const name = entry.replaceAll("\\", "/").replace(/^\//, "");
    const info = asar.statFile(file, path.normalize(name), false);
    if (info.files) continue;
    if (
      info.link ||
      /(^|\/)(\.local|__tests__|tests?|\.env|docs|KomaSortData)(\/|$)|\.(arw|jpg|jpeg|nef|cr3|sqlite|xmp|log|exe|wasm)$/i.test(
        name,
      )
    )
      throw Error("Unexpected file in archive " + name);
    if (
      !files.has(name) &&
      !runtime.some((key) => name.startsWith("node_modules/" + key + "/"))
    )
      throw Error("Unlisted archive entry " + name);
  }
  for (const name of source.build.extraFiles)
    equal(typeof name === "string" ? name : name.from, path.join(appOutDir, typeof name === "string" ? name : name.to));
  const notices = source.build.extraResources[0].from;
  const installed = path.join(appOutDir, "resources", "third-party");
  const names = fs.readdirSync(notices).sort();
  if (
    JSON.stringify(names) !== JSON.stringify(fs.readdirSync(installed).sort())
  )
    throw Error("Notice file set mismatch");
  for (const name of names)
    equal(path.join(notices, name), path.join(installed, name));
  for (const name of ["LICENSE.electron.txt", "LICENSES.chromium.html"])
    equal(path.join(installed, name), path.join(appOutDir, name));
  const native = "node_modules/@img/sharp-win32-x64/lib";
  for (const name of fs.readdirSync(native))
    equal(path.join(native, name), path.join(file + ".unpacked", native, name));
  // The local Electron distribution retains the default demo archive.
  // Remove these two generated copies only when byte-identical to Electron.
  for (const name of ["resources/default_app.asar", "version"]) {
    const dest = path.join(appOutDir, name);
    if (!fs.existsSync(dest)) continue;
    equal(path.join("node_modules/electron/dist", name), dest);
    fs.unlinkSync(dest);
  }
  console.log("KomaSort archive, native image libraries and notices verified");
};
