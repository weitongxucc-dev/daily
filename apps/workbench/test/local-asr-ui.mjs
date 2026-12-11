import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { excelWorkbook } from "../public/office-export.js";
import { workbenchWindow } from "./main-window.mjs";
import { baseline, corrected, rationale } from "./response-time-case.mjs";

assert.ok(process.env.DAILY_WORKBENCH_ASR_MODEL, "Set DAILY_WORKBENCH_ASR_MODEL to the local model directory");
const data = mkdtempSync(join(tmpdir(), "daily-asr-ui-"));
const cwd = fileURLToPath(new URL("..", import.meta.url));
const env = { ...process.env, DAILY_WORKBENCH_DATA: data, DAILY_WORKBENCH_PORT: "0",
  DAILY_WORKBENCH_LAN_IP: "", DAILY_WORKBENCH_SITE_PORT: "", DAILY_WORKBENCH_NETWORK_HOST: "" };
const host = spawn(process.execPath, ["test/host-fixture.mjs", "--regression-license"], {
  cwd, env, windowsHide: true, stdio: ["ignore", "pipe", "inherit"],
});
let app, page;
try {
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("Host startup timed out")), 15000);
    host.stdout.on("data", (bytes) => {
      const url = String(bytes).match(/Daily (http:\/\/127\.0\.0\.1:\d+)/);
      if (url) {
        clearTimeout(timer);
        resolve(url[1]);
      }
    });
    host.once("exit", () => {
      clearTimeout(timer);
      reject(Error("Host exited"));
    });
  });
  const snapshot = async () => (await (await fetch(base + "/api/state")).json()).spaces[0];
  const space = await snapshot();
  const post = (body) => fetch(base + "/api/command", { method: "POST",
    headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  async function command(op, params) {
    const response = await post({ op, requestId: randomUUID(), params: { space: space.id, ...params } });
    const result = await response.json();
    assert.equal(response.status, 200, result.error);
    return result.id;
  }
  app = await _electron.launch({ cwd, executablePath: process.env.DAILY_TEST_ELECTRON,
    args: [".", "--disable-gpu", "--user-data-dir=" + join(data, "ui")],
    env: { ...env, DAILY_WORKBENCH_PORT: new URL(base).port } });
  page = await workbenchWindow(app, base);
  page.setDefaultTimeout(15000);
  const modal = page.locator("#dialog");
  const btn = (name) => modal.getByRole("button", { name, exact: true });
  const nav = (id) => page.locator('#rail [data-id="' + id + '"]');
  const fixture = readFileSync(new URL("./fixtures/i01-local-asr.wav", import.meta.url));
  const sha = createHash("sha256").update(fixture).digest("hex");
  const workbook = await excelWorkbook({ cols: ["工单", "提交", "首次人工响应", "时限（分钟）"],
    rows: [["W-17", "09:00", "09:12", "30"]] }).arrayBuffer();

  await nav("docs").click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /上传文件/ }).first().click();
  await (await chooser).setFiles([
    { name: "访谈样本.wav", mimeType: "audio/wav", buffer: fixture },
    { name: "W-17.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(workbook) },
  ]);
  await page.locator("#dfResults").getByRole("button", { name: "访谈样本.wav", exact: true }).click();
  const before = (await snapshot()).docs.find((d) => d.title === "访谈样本.wav");
  const sheet = (await snapshot()).docs.find((d) => d.title === "W-17.xlsx");
  assert.equal(before.blob.sha, sha);
  assert.equal(before.original, undefined);
  assert.ok(!before.body.includes("首次人工响应"));
  await btn("本地转写").click();
  const response = page.waitForResponse((r) => r.request().method() === "POST" &&
    r.url().endsWith("/api/command") && r.request().postDataJSON().op === "doc.transcribe", { timeout: 180000 });
  await btn("开始转写").click();
  const finished = await response;
  assert.equal(finished.status(), 200, finished.status() === 200 ? "" : await finished.text());
  await btn("重新本地转写").waitFor();
  const audio = (await snapshot()).docs.find((d) => d.id === before.id);
  assert.equal(audio.revision, 2);
  assert.equal(audio.original.sha, sha);
  assert.equal(audio.original.source, "faster-whisper");
  assert.ok(audio.original.entries.length >= 2);
  for (const entry of audio.original.entries)
    assert.ok(entry.endSeconds > entry.seconds && entry.endSeconds <= before.blob.duration);
  const semantic = /(?:30|三十)\s*分/;
  const responsePhrase = /首次人工[响響][应應]/;
  assert.ok(audio.original.entries.some((e) => /(?:內|内)/.test(e.quote) && semantic.test(e.quote) && responsePhrase.test(e.quote)));
  const target = audio.original.entries.findIndex((e) => e.seconds > 0 && semantic.test(e.quote) && responsePhrase.test(e.quote));
  assert.ok(target >= 0);
  const selected = audio.original.entries[target];
  const originalBytes = await (await fetch(base + "/media/" + before.id)).arrayBuffer();
  assert.equal(createHash("sha256").update(Buffer.from(originalBytes)).digest("hex"), sha);
  const request = finished.request().postDataJSON();
  assert.equal((await post(request)).status, 200);
  assert.equal((await post({ ...request, requestId: randomUUID() })).status, 409);
  if (process.env.DAILY_TEST_ASR_SHOTS)
    await modal.screenshot({ path: join(process.env.DAILY_TEST_ASR_SHOTS, "issue23-local-transcript.png") });
  await btn("关闭").click();

  const channel = space.channels[0].id;
  const item = await command("item.create", { channel, title: "核对 I-01 / W-17 的首次人工响应", owner: "owner" });
  const assistant = await command("assistant.save", { name: "访谈核对员", role: "核对原始证据", engine: "local" });
  const review = await command("item.inviteReviewer", { id: item, assistant,
    text: "对比主管访谈与 W-17 日志，核对 30 分钟目标和原件出处。",
    docs: [audio.id, sheet.id], revisions: { [audio.id]: 2, [sheet.id]: 1 } });
  await nav("items").click();
  await page.locator('#main [data-act="plan.detail"][data-id="' + item + '"]').first().click();
  await modal.locator('[data-act="plan.decision"][data-id="' + item + ":" + review + '"]').waitFor({ timeout: 60000 });
  await modal.locator('[data-act="plan.decision"][data-id="' + item + ":" + review + '"]').click();
  await modal.getByLabel("访谈样本.wav · v2").selectOption(String(target));
  await modal.getByLabel("W-17.xlsx · v1").selectOption([{ label: "记录!B2 · 09:00" }, { label: "记录!C2 · 09:12" }]);
  await modal.getByLabel("修改前诊断").fill(baseline);
  await modal.getByLabel("处理意见").selectOption("adopt");
  await modal.getByLabel("定案后诊断").fill(corrected);
  await modal.getByLabel("定案理由").fill(rationale);
  await btn("确认定案").click();
  const record = modal.locator(".diagnosis-record").first();
  await record.getByRole("button", { name: "定位到录音" }).click();
  await modal.getByText("已定位到 " + selected.stamp, { exact: true }).waitFor();
  const playback = modal.locator("audio");
  assert.ok(await playback.evaluate((el, time) => Math.abs(el.currentTime - time) < 0.05, selected.seconds));
  assert.equal(await modal.locator("blockquote").innerText(), selected.quote);
  if (process.env.DAILY_TEST_ASR_SHOTS)
    await modal.screenshot({ path: join(process.env.DAILY_TEST_ASR_SHOTS, "issue23-original-anchor.png") });
  await btn("返回诊断对照").click();
  await record.locator("blockquote").filter({ hasText: "记录!C2" }).getByRole("button", { name: "定位到单元格" }).click();
  const cell = modal.locator('[data-selected-cell="C2"]:focus');
  assert.equal(await cell.innerText(), "09:12");
  assert.match(await cell.locator("..").innerText(), /09:00/);
  const persisted = (await snapshot()).items.find((i) => i.id === item).decisions[0].citations;
  assert.deepEqual(persisted.filter((entry) => entry.kind === "sheet").map((entry) => entry.quote), ["09:00", "09:12"]);
  const cite = persisted.find((entry) => entry.kind === "audio");
  assert.deepEqual({ doc: cite.doc, sha: cite.sha, revision: cite.revision, seconds: cite.seconds,
    endSeconds: cite.endSeconds, quote: cite.quote }, { doc: audio.id, sha, revision: 2, seconds: selected.seconds,
    endSeconds: selected.endSeconds, quote: selected.quote });
  console.log(JSON.stringify({ sha, duration: before.blob.duration, segments: audio.original.entries, cite }, null, 2));
} catch (error) {
  if (page) console.error(await page.locator("#dialogContent").textContent({ timeout: 500 }).catch(() => ""));
  throw error;
} finally {
  if (app) await app.close();
  if (host.exitCode === null && !host.signalCode) {
    const exited = once(host, "exit");
    host.kill();
    await exited;
  }
  rmSync(data, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 });
}
