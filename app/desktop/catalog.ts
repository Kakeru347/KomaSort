import { DatabaseSync, backup } from "node:sqlite";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { inspect, sha, source } from "./image";
import { extOf, guard, walk, read, safe, reason } from "./files";
import {
  groups,
  initialRating,
  filename,
  defaults,
  type Rating,
  type Session,
  type Photo,
  type Settings,
  type Task,
} from "../src/model";
export type Progress = (t: Task) => void;
export type ScanOptions = {
  token: string;
  seed: (
    p: Photo,
    src: Buffer,
    signal: AbortSignal,
    extracted: boolean,
  ) => Promise<void>;
};
export class Catalog {
  db: DatabaseSync;
  settings: Settings;
  constructor(
    file: string,
    private readonly storageDir?: string,
  ) {
    const existed = fs.existsSync(file);
    if (existed && !fs.statSync(file).size) throw Error("corrupt");
    this.db = new DatabaseSync(file);
    const db = this.db;
    const v = Number(db.prepare("PRAGMA user_version").get()!.user_version);
    if (v > 1 || db.prepare("PRAGMA quick_check").get()!.quick_check !== "ok")
      throw Error("schema");
    if (v === 0) {
      if (existed) {
        if (
          !db
            .prepare("SELECT name FROM sqlite_master WHERE name='sessions'")
            .get()
        )
          throw Error("schema");
        db.prepare("VACUUM INTO ?").run(file + ".before-v1-" + Date.now());
      }
      db.exec(`BEGIN;
 CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,data TEXT);
 CREATE TABLE IF NOT EXISTS photos(id TEXT PRIMARY KEY,sid TEXT REFERENCES sessions ON DELETE CASCADE,k TEXT,data TEXT,UNIQUE(sid,k));
 CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY,sid TEXT REFERENCES sessions ON DELETE CASCADE,stamp TEXT DEFAULT CURRENT_TIMESTAMP,before TEXT,after TEXT);
 CREATE TABLE IF NOT EXISTS jobs(stamp TEXT DEFAULT CURRENT_TIMESTAMP,action TEXT,result TEXT);
 CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY,data TEXT);
 PRAGMA user_version=1;COMMIT;`);
    }
    db.exec(
      "PRAGMA foreign_keys=ON;PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL",
    );
    // The session and its ratings must be gone before we unlink any previews.
    // Keep only cache keys and file identities for a possible manual retry.
    db.exec(
      "CREATE TABLE IF NOT EXISTS preview_cleanup(k TEXT PRIMARY KEY, identity TEXT NOT NULL)",
    );
    this.settings = {
      ...defaults,
      ...JSON.parse(
        String(
          db.prepare("SELECT data FROM settings WHERE id=1").get()?.data ||
            "{}",
        ),
      ),
      layout: "astryx",
    };
  }
  saveSettings(s: Settings) {
    s = { ...s, layout: "astryx" };
    if (
      !Number.isFinite(s.limit) ||
      s.limit < 1 ||
      s.limit > 65536 ||
      !Number.isFinite(s.threshold) ||
      s.threshold < 0 ||
      s.threshold > 60 ||
      s.keys.length !== defaults.keys.length ||
      new Set(s.keys).size !== s.keys.length ||
      s.keys.some((k) => !k)
    )
      throw Error("conflict");
    this.db.prepare("REPLACE INTO settings VALUES(1,?)").run(JSON.stringify(s));
    this.settings = s;
  }
  backup(to: string) {
    return backup(this.db, to);
  }
  tx<T>(fn: () => T) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const v = fn();
      this.db.exec("COMMIT");
      return v;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  list(): Session[] {
    return this.db
      .prepare(
        "SELECT data FROM sessions ORDER BY json_extract(data,'$.updated') DESC",
      )
      .all()
      .map((r) => JSON.parse(String(r.data)));
  }
  session(id: string) {
    const s = this.list().find((x) => x.id === id);
    if (!s) throw Error("session");
    return s;
  }
  save(s: Session) {
    if (!s.name.trim()) throw Error("name");
    s.id = s.id || randomUUID();
    s.updated = new Date().toISOString();
    s.count = Number(
      this.db.prepare("SELECT count(*) n FROM photos WHERE sid=?").get(s.id)!.n,
    );
    this.db
      .prepare(
        "INSERT INTO sessions VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
      )
      .run(s.id, JSON.stringify(s));
    return s;
  }
  remove(id: string) {
    this.db.prepare("DELETE FROM sessions WHERE id=?").run(id);
  }
  previewRefs(sid?: string) {
    if (sid !== undefined) this.session(sid);
    const owned = new Set<string>(),
      other = new Set<string>();
    for (const row of this.db
      .prepare("SELECT sid,json_extract(data,'$.hash') hash FROM photos")
      .iterate()) {
      // A file never successfully read has no cache identity. Unexpected
      // identities are ambiguous: do not infer that a preview is unshared.
      if (row.hash === "") continue;
      if (typeof row.hash !== "string" || !/^[a-f0-9]{64}$/.test(row.hash))
        throw Error("conflict");
      (sid === row.sid ? owned : other).add(row.hash);
    }
    return { owned, other };
  }
  removeWithPreviews(sid: string, previews: Map<string, string>) {
    this.tx(() => {
      const { owned, other } = this.previewRefs(sid);
      const add = this.db.prepare(
        "INSERT OR REPLACE INTO preview_cleanup(k,identity) VALUES(?,?)",
      );
      for (const [key, identity] of previews) {
        const hash = key.slice(0, 64);
        if (!owned.has(hash) || other.has(hash)) throw Error("conflict");
        add.run(key, identity);
      }
      this.remove(sid);
    });
  }
  pendingPreviews() {
    return new Map(
      this.db
        .prepare("SELECT k,identity FROM preview_cleanup")
        .all()
        .map((r) => [String(r.k), String(r.identity)] as const),
    );
  }
  finishPreviews(keys: string[]) {
    if (!keys.length) return;
    this.tx(() => {
      const done = this.db.prepare("DELETE FROM preview_cleanup WHERE k=?");
      for (const key of keys) done.run(key);
    });
  }
  photos(id: string): Photo[] {
    return this.db
      .prepare("SELECT data FROM photos WHERE sid=? ORDER BY k")
      .all(id)
      .map((r) => JSON.parse(String(r.data)));
  }
  photo(id: string): Photo {
    return JSON.parse(
      String(
        this.db.prepare("SELECT data FROM photos WHERE id=?").get(id)?.data,
      ),
    );
  }
  put(items: Photo[]) {
    const q = this.db.prepare(
      "INSERT INTO photos VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,k=excluded.k",
    );
    for (const p of items)
      q.run(p.id, p.sid, p.rel.toLowerCase(), JSON.stringify(p));
  }
  update(id: string, props: Partial<Photo>) {
    const p = this.photo(id);
    Object.assign(p, props);
    this.put([p]);
    return p;
  }
  change(sid: string, changes: { id: string; value: Partial<Rating> }[]) {
    return this.tx(() => {
      const before: unknown[] = [];
      const updated = changes.map(({ id, value }) => {
        const p = this.photo(id);
        if (p.sid !== sid || p.issue) throw Error("conflict");
        const { status, stars, color, tags, note } = p;
        before.push({ id, value: { status, stars, color, tags, note } });
        for (const k of Object.keys(value))
          if (!Object.hasOwn(initialRating, k)) throw Error("key");
        Object.assign(p, value);
        if (
          !Number.isInteger(p.stars) ||
          p.stars < 0 ||
          p.stars > 5 ||
          !Number.isInteger(p.status) ||
          p.status < 0 ||
          p.status > 3
        )
          throw Error("value");
        return p;
      });
      this.put(updated);
      this.db
        .prepare("INSERT INTO history(sid,before,after) VALUES(?,?,?)")
        .run(sid, JSON.stringify(before), JSON.stringify(changes));
      this.save(this.session(sid));
      return updated;
    });
  }
  undo(sid: string): Photo[] {
    return this.tx(() => {
      const row = this.db
        .prepare("SELECT * FROM history WHERE sid=? ORDER BY id DESC LIMIT 1")
        .get(sid);
      if (!row) return [];
      const items = JSON.parse(String(row.before)).map(
        ({ id, value }: { id: string; value: Rating }) =>
          Object.assign(this.photo(id), value),
      );
      this.put(items);
      this.db.prepare("DELETE FROM history WHERE id=?").run(row.id);
      return items;
    });
  }
  group(sid: string, ids: string[], mode: string) {
    const all = this.photos(sid),
      selected = new Set(ids),
      gid = randomUUID();
    const target = all.find((p) => selected.has(p.id))?.group;
    const merge = new Set(
      all.filter((p) => selected.has(p.id) && p.group).map((p) => p.group),
    );
    for (const p of all) {
      if (mode === "rep" && target && p.group === target) {
        p.rep = selected.has(p.id);
        p.manual = true;
      } else if (mode === "link" && selected.has(p.id)) p.link = gid;
      else if (mode === "unlink" && selected.has(p.id)) delete p.link;
      else if (
        ["group", "merge", "split"].includes(mode) &&
        (selected.has(p.id) ||
          (mode === "merge" && p.group && merge.has(p.group)))
      ) {
        p.manual = true;
        p.group = mode === "split" ? undefined : gid;
        p.rep = false;
      }
    }
    groups(all, this.settings.threshold);
    this.tx(() => this.put(all));
    return all;
  }
  async scan(
    sid: string,
    tick: Progress,
    signal: AbortSignal,
    newRoot?: string,
    options?: ScanOptions,
  ) {
    const s = this.session(sid),
      root = newRoot || s.root;
    if (s.partial && newRoot) throw Error("conflict");
    const progressive = !!options && !newRoot && (s.count === 0 || s.partial);
    if (progressive) this.save({ ...s, partial: true });
    const { files, problems } = await walk(root, s.deep, this.storageDir);
    const old = new Map(this.photos(sid).map((p) => [p.rel.toLowerCase(), p]));
    const items: Photo[] = [];
    // Resume with unread paths first. Revalidate earlier rows by content before
    // declaring completion, even when timestamps and sizes appear unchanged.
    const known = (rel: string) => old.has(rel.toLowerCase());
    const todo = s.partial
      ? [...files.filter((f) => !known(f)), ...files.filter(known)]
      : files;
    const unread = s.partial
      ? files.filter((f) => !known(f)).length
      : files.length;
    const pending: Photo[] = [];
    let previous = performance.now(),
      priorDone = 0;
    const samples = [{ at: previous, n: 0 }];
    const report = (force = false) => {
      const now = performance.now(),
        done = items.length;
      if (
        !force &&
        done !== 1 &&
        done !== 16 &&
        done !== files.length &&
        now - previous < 400 &&
        done - priorDone < 100
      )
        return;
      if (done === priorDone) return;
      previous = now;
      priorDone = done;
      const added = pending.splice(0);
      if (added.length)
        this.tx(() => {
          this.put(added);
          this.save({ ...s, partial: true });
        });
      samples.push({ at: now, n: done });
      while (samples.length > 2 && now - samples[1].at > 30000) samples.shift();
      const span = now - samples[0].at;
      const rate =
        span >= 2000 && done >= 3 ? ((done - samples[0].n) * 1000) / span : 0;
      tick({
        done,
        total: files.length,
        message: progressive
          ? s.partial && done > unread
            ? "登録済みの写真を再確認中"
            : "写真を登録中"
          : "写真を確認中",
        scan: options
          ? {
              sid,
              token: options.token,
              added,
              perMinute: rate ? Math.max(1, Math.round(rate * 60)) : undefined,
              seconds: rate
                ? Math.ceil((files.length - done) / rate)
                : undefined,
            }
          : undefined,
      });
    };
    // Keep at most one previous buffer while reading the next original.
    // Drain the work on cancellation too, before the next session can start.
    const seeds = new Set<Promise<void>>();
    try {
      for (const rel of todo) {
        signal.throwIfAborted();
        const prev = old.get(rel.toLowerCase());
        old.delete(rel.toLowerCase());
        const p: Photo = prev || {
          id: randomUUID(),
          sid,
          rel,
          ext: extOf(rel),
          name: filename(rel),
          size: 0,
          mtime: 0,
          hash: "",
          ...initialRating,
        };
        try {
          const file = safe(root, rel),
            b = await read(file),
            hash = sha(b),
            st = await fs.promises.stat(file);
          if (p.hash && p.hash !== hash) p.issue = "内容変更・旧評価を保護中";
          else {
            delete p.issue;
            Object.assign(p, {
              rel,
              name: filename(rel),
              hash,
              size: b.length,
              mtime: st.mtimeMs,
            });
            let extracted: Buffer | undefined;
            if (!p.kind || p.error) {
              try {
                extracted = await source(b, p.ext);
                Object.assign(p, await inspect(b, p.ext, extracted));
                delete p.error;
              } catch (e) {
                p.error = reason(e);
              }
            }
            if (options && !p.error && !signal.aborted) {
              // Reuse the original buffer (or embedded JPEG slice) in this turn.
              // Preview failures must never invalidate a checked original.
              try {
                const work = options
                  .seed(p, extracted ?? b, signal, !!extracted)
                  .catch(() => {
                    delete p.preview;
                  })
                  .finally(() => seeds.delete(work));
                seeds.add(work);
                if (b.length > 64 * 1048576) await Promise.all(seeds);
                else if (seeds.size >= 2) await Promise.race(seeds);
              } catch {
                delete p.preview;
              }
            }
          }
        } catch (e) {
          // An unplugged volume must not turn the entire tail into missing files.
          if (options)
            await guard(root).catch(() => {
              throw Error("offline");
            });
          p.issue = reason(e);
        }
        items.push(p);
        if (progressive && !prev) pending.push(p);
        report(signal.aborted);
      }
    } finally {
      await Promise.all(seeds);
    }
    if (options)
      await guard(root).catch(() => {
        throw Error("offline");
      });
    if (signal.aborted) report(true);
    signal.throwIfAborted();
    if (newRoot && problems.length) throw Error("conflict");
    if (options && problems.length) {
      // Do not turn an unreadable subtree into a set of deletions.
      const blocked = new Set(problems.map((path) => path.toLowerCase()));
      for (const [key, p] of old) {
        const parts = key.split("/");
        if (
          parts.some((_, i) => blocked.has(parts.slice(0, i + 1).join("/")))
        ) {
          items.push({ ...p, issue: "読取不可・再確認が必要" });
          old.delete(key);
        }
      }
    }
    for (const p of old.values()) {
      p.issue = "欠損・読取不可";
      items.push(p);
    }
    signal.throwIfAborted();
    if (
      newRoot &&
      (!items.length ||
        items.some((p) => p.issue || !p.hash) ||
        items.length !== s.count)
    )
      throw Error("conflict");
    groups(items, this.settings.threshold);
    this.tx(() => {
      const current = new Map(this.photos(sid).map((p) => [p.id, p]));
      for (const p of items) {
        const latest = current.get(p.id);
        if (latest) {
          const { status, stars, color, tags, note, preview } = latest;
          Object.assign(p, {
            status,
            stars,
            color,
            tags,
            note,
            preview: p.preview ?? preview,
          });
        }
      }
      this.put(items);
      this.save({ ...s, root, partial: undefined });
    });
    return { items, problems };
  }
  file(p: Photo) {
    if (p.issue || !p.hash) throw Error("changed");
    return safe(this.session(p.sid).root, p.rel);
  }
}
