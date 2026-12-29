import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { publishExclusive } from "./publish";
import type { JobOutcome } from "./job-log";
import { states, raw, type Photo, type Plan } from "../src/model";
import { safe, walk, read, guard, mkdir, reason } from "./files";
import { render, sha } from "./image";
import type { Progress } from "./catalog";
import { optional, rating, writeSide } from "./xmp";
export function csv(rows: unknown[][], original = false) {
  return (
    "\ufeff" +
    rows
      .map((row) =>
        row
          .map((v) => {
            let s = String(v ?? "");
            if (!original && /^(?:[\t\r\n]|\s*[=+@\-＝＋－＠])/.test(s))
              s = "'" + s;
            return '"' + s.replaceAll('"', '""') + '"';
          })
          .join(","),
      )
      .join("\r\n") +
    "\r\n"
  );
}
export function selection(items: Photo[], original = false) {
  return csv(
    [
      [
        "ファイル名",
        "相対パス",
        "評価",
        "星",
        "撮影日時",
        "時差",
        "カメラ",
        "レンズ",
        "焦点距離mm",
        "ISO",
        "露光秒",
        "F値",
        "確認事項",
      ],
      ...items.map((p) => [
        p.name,
        p.rel,
        states[p.status],
        p.stars,
        p.time,
        p.zone,
        p.camera,
        p.lens,
        p.mm,
        p.iso,
        p.sec,
        p.f,
        p.issue || p.error,
      ]),
    ],
    original,
  );
}
export const side = (file: string) => file.replace(/\.[^.]+$/, ".xmp");
export async function exists(file: string) {
  try {
    await fs.lstat(file);
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw e;
  }
}
function separate(a: string, b: string) {
  const d = path.relative(a, b);
  return path.isAbsolute(d) || d === ".." || d.startsWith(".." + path.sep);
}
export type Job = Plan & {
  sub: string;
  items: Photo[];
  rename: boolean;
  size: number;
  quality: number;
  prior: Record<string, string>;
  sources: Record<string, string>;
  problems: string[];
};
export async function prepare(
  root: string,
  dest: string[],
  sub: string,
  action: string,
  items: Photo[],
  rename = false,
  size = 2048,
  quality = 85,
  storageDir?: string,
): Promise<Job> {
  if (
    !dest.length ||
    !["copy", "sns", "ingest", "xmp"].includes(action) ||
    !Number.isInteger(size) ||
    size < 1 ||
    size > 12000 ||
    !Number.isInteger(quality) ||
    quality < 1 ||
    quality > 100
  )
    throw Error("format");
  for (const [i, d] of dest.entries()) {
    await guard(d);
    const target = sub ? safe(d, sub) : d;
    if (storageDir && !separate(storageDir, target)) throw Error("path");
    for (const other of [
      root,
      ...dest.slice(0, i).map((x) => (sub ? safe(x, sub) : x)),
    ])
      if (!separate(other, target) || !separate(target, other))
        throw Error("path");
  }
  const list =
    action === "ingest"
      ? await walk(root, true, storageDir)
      : { files: items.map((p) => p.rel), problems: [], excluded: [] };
  const job: Job = {
    root,
    dest,
    action,
    items,
    sub,
    rename,
    size,
    quality,
    files: [],
    free: [],
    bytes: 0,
    conflicts: [],
    prior: {},
    sources: {},
    problems: [...list.problems, ...list.excluded],
  };
  for (const dir of dest) {
    const stats = await fs.statfs(dir);
    job.free.push(stats.bavail * stats.bsize);
  }
  const known = new Set<string>();
  for (const [i, rel] of list.files.entries()) {
    const p = items[i],
      file = safe(root, rel);
    if (
      p?.issue ||
      (action === "xmp" && !raw(p.ext)) ||
      (action === "sns" && !["JPEG", "PNG"].includes(p.ext))
    )
      throw Error("format");
    const bytes = (await fs.stat(await guard(file))).size;
    job.bytes += bytes;
    job.files.push({ rel, size: bytes, hash: p?.hash });
    for (const dir of dest) {
      const out = safe(dir, output(job, rel));
      if (known.has(out.toLowerCase())) throw Error("conflict");
      known.add(out.toLowerCase());
      if (action === "xmp") {
        const b = await optional(out),
          src = await optional(side(file));
        job.prior[rel] = b ? sha(b) : "";
        job.sources[rel] = src ? sha(src) : "";
        const old = rating((b || src)?.toString("utf8")).old;
        job.conflicts.push(
          rel +
            "  " +
            (old ?? "なし") +
            " → ★" +
            p.stars +
            (b
              ? "  既存出力先を保持・バックアップと別名XMPを作成（手動確認）"
              : src
                ? "  既存XMPを複製"
                : "  新規"),
        );
      } else if (await exists(out)) job.conflicts.push(out);
    }
  }
  return job;
}
function output(j: Job, rel: string) {
  return (
    (j.sub ? j.sub + "/" : "") +
    (j.action === "xmp"
      ? side(rel)
      : j.action === "sns"
        ? rel + ".sns.jpg"
        : rel)
  );
}
async function verified(
  dest: string,
  b: Buffer,
  rename: boolean,
  signal: AbortSignal,
) {
  const hash = sha(b),
    ext = path.extname(dest);
  let out = dest;
  for (let i = 1; await exists(out); i++) {
    if (sha(await read(out)) === hash) return "同一・スキップ";
    if (!rename || i > 999) throw Error("conflict");
    out = dest.slice(0, -ext.length) + "_" + i + ext;
  }
  const tmp = out + "." + randomUUID() + ".part";
  const handle = await fs.open(tmp, "wx");
  try {
    try {
      await handle.writeFile(b);
      await handle.sync();
    } finally {
      await handle.close();
    }
    if (sha(await read(tmp)) !== hash) throw Error("verify");
    signal.throwIfAborted();
    // Publish the already verified file without replacing an existing path.
    // Copying to the final name would expose an incomplete file on failure;
    // a later unlink cannot safely distinguish it from a concurrent replacement.
    await publishExclusive(tmp, out);
    return "検証完了 " + path.basename(out);
  } finally {
    await fs.unlink(tmp).catch(() => {});
  }
}
export async function execute(
  j: Job,
  tick: Progress,
  signal: AbortSignal,
  record: (outcome: JobOutcome) => void = () => {},
) {
  const logs = [
    ...(j.problems.length ? [`コピー・出力対象外 ${j.problems.length} 件（コピーされていません）`] : []),
    ...j.problems.map((r) => `対象外 ${r}  [${path.extname(r) || "拡張子なし／フォルダー"}]`),
  ];
  let done = 0;
  for (const [i, f] of j.files.entries()) {
    for (const [index, dir] of j.dest.entries()) {
      if (signal.aborted) {
        record("cancelled");
        return [
          ...logs,
          "中断・未処理 " + (j.files.length * j.dest.length - done) + " 件",
        ];
      }
      let result = "";
      try {
        const file = safe(j.root, f.rel),
          data = await read(file, f.hash),
          out = await mkdir(dir, output(j, f.rel));
        if (j.action === "xmp") {
          const src = await optional(side(file)),
            b = await optional(out);
          if ((src ? sha(src) : "") !== j.sources[f.rel])
            throw Error("conflict");
          const saved = await writeSide(
            out,
            j.prior[f.rel],
            rating((b || src)?.toString("utf8"), j.items[i].stars).xml,
          );
          result = saved.separate
            ? "既存XMP保持・別名保存（競合回避・手動確認） " +
              path.basename(saved.file)
            : "試験XMP出力済";
        } else {
          const b =
            j.action === "sns"
              ? await render(
                  data,
                  j.items[i].ext,
                  j.items[i].orientation,
                  j.size,
                  j.quality,
                )
              : data;
          result = await verified(out, b, j.rename, signal);
        }
        record(result === "同一・スキップ" ? "skipped" : "completed");
      } catch (e) {
        record("failed");
        result = "失敗 " + reason(e);
      }
      logs.push((index ? "予備" : "保存") + "  " + f.rel + "  " + result);
      tick({
        message: "出力・照合中",
        done: ++done,
        total: j.files.length * j.dest.length,
      });
    }
  }
  return logs;
}
