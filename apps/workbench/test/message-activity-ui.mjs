import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const directory = fileURLToPath(new URL(".", import.meta.url));
const binary = process.env.MIRADESK_TEST_EXE;
const source = process.env.DAILY_TEST_SOURCE_ELECTRON;
assert.ok(binary || source, "设置 MIRADESK_TEST_EXE 或 DAILY_TEST_SOURCE_ELECTRON");
const profile = mkdtempSync(join(tmpdir(), "daily-message-141-"));
const shots = process.env.DAILY_ACTIVITY_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    /^(systemroot|windir|comspec|pathext|path|programfiles(?:[(]x86[)])?|systemdrive|temp|tmp)$/i.test(name))),
  USERPROFILE: profile, APPDATA: join(profile, "Roaming"), LOCALAPPDATA: join(profile, "Local"),
  ...(binary ? { MIRADESK_TEST_EXE: resolve(binary) } : { DAILY_TEST_SOURCE_ELECTRON: resolve(source) }),
  DAILY_ACTIVITY_141: "1",
};

try {
  const suites = [["routines-ui.mjs", "DAILY_ROUTINE_SHOTS", "routines"], ["trace-panel-ui.mjs", "DAILY_TRACE_SHOTS", "trace"]];
  const results = await Promise.all(suites.map(async ([file, flag, folder]) => {
    const child = spawn(process.execPath, [join(directory, file)], {
      env: { ...env, ...(shots && { [flag]: join(resolve(shots), folder) }) }, stdio: "inherit", windowsHide: true,
    });
    const [code] = await once(child, "exit");
    return { file, code };
  }));
  assert.deepEqual(results.filter(result => result.code !== 0), []);
} finally {
  rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 220 });
}
