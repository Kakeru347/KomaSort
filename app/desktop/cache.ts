import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { publishExclusive } from "./publish";
import { reason, read, guard } from "./files";
import { render } from "./image";
import type { Photo } from "../src/model";
import type { Catalog, Progress } from "./catalog";
const previewKey = /^[a-f0-9]{64}-v1-(384|0)\.jpg$/;

// Only a direct child with the exact generated name and no other links
// may be removed. Recheck its identity when acting on a saved cleanup.
async function preview(dir: string, key: string) {
  if (!previewKey.test(key)) throw Error("path");
  try {
    const st = await fs.lstat(path.join(dir, key), { bigint: true });
    if (!st.isFile() || st.nlink !== 1n) throw Error("link");
    return {
      size: Number(st.size),
      identity: [st.dev, st.ino, st.birthtimeNs, st.mtimeNs, st.size].join(":"),
    };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw e;
  }
}
export class Queue {
  running = 0;
  waiting: { key?: string; priority: number; run: () => void }[] = [];
  add<T>(priority: number, fn: () => Promise<T>, key?: string) {
    return new Promise<T>((resolve, reject) => {
      const run = () => {
        this.running++;
        fn()
          .then(resolve, reject)
          .finally(() => {
            this.running--;
            this.pump();
          });
      };
      this.waiting.push({ priority, run, key });
      this.pump();
    });
  }
  pump() {
    if (this.running >= 2 || !this.waiting.length) return;
    const best = this.waiting.reduce((a, b) =>
      a.priority >= b.priority ? a : b,
    );
    this.waiting.splice(this.waiting.indexOf(best), 1);
    best.run();
  }
}
export class Cache {
  memory = new Map<string, Buffer>();
  disk = new Map<string, { size: number; identity: string }>();
  pending = new Map<string, Promise<string>>();
  bytes = 0;
  ram = 0;
  generation = 0;
  queue = new Queue();
  cleaning = false;
  private trimming?: Promise<void>;
  constructor(
    public dir: string,
    public cat: Catalog,
  ) {}
  async init() {
    await fs.mkdir(this.dir, { recursive: true });
    await guard(this.dir);
    const pending = this.cat.pendingPreviews();
    for (const key of await fs.readdir(this.dir)) {
      if (!previewKey.test(key)) continue;
      // A replacement at an interrupted deletion's path is not our file.
      const stat = await preview(this.dir, key).catch(() => undefined);
      if (!stat || (pending.has(key) && pending.get(key) !== stat.identity))
        continue;
      this.disk.set(key, stat);
      this.bytes += stat.size;
    }
    await this.trim();
  }
  async trim(clear = false) {
    if (clear)
      return this.exclusive(async () => {
        this.memory.clear();
        this.ram = 0;
        await this.evict(true);
      });
    if (this.cleaning || this.bytes <= this.cat.settings.limit * 1048576)
      return;
    this.trimming ??= this.evict(false).finally(() => {
      this.trimming = undefined;
    });
    return this.trimming;
  }
  private async evict(clear: boolean) {
    let failed = false;
    for (const [key, stat] of [...this.disk]) {
      if (!clear && this.bytes <= this.cat.settings.limit * 1048576) break;
      try {
        await this.unlink(key, stat.identity);
      } catch {
        failed = true;
      }
    }
    if (clear && failed) throw Error("conflict");
  }
  private forgetDisk(key: string) {
    this.bytes -= this.disk.get(key)?.size ?? 0;
    this.disk.delete(key);
  }
  private async unlink(key: string, identity: string) {
    await guard(this.dir);
    const current = await preview(this.dir, key);
    if (current) {
      if (current.identity !== identity) throw Error("conflict");
      await fs.unlink(path.join(this.dir, key));
    }
    // Keep failures in the index so they are still counted and retryable.
    this.forgetDisk(key);
    return current?.size ?? 0;
  }
  private async exclusive<T>(work: () => Promise<T>) {
    if (this.cleaning) throw Error("conflict");
    this.cleaning = true;
    this.generation++;
    this.ahead?.abort();
    try {
      // A write may already have passed its generation check.
      await Promise.allSettled([...this.pending.values(), this.trimming]);
      return await work();
    } finally {
      this.cleaning = false;
    }
  }
  private async inspectSession(sid: string, reconcile = false) {
    const { owned, other } = this.cat.previewRefs(sid);
    const files = new Map<string, string>();
    let bytes = 0,
      shared = 0,
      unknown = 0;
    await guard(this.dir);
    const present = new Set(await fs.readdir(this.dir));
    if (reconcile) {
      // Updates to the disk index must only happen under the cleanup lock.
      for (const key of this.disk.keys())
        if (!present.has(key)) this.forgetDisk(key);
    }
    for (const key of present) {
      const hash = key.slice(0, 64);
      if (!owned.has(hash) || !previewKey.test(key)) continue;
      try {
        const stat = await preview(this.dir, key);
        if (!stat) continue;
        if (stat.identity !== this.disk.get(key)?.identity)
          throw Error("conflict");
        bytes += stat.size;
        if (other.has(hash)) shared += stat.size;
        else files.set(key, stat.identity);
      } catch {
        unknown++;
      }
    }
    return { bytes, shared, unknown, files };
  }
  async usage(sid: string) {
    const { bytes, shared, unknown } = await this.inspectSession(sid);
    return { bytes, shared, unknown };
  }
  pendingCleanup() {
    return this.cat.pendingPreviews().size;
  }
  async cleanup(sid: string, mode: "cache" | "session") {
    if (!sid || (mode !== "cache" && mode !== "session"))
      throw Error("conflict");
    return this.exclusive(async () => {
      const { files, unknown } = await this.inspectSession(sid, true);
      const { owned, other } = this.cat.previewRefs(sid);
      if (mode === "session") {
        if (unknown) throw Error("link");
        this.cat.removeWithPreviews(sid, files);
      }
      for (const [key, buffer] of this.memory) {
        const hash = key.slice(0, 64);
        if (owned.has(hash) && !other.has(hash)) {
          this.memory.delete(key);
          this.ram -= buffer.length;
        }
      }
      const result = await this.erase(
        files,
        mode === "cache" ? sid : undefined,
      );
      result.failed += unknown;
      return result;
    });
  }
  async retryCleanup() {
    return this.exclusive(() => this.erase(this.cat.pendingPreviews()));
  }
  private async erase(files: Map<string, string>, sid?: string) {
    const { owned, other } = this.cat.previewRefs(sid);
    let removed = 0,
      remaining = 0,
      failed = 0;
    const done: string[] = [];
    for (const [key, identity] of files) {
      const hash = key.slice(0, 64);
      try {
        // A new session can claim a previously orphaned key before retry.
        if (!other.has(hash) && (sid === undefined || owned.has(hash)))
          removed += await this.unlink(key, identity);
        done.push(key);
      } catch {
        failed++;
        const current = await guard(this.dir)
          .then(() => preview(this.dir, key))
          .catch(() => undefined);
        remaining += current?.size ?? 0;
      }
    }
    if (sid === undefined) {
      try {
        this.cat.finishPreviews(done);
      } catch {
        // The session removal has already committed. Keep the renderer in
        // sync and report unacknowledged entries as requiring a retry.
        failed += done.length;
      }
    }
    return { removed, remaining, failed };
  }
  private ahead?: AbortController;
  async prefetch(id?: string) {
    this.ahead?.abort();
    if (!id || this.queue.waiting.length >= 3) return;
    const controller = new AbortController();
    this.ahead = controller;
    await this.get(id, true, 0, controller.signal);
  }
  // The catalog supplies an already validated source before committing its row.
  async seed(
    photo: Photo,
    source: Buffer,
    signal: AbortSignal,
    extracted: boolean,
  ) {
    const result = await this.get(photo.id, false, 1, signal, {
      photo,
      source,
      extracted,
    });
    if (!result && !signal.aborted) photo.preview = "生成済";
  }
  async get(
    id: string,
    full = false,
    priority = 1,
    signal?: AbortSignal,
    seed?: { photo: Photo; source: Buffer; extracted: boolean },
  ): Promise<string> {
    if (this.cleaning) return "中断";
    const p = seed?.photo ?? this.cat.photo(id);
    if (p.issue || p.error) return p.issue || p.error || "読取不可";
    if (!/^[a-f0-9]{64}$/.test(p.hash)) return "読取不可";
    const size = full ? 0 : 384,
      key = `${p.hash}-v1-${size}.jpg`,
      gen = this.generation;
    const existing = this.pending.get(key);
    if (existing) {
      const queued = this.queue.waiting.find((job) => job.key === key);
      if (queued) queued.priority = Math.max(priority, queued.priority);
      const result = await existing;
      if (
        (!result || result === "中断") &&
        priority > 0 &&
        !seed &&
        !signal?.aborted &&
        gen === this.generation
      )
        return this.get(id, full, priority, signal);
      return result;
    }
    const work = this.queue.add(
      priority,
      async () => {
        if (signal?.aborted || gen !== this.generation) return "中断";
        try {
          const dest = path.join(this.dir, key);
          let b = this.memory.get(key);
          const entry = this.disk.get(key);
          if (entry) {
            this.disk.delete(key);
            this.disk.set(key, entry);
            if (!b) {
              try {
                const current = await preview(this.dir, key);
                if (current?.identity !== entry.identity) throw Error("conflict");
                b = await read(dest);
                // Metadata alone can accept a truncated JPEG. Decode all pixels.
                if (b.length < 4 || b.readUInt16BE() !== 0xffd8 || b.readUInt16BE(b.length - 2) !== 0xffd9)
                  throw Error("format");
                await sharp(b, { failOn: "warning", limitInputPixels: 100_000_000 })
                  .timeout({ seconds: 18 }).raw().toBuffer();
              } catch {
                b = undefined;
                // Only discard the exact cache file indexed by this instance.
                await this.unlink(key, entry.identity);
              }
            }
          }
          if (!b) {
            b = await render(
              seed?.source ?? (await read(this.cat.file(p), p.hash)),
              p.ext,
              p.orientation,
              size,
              full ? 94 : 82,
              seed?.extracted,
            );
            if (signal?.aborted || this.generation !== gen) return "中断";
            if (this.generation === gen) {
              await guard(this.dir);
              const temp = `${dest}.${randomUUID()}.part`;
              try {
                const handle = await fs.open(temp, "wx");
                try {
                  await handle.writeFile(b);
                  await handle.sync();
                } finally {
                  await handle.close();
                }
                if (signal?.aborted || this.generation !== gen) return "中断";
                await publishExclusive(temp, dest);
                // Hard-link publication has two names until temp is removed.
                await fs.unlink(temp).catch(() => {});
                  const stat = await preview(this.dir, key);
                  if (!stat) throw Error("read");
                  this.forgetDisk(key);
                  this.disk.set(key, stat);
                  this.bytes += stat.size;
                  await this.trim();
              } catch {
                // Cache storage failure must not prevent a valid memory preview.
              } finally {
                await fs.unlink(temp).catch(() => {});
              }
            }
          }
          if (signal?.aborted || this.generation !== gen) return "中断";
          if (this.generation === gen) {
            if (!this.memory.delete(key)) this.ram += b.length;
            this.memory.set(key, b);
            for (const [k, v] of this.memory) {
              if (this.ram <= 64 * 1048576) break;
              this.memory.delete(k);
              this.ram -= v.length;
            }
            if (!seed && !full && p.preview !== "生成済")
              this.cat.update(id, { preview: "生成済" });
          }
          if (this.generation !== gen) return "中断";
          return seed || priority === 0
            ? ""
            : `data:image/jpeg;base64,${b.toString("base64")}`;
        } catch (e) {
          return reason(e);
        }
      },
      key,
    );
    this.pending.set(key, work);
    try {
      const res = await work;
      return res;
    } finally {
      this.pending.delete(key);
    }
  }
  async warm(sid: string, tick: Progress, signal: AbortSignal) {
    const photos = this.cat.photos(sid);
    let i = 0,
      done = 0;
    const worker = async () => {
      while (i < photos.length && !signal.aborted) {
        const p = photos[i++];
        await this.get(p.id, false, 0, signal);
        done++;
        if (done % 20 === 0 || done === 1)
          tick({ message: "サムネイル生成", done, total: photos.length });
      }
    };
    await Promise.all([worker(), worker()]);
  }
}
