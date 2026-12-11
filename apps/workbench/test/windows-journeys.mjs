import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { release, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const outputBase = resolve(process.env.DAILY_JOURNEY_OUTPUT || tmpdir());
mkdirSync(outputBase, { recursive: true });
const output = mkdtempSync(join(outputBase, "daily-windows-journeys-"));
const report = { startedAt: new Date().toISOString(), os: process.platform, osVersion: release(),
  arch: process.arch, node: process.version, expectedVersion: pkg.version, routes: [] };
console.log("Windows 验收报告 " + output);

try {
  assert.equal(process.platform, "win32", "请在 Windows 桌面运行正式 Daily.exe");
  assert.ok(process.argv.slice(2).every(arg => arg === "--real-model"), "可选参数为 --real-model");
  report.binary = realpathSync(process.env.MIRADESK_TEST_EXE || join(root, "release", "Daily-" + pkg.version + "-win-x64", "Daily.exe"));
  assert.equal(basename(report.binary).toLowerCase(), "daily.exe");
  const packaged = JSON.parse(readFileSync(join(dirname(report.binary), "resources/app/package.json"), "utf8"));
  assert.equal(packaged.name, pkg.name);
  assert.equal(packaged.version, pkg.version, "请构建当前版本或指向同版本的正式包");
  report.version = packaged.version;
  const routes = [["everyday", "everyday-journey-ui.mjs", "local"], ["consulting", "review-write-ui.mjs", "local"]];
  if (process.argv.includes("--real-model")) routes.push(["originals-real-model", "chat-originals-ui.mjs", process.env.DAILY_TEST_MODEL]);
  for (const [name, file, model] of routes) {
    const dir = join(output, name);
    mkdirSync(dir);
    const startedAt = new Date();
    const child = spawnSync(process.execPath, [join(root, "test", file)], { cwd: root, stdio: "inherit",
      env: { ...process.env, DAILY_REVIEW_SINGLE: "0", MIRADESK_TEST_EXE: report.binary,
        DAILY_JOURNEY_REPORT: dir, MIRADESK_TEST_SCREENSHOTS: dir, DAILY_RECEIPT_SHOTS: dir, DAILY_TEST_ORIGINAL_SHOTS: dir } });
    const stepLog = join(dir, "steps.jsonl");
    const lastStep = existsSync(stepLog) ? JSON.parse(readFileSync(stepLog, "utf8").trimEnd().split("\n").at(-1)).step : null;
    report.routes.push({ name, model, startedAt: startedAt.toISOString(), durationMs: Date.now() - startedAt, lastStep,
      status: child.status === 0 ? "passed" : "failed", exitCode: child.status, signal: child.signal,
      ...(child.error ? { error: child.error.message } : {}) });
    if (child.status !== 0) process.exitCode = 1;
  }
} catch (error) {
  report.error = error.message;
  console.error(error.message);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  report.status = process.exitCode ? "failed" : "passed";
  writeFileSync(join(output, "summary.json"), JSON.stringify(report, null, 2));
}
