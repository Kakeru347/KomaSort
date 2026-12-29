const fs = require("node:fs");
const path = require("node:path");

module.exports = async function guard({ appOutDir }) {
  require("./sharp-metadata.cjs").install();
  // A portable app may have been run in this directory. Never let the
  // packager remove its catalog when refreshing the build output.
  if (!fs.existsSync(appOutDir)) return;
  if (
    fs.lstatSync(appOutDir).isSymbolicLink() ||
    ["KomaSortData"].some((name) =>
      fs.existsSync(path.join(appOutDir, name)),
    )
  )
    throw Error(
      "Choose an empty build directory. Portable data may be present.",
    );
};
