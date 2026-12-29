import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

// Refuse redirected user data, including a junction in a parent directory.
function checked(file: string, directory = false) {
  const info = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!info) return;
  if (
    info.isSymbolicLink() ||
    (directory ? !info.isDirectory() : !info.isFile() || info.nlink !== 1) ||
    path.relative(file, fs.realpathSync.native(file))
  )
    throw Error("link");
  return info;
}

export function prepareDataDir(exe: string): string {
  if (!path.isAbsolute(exe)) throw Error("path");
  const parent = path.dirname(exe);
  if (!checked(parent, true)) throw Error("path");
  const dir = path.join(parent, "KomaSortData");
  if (!checked(dir, true)) fs.mkdirSync(dir);
  if (!checked(dir, true)) throw Error("path");
  checked(path.join(dir, "previews"), true);
  const probe = path.join(dir, ".write-" + randomUUID());
  const fd = fs.openSync(probe, "wx");
  try {
    fs.writeFileSync(fd, "KomaSort");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
    fs.unlinkSync(probe);
  }
  return dir;
}

function catalogState(file: string) {
  const main = checked(file);
  const wal = checked(file + "-wal");
  const shm = checked(file + "-shm");
  const journal = checked(file + "-journal");
  if (!main) {
    if (wal || shm || journal) throw Error("orphan");
    return;
  }
  if (!main.size) throw Error("corrupt");
  return { main, wal, shm, journal };
}

// Validate only this product's catalog. Never inspect legacy profiles.
export async function prepareCatalog(dir: string): Promise<boolean> {
  if (!checked(dir, true)) throw Error("path");
  catalogState(path.join(dir, "catalog.sqlite"));
  return true;
}
