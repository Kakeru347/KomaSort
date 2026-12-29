import { verifyFluent } from "./build/fluent.mjs";
verifyFluent();
import { generateNotices } from "./build/notices.mjs";
import { build } from "esbuild";
import fs from "node:fs";
const outdir = process.argv.includes("--pack") ? "packaged/dist" : "dist";
await build({
  entryPoints: ["desktop/main.ts", "desktop/preload.ts"],
  outdir,
  bundle: true,
  platform: "node",
  target: "node24",
  packages: "external",
});
await build({
  entryPoints: ["src/app.tsx"],
  outdir,
  bundle: true,
  minify: true,
  loader: { ".txt": "text", ".webp": "file" },
  assetNames: "guide/[name]",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
});
fs.copyFileSync("src/index.html", outdir + "/index.html");
if (process.argv.includes("--pack")) {
  fs.writeFileSync("packaged/使い方.txt", "\ufeff" + fs.readFileSync("src/guide.txt", "utf8").replace(/\r?\n/g, "\r\n"));
}
await (await import("./build/icon.mjs")).generateIcon(outdir, process.argv.includes("--pack"));

generateNotices(
  process.argv.includes("--pack")
    ? "packaged/notices-win-x64"
    : "dist/third-party",
);
