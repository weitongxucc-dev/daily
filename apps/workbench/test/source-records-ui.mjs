// Windows Electron with real local Office readers and a synthetic Claude CLI reply.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { host, until } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";
import { excelWorkbook, wordDocument } from "../public/office-export.js";

const binary = process.env.MIRADESK_TEST_EXE && resolve(process.env.MIRADESK_TEST_EXE);
const bundledHost = binary && join(dirname(binary), "resources/app/host.mjs");
if (binary) assert.ok(existsSync(binary) && existsSync(bundledHost));
const scratch = mkdtempSync(join(tmpdir(), "daily-source-records-"));
const executable = process.platform === "win32" ? join(scratch, "node_modules/@anthropic-ai/claude-code/cli.js") : join(scratch, "claude");
const promptFile = join(scratch, "synthetic-prompt.txt");
const oldPath = process.env.PATH;
let h, app, page, stage = "启动隔离宿主";
const shots = process.env.DAILY_SOURCE_RECORD_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
try {
  mkdirSync(dirname(executable), { recursive: true });
  writeFileSync(executable, "#!/usr/bin/env node\nlet prompt='';process.stdin.setEncoding('utf8').on('data',part=>prompt+=part).on('end',()=>{" +
    "require('node:fs').writeFileSync(" + JSON.stringify(promptFile) + ",prompt);" +
    "console.log(JSON.stringify({type:'result',subtype:'success',result:'课堂来源已核对。【出处1.2】'}));});\n");
  chmodSync(executable, 0o755);
  process.env.PATH = scratch + delimiter + oldPath;
  h = await host("source-records", "127.0.0.1", bundledHost);
  const s = await h.snapshot();
  const assistant = s.assistants.find(row => row.engine === "claude");
  const dm = s.channels.find(row => row.assistantId === assistant.id && row.privateOwner === "owner");
  const table = excelWorkbook({ sheet: "课堂", cols: ["观察", "范围"],
    rows: [["暖窗观察", "甲组"], ["阴窗观察", "乙组"]] });
  const book = await h.upload("课堂.xlsx", await table.arrayBuffer());
  const word = await h.upload("课堂报告.docx", await wordDocument("科学的春天报告", "观察报告的正文。").arrayBuffer());
  const audio = await h.upload("访谈.wav", readFileSync(new URL("./fixtures/i01-local-asr.wav", import.meta.url)));
  await h.command("doc.transcript", { id: audio, expectedRevision: 1, text: "00:09 窗边的芽更长。" });
  const library = await h.command("doc.save", { channel: dm.id, title: "知识库观察手册.md",
    body: Array.from({ length: 20 }, (_, i) => "旧版观察手册第 " + (i + 1) + " 行").join("\n") });
  const webSources = ["甲", "乙"].map(group => ({ kind: "selection", title: group + "组网页观察",
    text: group + "组网页独有摘录。", url: "https://school.example/" + group, capturedAt: "2026-12-13T13:05:00.000Z" }));
  stage = "显式委托后的本机读取";
  const id = await h.command("message.post", { channel: dm.id, text: "按获准材料核对科学的春天", askWithSources: true,
    docs: [book, word, audio, library, book], webSources });
  const completed = await until(h.snapshot, snap => snap.tasks.some(task => task.origin === id && task.status === "review"));
  const run = completed.tasks.find(task => task.origin === id);
  const record = snap => snap.channels.find(room => room.id === dm.id).messages.find(row => row.id === id);
  const frozen = record(completed).sourceRecords;
  assert.equal(frozen.length, 4);
  assert.ok(frozen[0].excerpts.some(row => row.label.endsWith("!A2") && row.text === "暖窗观察"));
  assert.ok(frozen[1].excerpts.some(row => row.text.includes("观察报告的正文")));
  assert.equal(frozen[2].excerpts[0].stamp, "00:09");
  assert.equal(frozen[3].read, 20);
  const prompt = readFileSync(promptFile, "utf8");
  for (const text of ["甲组网页独有摘录", "乙组网页独有摘录", "暖窗观察", "观察报告的正文", "窗边的芽更长", "旧版观察手册第 20 行"])
    assert.ok(prompt.includes(text), "未把获准材料交给指定助手 " + text);
  assert.equal((completed.items || []).length, 0);

  stage = "消息中统一回查、打开原件和分页恢复";
  const cwd = fileURLToPath(new URL("../", import.meta.url));
  app = await _electron.launch({ cwd, executablePath: binary || undefined,
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(h.folder, "electron")],
    env: { ...process.env, DAILY_WORKBENCH_DATA: h.folder, DAILY_WORKBENCH_PORT: new URL(h.base).port } });
  if (binary) assert.equal(resolve(await app.evaluate(() => process.execPath)).toLowerCase(), binary.toLowerCase());
  page = await workbenchWindow(app, h.base);
  page.setDefaultTimeout(15000);
  await page.setViewportSize({ width: 1480, height: 960 });
  await page.locator('#side [data-id="' + dm.id + '"]').first().click();
  const card = page.locator("#msg-" + id);
  await card.waitFor();
  const web = card.locator(".web-source-snapshot");
  const files = card.locator(".document-source-snapshot");
  assert.equal(await web.count(), 2);
  assert.equal(await files.count(), 4);
  await files.nth(0).locator("summary").click();
  await files.nth(0).getByText("暖窗观察", { exact: true }).waitFor();
  const cell = files.nth(0).locator("li").filter({ hasText: "暖窗观察" });
  await cell.getByRole("button", { name: "定位原件", exact: true }).click();
  await page.locator("#dialog [data-selected-cell]").getByText("暖窗观察", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await page.locator("#dialog").waitFor({ state: "hidden" });
  await files.nth(0).locator("summary").click();
  await files.nth(1).locator("summary").click();
  await files.nth(1).getByText(/观察报告的正文/).waitFor();
  if (shots) await page.screenshot({ path: join(shots, "mixed-sources.png") });
  await files.nth(3).locator("summary").click();
  await files.nth(3).getByRole("button", { name: "下一页", exact: true }).click();
  await files.nth(3).getByText("旧版观察手册第 9 行", { exact: true }).waitFor();
  await page.reload();
  await files.nth(3).locator("summary").click();
  await files.nth(3).getByText("摘录 2 / 3 页", { exact: true }).waitFor();
  assert.equal(await files.nth(3).getByText("旧版观察手册第 1 行", { exact: true }).count(), 0);
  if (shots) await page.screenshot({ path: join(shots, "source-page-resumed.png") });

  stage = "撤权、版本变化与宿主重启";
  await h.command("session.revokeAttachment", { id: run.id, doc: word });
  await files.nth(1).getByText("引用资料 · 已不可用", { exact: true }).waitFor();
  assert.equal(await files.nth(1).getByText(/观察报告的正文/).count(), 0);
  await h.command("doc.edit", { id: library, title: "知识库观察手册.md", body: "只在新版出现。", expectedRevision: 1 });
  assert.doesNotMatch(JSON.stringify(record(await h.snapshot()).sourceRecords), /只在新版出现/);
  await files.nth(3).getByRole("button", { name: "打开固定原件", exact: true }).click();
  const history = page.locator("#libraryHistory");
  await history.getByText("旧版观察手册第 20 行", { exact: false }).waitFor();
  assert.equal(await history.locator('select[name="version"]').inputValue(), "1");
  assert.equal(await history.getByText("只在新版出现。", { exact: true }).count(), 0);
  if (shots) await page.screenshot({ path: join(shots, "fixed-library-version.png") });
  await app.close();
  app = undefined;
  await h.stop();
  await h.start();
  const reopened = record(await h.snapshot());
  assert.deepEqual(reopened.sourceRecords[0], frozen[0]);
  assert.deepEqual(reopened.sourceRecords[3], frozen[3]);
  assert.equal(reopened.sourceRecords[1].unavailable, true);
  assert.equal(reopened.webSources.length, 2);
  console.log("Windows Electron 已回查两页网页、Word、Excel、时间戳和资料库，分页与固定稿恢复通过。");
} catch (error) {
  if (shots && page && !page.isClosed()) await page.screenshot({ path: join(shots, "failure.png") }).catch(() => {});
  throw Error(stage, { cause: error });
} finally {
  process.env.PATH = oldPath;
  try { await app?.close(); } finally {
    try { await h?.close(); } finally { rmSync(scratch, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }); }
  }
}
