import fs from "node:fs";
import { inspect, render, sha } from "../desktop/image";
import sharp from "sharp";
async function run() {
  for (const f of fs.readdirSync(".local/samples")) {
    const b = fs.readFileSync(".local/samples/" + f),
      ext = f.split(".")[1];
    const t = performance.now(),
      m = await inspect(b, ext);
    const j = await render(b, ext, m.orientation);
    console.log(
      f,
      sha(b),
      m,
      (await sharp(j).metadata()).width,
      Math.round(performance.now() - t),
    );
  }
}
run();
