import fs from "node:fs/promises";
import path from "node:path";
import { MAX, sha } from "./image";
export const extOf = (name: string) =>
  name.split(".").pop()!.toUpperCase().replace(/^JPG$/, "JPEG");
export function safe(root: string, rel: string) {
  if (
    !path.isAbsolute(root) ||
    !rel ||
    rel
      .split(/[\\/]/)
      .some(
        (s) =>
          !s ||
          s === "." ||
          s === ".." ||
          /[:*?"<>|]|[ .]$/.test(s) ||
          /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s),
      )
  )
    throw Error("path");
  const file = path.resolve(root, rel);
  if (path.relative(root, file).startsWith("..") || file.length > 32000)
    throw Error("path");
  return file;
}
export async function guard(file: string) {
  if (
    (await fs.realpath(file)).toLowerCase() !==
      path.resolve(file).toLowerCase() ||
    (await fs.lstat(file)).isSymbolicLink()
  )
    throw Error("link");
  return file;
}
export async function mkdir(root: string, rel: string) {
  await guard(root);
  let dir = root;
  for (const segment of rel.split("/").slice(0, -1)) {
    dir = safe(dir, segment);
    try {
      await fs.mkdir(dir);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
    await guard(dir);
  }
  return safe(root, rel);
}
export async function read(file: string, hash?: string) {
  await guard(file);
  const f = await fs.open(file, "r");
  try {
    const st = await f.stat();
    if (!st.isFile() || st.size > MAX) throw Error("size");
    const b = Buffer.alloc(st.size);
    let i = 0;
    while (i < b.length) {
      const n = (await f.read(b, i, b.length - i, i)).bytesRead;
      if (!n) throw Error("read");
      i += n;
    }
    if (hash && sha(b) !== hash) throw Error("changed");
    return b;
  } finally {
    await f.close();
  }
}
export async function walk(root: string, deep: boolean, exclude?: string) {
  // A recursive scan of a drive containing the app must not index its own thumbnails.
  if (exclude) {
    const rel = path.relative(exclude, root);
    if (
      !rel ||
      (!path.isAbsolute(rel) &&
        rel !== ".." &&
        !rel.startsWith(".." + path.sep))
    )
      throw Error("path");
  }
  const files: string[] = [],
    problems: string[] = [],
    excluded: string[] = [];
  async function visit(rel: string) {
    const dir = rel ? safe(root, rel) : root;
    try {
      await guard(dir);
      for (const item of await fs.readdir(dir, { withFileTypes: true })) {
        const name = (rel ? rel + "/" : "") + item.name;
        if (exclude && path.relative(exclude, path.join(dir, item.name)) === "")
          continue;
        if (item.isSymbolicLink()) {
          problems.push(name);
          continue;
        }
        if (deep && item.isDirectory()) await visit(name);
        else if (
          item.isFile() &&
          /\.(jpe?g|arw|nef|cr3|png|dng|raf|cr2|orf|heic|rw2|tiff?|webp)$/i.test(
            name,
          )
        )
          files.push(name);
        else if (item.isFile()) excluded.push(name);
      }
    } catch {
      if (!rel) throw Error("offline");
      problems.push(rel);
    }
  }
  await visit("");
  return { files, problems, excluded };
}
export function reason(e: unknown) {
  const key = (e as NodeJS.ErrnoException)?.code || (e as Error)?.message;
  return (
    (
      {
        name: "セッション名を入力してください。",
        schema: "対応していない、または破損したカタログです。バックアップを確認してください。",
        session: "セッションが見つかりません。一覧に戻って確認してください。",
        size: "サイズ上限超過",
        changed: "内容変更・再スキャンが必要",
        offline: "フォルダー切断またはアクセス拒否",
        link: "リンクは対象外",
        linkUnsupported: "保存先で安全な出力に必要なハードリンクが使えません",
        path: "無効なパス",
        format: "非対応形式",
        raw: "埋込 JPEG なし",
        ENOENT: "欠損・切断",
        EPERM: "アクセス拒否",
        EACCES: "アクセス拒否",
        EEXIST: "同名あり",
        ENOSPC: "空き容量不足",
        cancel: "中断",
        conflict: "競合・再確認が必要",
      } as Record<string, string>
    )[key] || "破損・読取失敗または処理上限超過"
  );
}
