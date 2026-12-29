import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

const read = (name) => fs.readFileSync(name, "utf8");
const json = (name) => JSON.parse(read(name));
const sharpWin = "node_modules/@img/sharp-win32-x64";
const lock = json("package-lock.json").packages;
const electron = "node_modules/electron/dist";
const renderer = ["react", "react-dom", "scheduler"];
export const runtime = [
  "@img/colour",
  "@img/sharp-win32-x64",
  "@xmldom/xmldom",
  "detect-libc",
  "exifr",
  "semver",
  "sharp",
];

function installed(name) {
  const dir = "node_modules/" + name;
  const pkg = json(dir + "/package.json");
  if (pkg.name !== name || pkg.version !== lock[dir]?.version || !pkg.license)
    throw Error("Check installed version and license for " + name);
  return pkg;
}

// Read Electron's credits offline. No HTML is executed in the renderer.
function credits(html) {
  const sections = html.split('<div class="product">').slice(1);
  if (!sections.length || sections.length !== html.split("<pre>").length - 1)
    throw Error("Unexpected Chromium credits format");
  return sections
    .map((part) => {
      const title = part.match(/<span class="title">([^<]+)<\/span>/)?.[1];
      const url = part.match(/<a href="([^"]+)"/)?.[1];
      const text = part.match(/<pre>([\s\S]*?)<\/pre>/)?.[1];
      if (!title || !text) throw Error("Missing Chromium notice for " + title);
      return [title, url, text]
        .filter(Boolean)
        .join("\n")
        .replaceAll("&lt;", "<")
        .replaceAll("&gt;", ">")
        .replaceAll("&quot;", '"')
        .replaceAll("&#x27;", "'")
        .replaceAll("&#39;", "'")
        .replaceAll("&amp;", "&");
    })
    .join("\n\n");
}

export function generateNotices(dest) {
  fs.mkdirSync(dest, { recursive: true });
  const records = [];
  const generated = new Set();
  function save(file, body) {
    if (!body.length || path.basename(file) !== file)
      throw Error("Invalid notice " + file);
    const output = path.join(dest, file);
    fs.writeFileSync(output, body);
    generated.add(file);
  }
  function copy(input, target = path.basename(input)) {
    save(target, fs.readFileSync(input));
    return target;
  }
  function add(name, version, license, file) {
    if (!name || !version || !license || !generated.has(file))
      throw Error("Incomplete license record: " + name);
    records.push({ name, version, license, file });
  }
  for (const name of [...renderer, ...runtime]) {
    const pkg = installed(name);
    const dir = "node_modules/" + name;
    const file = name.replaceAll("/", "__") + "-LICENSE.txt";
    const source = fs.existsSync(dir + "/LICENSE") ? "/LICENSE" : "/LICENSE.md";
    if (name === "sharp" || name === "detect-libc") {
      const notice = read(dir + "/README.md")
        .split("## Licensing")[1]
        ?.trim();
      if (!notice?.includes("Lovell Fuller"))
        throw Error("Missing notice for " + name);
      save(file, notice + "\n\n" + read(dir + source));
    } else {
      copy(dir + source, file);
    }
    add(
      name,
      pkg.version,
      pkg.license,
      file,
    );
  }
  const ep = installed("electron");
  if (read(electron + "/version").trim() !== ep.version)
    throw Error("Electron distribution version mismatch");
  add(
    "Electron",
    ep.version,
    ep.license,
    copy(electron + "/LICENSE", "LICENSE.electron.txt"),
  );
  const chromium = copy(electron + "/LICENSES.chromium.html");
  save("LICENSES.chromium.txt", credits(read(path.join(dest, chromium))));
  add(
    "Chromium",
    "Electron " + ep.version,
    "Third-party notices",
    "LICENSES.chromium.txt",
  );
  add(
    "画像処理ライブラリの利用条件と入手先",
    installed("sharp").version,
    "第三者告知",
    copy("third-party/README.md"),
  );
  for (const type of ["GPL", "LGPL"]) {
    add(
      "GNU " + type,
      "3.0",
      type + "-3.0",
      copy("third-party/" + type + "-3.0.txt"),
    );
  }

  const sharpPkg = installed("@img/sharp-win32-x64");
  const declaration = copy(
    sharpWin + "/README.md",
    "sharp-win32-x64-NOTICE.md",
  );
  add("sharp Windows x64", sharpPkg.version, sharpPkg.license, declaration);
  const upstream = copy("third-party/sharp-libvips-1.3.5-NOTICES.md");
  add("sharp-libvips", "1.3.5", "Third-party notices", upstream);
  copy(sharpWin + "/versions.json", "libvips-versions.json");
  const sources = json("third-party/SOURCES.json");
  copy("third-party/SOURCES.json");
  const ijg = sources.find((entry) => entry.file === "README.ijg");
  const ijgBytes = fs.readFileSync("third-party/README.ijg");
  if (!ijg || ijgBytes.length !== ijg.bytes ||
      createHash("sha256").update(ijgBytes).digest("hex") !== ijg.sha256)
    throw Error("Check upstream notice README.ijg");
  copy("third-party/README.ijg");
  const names = {
    uhdr: "libultrahdr",
    imagequant: "libimagequant",
    rsvg: "librsvg",
  };
  const summary = new Map();
  for (const row of read(sharpWin + "/README.md").split("\n")) {
    if (!row.startsWith("|")) continue;
    const [, library, terms] = row.split("|");
    summary.set(
      library.trim(),
      terms.trim().replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"),
    );
  }
  for (const [key, version] of Object.entries(
    json(sharpWin + "/versions.json"),
  )) {
    const name = names[key] ?? (summary.has(key) ? key : "lib" + key);
    const license = summary.get(name);
    if (!license) throw Error("Missing licensing information for " + key);
    const specs = sources.filter((entry) =>
      entry.file.startsWith(name + "-" + version + "-"),
    );
    if (!specs.length) throw Error("Missing upstream text for " + name);
    for (const spec of specs) {
      const file = "third-party/" + spec.file;
      const hash = createHash("sha256")
        .update(read(file).replaceAll("\r\n", "\n"))
        .digest("hex");
      if (hash !== spec.sha256) throw Error("Check upstream notice " + file);
      // The Windows package lists use under LGPLv3 for libraries that
      // also supply the original v2/v2.1 text with an upgrade option.
      const extra = spec.file.endsWith("-PATENTS.txt")
        ? "AOM Patent License 1.0"
        : spec.file.endsWith("-LGPL.txt")
          ? "LGPL-2.1"
          : spec.file.endsWith("-MPL.txt")
            ? "MPL-1.1"
            : null;
      const label =
        name === "libultrahdr"
          ? "MIT / Apache-2.0"
          : license === "LGPLv3"
            ? "LGPLv3（上流申告）"
            : license;
      add(
        extra ? name + " / " + extra : name,
        version,
        extra ?? label,
        copy(file),
      );
    }
  }
  add("画面素材の出典", "1.0.0", "各素材の原文を参照", copy("third-party/ASSETS.md"));
  add("Microsoft Fluent UI System Icons", "1.1.348", "MIT", copy("third-party/FluentUI-System-Icons-LICENSE.txt"));
  add("Microsoft Fluent UI System Icons NOTICE", "1.1.348", "NOTICE", copy("third-party/FluentUI-System-Icons-NOTICE.txt"));
  copy("third-party/FLUENT-ICONS.json");
  save("PACKAGES.json", JSON.stringify(records, null, 2) + "\n");
  for (const file of fs.readdirSync(dest)) {
    if (!generated.has(file))
      throw Error("Unexpected file in generated notices: " + file);
  }
}
