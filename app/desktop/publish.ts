import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const runFile = promisify(execFile);

// Publish a completed temporary file without replacing any existing name.
export async function publishExclusive(source: string, target: string) {
  // Never treat an actual directory or a link as an unsupported filesystem.
  const sourceStat = await fs.lstat(source);
  if (!sourceStat.isFile() || sourceStat.nlink !== 1) throw Error("link");
  try {
    await fs.link(source, target);
    return;
  } catch (e) {
    if (
      ![
        "ENOTSUP",
        "EOPNOTSUPP",
        "ENOSYS",
        "EPERM",
        "EACCES",
        "EINVAL",
        // Observed for same-directory regular files on Windows exFAT.
        "EISDIR",
      ].includes((e as NodeJS.ErrnoException).code || "")
    )
      throw e;
  }
  if (
    process.platform !== "win32" ||
    !process.env.SystemRoot ||
    path.dirname(source) !== path.dirname(target)
  )
    throw Error("linkUnsupported");
  try {
    await runFile(
      path.join(
        process.env.SystemRoot,
        "System32",
        "WindowsPowerShell",
        "v1.0",
        "powershell.exe",
      ),
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "[System.IO.File]::Move($env:KOMASORT_MOVE_SOURCE, $env:KOMASORT_MOVE_TARGET)",
      ],
      {
        windowsHide: true,
        env: {
          ...process.env,
          KOMASORT_MOVE_SOURCE: source,
          KOMASORT_MOVE_TARGET: target,
        },
      },
    );
  } catch (e) {
    // This check only classifies a failure; it never authorizes replacement.
    if (
      await fs.lstat(target).then(
        () => true,
        () => false,
      )
    )
      throw Error("conflict");
    throw e;
  }
}
