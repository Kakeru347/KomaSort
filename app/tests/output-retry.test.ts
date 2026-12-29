import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execute, prepare } from "../desktop/jobs";

test("出力照合失敗後に再試行できる", async (t) => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "ps-retry-"));
  const root = path.join(base, "source"),
    dest = path.join(base, "dest");
  await fs.mkdir(root);
  await fs.mkdir(dest);
  await fs.writeFile(path.join(root, "a.jpg"), "synthetic");
  const job = await prepare(root, [dest], "", "ingest", []);
  const out = path.join(dest, "a.jpg");
  const open = fs.open;
  const mock = t.mock.method(
    fs,
    "open",
    async (file: string, flags: string) => {
      if (
        file.startsWith(out + ".") &&
        file.endsWith(".part") &&
        flags === "r"
      ) {
        await fs.writeFile(file, "damaged");
        throw Object.assign(Error("injected failure"), { code: "EIO" });
      }
      return open(file, flags);
    },
  );
  try {
    const logs = await execute(job, () => {}, new AbortController().signal);
    assert.match(logs[0], /失敗/);
    mock.mock.restore();
    assert.deepEqual(await fs.readdir(dest), []);
    assert.match(
      (await execute(job, () => {}, new AbortController().signal))[0],
      /検証完了/,
    );
    assert.equal(await fs.readFile(out, "utf8"), "synthetic");
    assert.equal(
      await fs.readFile(path.join(root, "a.jpg"), "utf8"),
      "synthetic",
    );
  } finally {
    mock.mock.restore();
    await fs.rm(base, { recursive: true, force: true });
  }
});

test("公開時の競合ファイルを保護し、別名で再試行できる", async (t) => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "ps-race-"));
  const root = path.join(base, "source"),
    dest = path.join(base, "dest");
  await fs.mkdir(root);
  await fs.mkdir(dest);
  const source = path.join(root, "a.jpg"),
    out = path.join(dest, "a.jpg");
  await fs.writeFile(source, "synthetic");
  const job = await prepare(root, [dest], "", "ingest", []);
  const signal = new AbortController().signal;
  const link = fs.link;
  const mock = t.mock.method(
    fs,
    "link",
    async (existing: string, target: string) => {
      await fs.writeFile(target, "concurrent", { flag: "wx" });
      return link(existing, target);
    },
  );
  try {
    assert.match((await execute(job, () => {}, signal))[0], /失敗/);
    mock.mock.restore();
    assert.equal(await fs.readFile(out, "utf8"), "concurrent");
    assert.match((await execute(job, () => {}, signal))[0], /失敗/);
    assert.equal(await fs.readFile(out, "utf8"), "concurrent");
    job.rename = true;
    assert.match(
      (await execute(job, () => {}, signal))[0],
      /検証完了.*a_1.jpg/,
    );
    assert.equal(await fs.readFile(out, "utf8"), "concurrent");
    assert.equal(
      await fs.readFile(path.join(dest, "a_1.jpg"), "utf8"),
      "synthetic",
    );
    assert.equal(await fs.readFile(source, "utf8"), "synthetic");
  } finally {
    mock.mock.restore();
    await fs.rm(base, { recursive: true, force: true });
  }
});

test(
  "ハードリンク不可でも Windows の非上書き移動で確定する",
  { skip: process.platform !== "win32" },
  async (t) => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), "ps-nolink-"));
    const root = path.join(base, "source"),
      dest = path.join(base, "dest");
    await fs.mkdir(root);
    await fs.mkdir(dest);
    await fs.writeFile(path.join(root, "a.jpg"), "synthetic");
    const job = await prepare(root, [dest], "", "ingest", []);
    const signal = new AbortController().signal;
    const mock = t.mock.method(fs, "link", async () => {
      throw Object.assign(Error("unsupported"), { code: "ENOTSUP" });
    });
    try {
      assert.match((await execute(job, () => {}, signal))[0], /検証完了/);
      assert.equal(
        await fs.readFile(path.join(dest, "a.jpg"), "utf8"),
        "synthetic",
      );
      assert.deepEqual(await fs.readdir(dest), ["a.jpg"]);
      assert.equal(
        await fs.readFile(path.join(root, "a.jpg"), "utf8"),
        "synthetic",
      );
    } finally {
      mock.mock.restore();
      await fs.rm(base, { recursive: true, force: true });
    }
  },
);

test(
  "Windows 代替移動の競合は相手を保護し、別名で再試行できる",
  { skip: process.platform !== "win32" },
  async (t) => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), "ps-nolink-race-"));
    const root = path.join(base, "source"),
      dest = path.join(base, "dest");
    await fs.mkdir(root);
    await fs.mkdir(dest);
    const name = "日本語'$(test).jpg",
      out = path.join(dest, name);
    await fs.writeFile(path.join(root, name), "synthetic");
    const job = await prepare(root, [dest], "", "ingest", []);
    const signal = new AbortController().signal;
    let inject = true;
    const mock = t.mock.method(fs, "link", async () => {
      if (inject) {
        inject = false;
        await fs.writeFile(out, "concurrent", { flag: "wx" });
      }
      throw Object.assign(Error("unsupported"), { code: "ENOTSUP" });
    });
    try {
      assert.match((await execute(job, () => {}, signal))[0], /失敗/);
      assert.equal(await fs.readFile(out, "utf8"), "concurrent");
      job.rename = true;
      assert.match((await execute(job, () => {}, signal))[0], /検証完了/);
      assert.equal(await fs.readFile(out, "utf8"), "concurrent");
      assert.equal(
        await fs.readFile(path.join(dest, "日本語'$(test)_1.jpg"), "utf8"),
        "synthetic",
      );
      assert.equal(
        await fs.readFile(path.join(root, name), "utf8"),
        "synthetic",
      );
    } finally {
      mock.mock.restore();
      await fs.rm(base, { recursive: true, force: true });
    }
  },
);

test(
  "Windows 代替移動が失敗しても最終名を残さず再試行できる",
  { skip: process.platform !== "win32" },
  async (t) => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), "ps-nolink-fail-"));
    const root = path.join(base, "source"),
      dest = path.join(base, "dest");
    await fs.mkdir(root);
    await fs.mkdir(dest);
    await fs.writeFile(path.join(root, "a.jpg"), "synthetic");
    const job = await prepare(root, [dest], "", "ingest", []);
    const signal = new AbortController().signal;
    let fail = true;
    const mock = t.mock.method(fs, "link", async (source: string) => {
      if (fail) {
        fail = false;
        await fs.unlink(source);
      }
      throw Object.assign(Error("unsupported"), { code: "ENOTSUP" });
    });
    try {
      assert.match((await execute(job, () => {}, signal))[0], /失敗/);
      assert.deepEqual(await fs.readdir(dest), []);
      assert.match((await execute(job, () => {}, signal))[0], /検証完了/);
      assert.equal(
        await fs.readFile(path.join(dest, "a.jpg"), "utf8"),
        "synthetic",
      );
    } finally {
      mock.mock.restore();
      await fs.rm(base, { recursive: true, force: true });
    }
  },
);

test(
  "照合失敗後もハードリンク非対応のまま再試行できる",
  { skip: process.platform !== "win32" },
  async (t) => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), "ps-nolink-verify-"));
    const root = path.join(base, "source"),
      dest = path.join(base, "dest");
    await fs.mkdir(root);
    await fs.mkdir(dest);
    await fs.writeFile(path.join(root, "a.jpg"), "synthetic");
    const job = await prepare(root, [dest], "", "ingest", []);
    const out = path.join(dest, "a.jpg"),
      open = fs.open;
    let fail = true;
    const readMock = t.mock.method(
      fs,
      "open",
      async (file: string, flags: string) => {
        if (
          fail &&
          flags === "r" &&
          file.startsWith(out + ".") &&
          file.endsWith(".part")
        ) {
          fail = false;
          await fs.writeFile(file, "damaged");
        }
        return open(file, flags);
      },
    );
    const linkMock = t.mock.method(fs, "link", async () => {
      throw Object.assign(Error("unsupported"), { code: "ENOTSUP" });
    });
    try {
      const signal = new AbortController().signal;
      assert.match((await execute(job, () => {}, signal))[0], /失敗/);
      assert.deepEqual(await fs.readdir(dest), []);
      assert.match((await execute(job, () => {}, signal))[0], /検証完了/);
      assert.equal(await fs.readFile(out, "utf8"), "synthetic");
      assert.equal(
        await fs.readFile(path.join(root, "a.jpg"), "utf8"),
        "synthetic",
      );
    } finally {
      readMock.mock.restore();
      linkMock.mock.restore();
      await fs.rm(base, { recursive: true, force: true });
    }
  },
);
