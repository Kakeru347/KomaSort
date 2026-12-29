const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createHash, randomUUID } = require("node:crypto");
const { version, build } = require("../package.json");

module.exports = async function portable({ outDir }) {
  const root = path.resolve(outDir, "win-unpacked");
  const name = build.productName + "-" + version + "-Windows-x64.zip";
  const zip = path.resolve(outDir, name);
  const temp = path.resolve(outDir, randomUUID() + ".zip");
  const expected = new Set([
    "KomaSort.exe",
    "LICENSE.txt",
    "README.md",
    "使い方.txt",
    "LICENSE.electron.txt",
    "LICENSES.chromium.html",
    "locales",
    "resources",
    "chrome_100_percent.pak",
    "chrome_200_percent.pak",
    "d3dcompiler_47.dll",
    "dxcompiler.dll",
    "KomaSort_wer.dll",
    "ffmpeg.dll",
    "icudtl.dat",
    "resources.pak",
    "snapshot_blob.bin",
    "v8_context_snapshot.bin",
    "vk_swiftshader.dll",
    "vk_swiftshader_icd.json",
    "vulkan-1.dll",
  ]);
  const entries = fs.readdirSync(root);
  if (
    !entries.includes("KomaSort.exe") ||
    entries.some((file) => !expected.has(file))
  )
    throw Error("Unexpected portable file set: " + entries.join(", "));
  const resources = path.join(root, "resources");
  if (
    fs
      .readdirSync(resources)
      .some(
        (name) =>
          !["app.asar", "app.asar.unpacked", "third-party"].includes(name),
      )
  )
    throw Error("Unexpected portable resources");
  for (const entry of fs.readdirSync(root, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (
      (!entry.isFile() && !entry.isDirectory()) ||
      /^(KomaSortData|elevate\.exe|\.local|\.env|setup\.exe|uninstall.*\.exe)$/i.test(
        entry.name,
      )
    )
      throw Error("Unexpected portable entry " + entry.name);
  }
  // .NET writes Unicode ZIP names, including the Japanese offline guide.
  execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
    "Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory($env:KOMASORT_ZIP_ROOT, $env:KOMASORT_ZIP_TARGET)"], {
    windowsHide: true,
    env: { ...process.env, KOMASORT_ZIP_ROOT: root, KOMASORT_ZIP_TARGET: temp },
  });
  const hash = createHash("sha256");
  for await (const data of fs.createReadStream(temp)) hash.update(data);
  fs.renameSync(temp, zip);
  const digest = hash.digest("hex");
  fs.writeFileSync(zip + ".sha256", digest + "  " + name + "\n");
  console.log("Portable build:", zip, digest);
  return [zip, zip + ".sha256"];
};
