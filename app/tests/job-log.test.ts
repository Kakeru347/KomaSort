import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { JobLog } from "../desktop/job-log";
import { prepare, execute } from "../desktop/jobs";

test("永続ジョブログは成功・省略・中断・エラーでもパスと自由文を保存しない", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ps-log-private-"));
  const db = new DatabaseSync(path.join(dir, "synthetic.sqlite"));
  t.after(async () => {
    db.close();
    await fs.rm(dir, { recursive: true, force: true });
  });
  db.exec("CREATE TABLE jobs(action TEXT,result TEXT)");
  const src = path.join(dir, "source-private"),
    out = path.join(dir, "destination-private");
  await fs.mkdir(src);
  await fs.mkdir(out);
  await fs.writeFile(path.join(src, "private-name.jpg"), "synthetic");
  const job = await prepare(src, [out], "", "ingest", []);
  const audit = new JobLog("ingest", 1, 1, 0);
  const record = (outcome: Parameters<JobLog["record"]>[0]) =>
    audit.record(outcome);
  const run = (signal = new AbortController().signal) =>
    execute(job, () => {}, signal, record);
  await run();
  await run();
  await fs.writeFile(path.join(src, "private-name.jpg"), "changed");
  job.rename = true;
  const error = Object.assign(
    Error(
      "C:\\Users\\private\\secret.jpg \\\\server\\share\\secret /home/private/photo",
    ),
    { code: "EIO" },
  );
  const mock = t.mock.method(fs, "link", async () => {
    throw error;
  });
  assert.match((await run())[0], /失敗/);
  mock.mock.restore();
  const controller = new AbortController();
  controller.abort(error);
  await run(controller.signal);
  audit.save(db);
  const rows = db.prepare("SELECT * FROM jobs").all();
  assert.deepEqual(JSON.parse(rows[0].result as string), {
    version: 1,
    items: 1,
    destinations: 1,
    excluded: 0,
    completed: 1,
    skipped: 1,
    failed: 1,
    cancelled: 1,
  });
  const invalid = new JobLog(error.message, NaN, Infinity, -1);
  invalid.record("failed");
  invalid.save(db);
  const persisted = JSON.stringify(db.prepare("SELECT * FROM jobs").all());
  for (const sensitive of [
    src,
    out,
    "private",
    "secret",
    "server",
    "photo",
    "Users",
  ])
    assert.ok(!persisted.includes(sensitive));
  assert.equal(
    db.prepare("SELECT action FROM jobs LIMIT 1 OFFSET 1").get()?.action,
    "unknown",
  );
});
