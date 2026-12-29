import path from "node:path";
import fs from "node:fs/promises";
import { guard } from "./files";

export const links = {
  github: "https://github.com/Kakeru347/KomaSort",
  website: "https://laboxworks.com/",
} as const;

export function productLink(key: unknown) {
  if (key !== "github" && key !== "website") throw Error("path");
  if (!links[key]) throw Error("unavailable");
  return links[key];
}

interface Notice {
  name: string;
  version: string;
  license: string;
  file: string;
}

export function notices(root: string, own: string, version: string) {
  let index: Notice[] | undefined;
  async function readIndex() {
    if (!index) {
      const records: Notice[] = JSON.parse(
        await fs.readFile(
          await guard(path.join(root, "PACKAGES.json")),
          "utf8",
        ),
      );
      if (
        !Array.isArray(records) ||
        !records.length ||
        records.some(
          (r) =>
            ![r.name, r.version, r.license, r.file].every(
              (s) => typeof s === "string" && s.length,
            ) ||
            /[\\/:]/.test(r.file) ||
            r.file.startsWith("."),
        )
      )
        throw Error("format");
      index = [
        {
          name: "KomaSort",
          version,
          license: "MIT",
          file: "LICENSE.txt",
        },
        ...records,
      ];
    }
    return index;
  }
  return {
    async list() {
      return (await readIndex()).map(({ name, version, license }, i) => ({
        id: String(i),
        name,
        version,
        license,
      }));
    },
    async text(id: unknown) {
      const records = await readIndex();
      if (
        typeof id !== "string" ||
        !/^(0|[1-9]\d*)$/.test(id) ||
        !records[Number(id)]
      )
        throw Error("path");
      const file = id === "0" ? own : path.join(root, records[Number(id)].file);
      return fs.readFile(await guard(file), "utf8");
    },
  };
}
