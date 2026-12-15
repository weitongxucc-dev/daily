import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { host } from "./network-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";

const binary = process.env.MIRADESK_TEST_EXE && resolve(process.env.MIRADESK_TEST_EXE);
const executablePath = binary || process.env.DAILY_TEST_SOURCE_ELECTRON;
assert.ok(executablePath, "请用 MIRADESK_TEST_EXE 指定正式包，或用 DAILY_TEST_SOURCE_ELECTRON 运行源码");
const cwd = fileURLToPath(new URL("../", import.meta.url));
const shots = process.env.DAILY_TRACE_SHOTS;
const checkScopes = process.env.DAILY_ACTIVITY_141 === "1";
if (shots) mkdirSync(shots, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), "daily-trace-electron-"));
const packagedHost = binary && join(dirname(binary), "resources/app/host.mjs");
const h = await host("trace-panel", "127.0.0.1", packagedHost);
const time = seconds => new Date(Date.UTC(2026, 11, 13, 11, 5, seconds)).toISOString();
const event = (id, epoch, seq, kind, label, start, end, more = {}) => ({
  id, epoch, seq, kind, label, started: time(start), finished: time(end), status: "completed", ...more,
});
const baseTask = { origin: "topic", teamOrigin: "topic", channel: "group" };
const measure = (epoch, input, output) => ({ epoch, counts: { input, output, cacheRead: 10 } });
const model = { requestedModel: "合成请求模型", reportedModel: "合成实际模型" };
const writer = { ...baseTask, id: "draft", assistant: "author", teamStep: "author",
  trace: [
    event("wait", 1, 0, "wait", "等待执行写作", 0, 1),
    event("call", 1, 1, "model", "首次撰写", 1, 6, { status: "failed", ...model, counts: { input: 100, output: 20 } }),
    event("read", 1, 2, "tool", "读取日记失败", 2, 5, { parentId: "call", status: "failed", tool: "notes.read",
      summary: "隔离样本未返回结果。" }),
    event("again", 2, 1, "model", "重新撰写", 8, 16, { ...model, firstTextAt: time(10), counts: { input: 120, output: 40 } }),
    event("done", 2, 2, "output", "交付春天作文", 16, 16, { parentId: "again", docId: "spring", result: "已保存 2 份同名稿。" }),
  ], usage: [measure(1, 100, 20), measure(2, 120, 40)] };
const reviewer = { ...baseTask, id: "reviewer", assistant: "research", teamStep: "research",
  trace: [
    event("wait", 1, 0, "wait", "等待执行复核", 0, 3),
    event("review", 1, 1, "model", "核对原始观察", 3, 12, { ...model,
      counts: { input: 80, output: 30 }, summary: "另有证据缺口。" }),
    event("done", 1, 2, "output", "复核交付", 12, 12, { parentId: "review" }),
  ],
  usage: [measure(1, 80, 30)] };
const coordinator = { ...baseTask, id: "summary-task", assistant: "author", teamStep: "summary",
  trace: [
    event("wait", 1, 0, "wait", "等待执行汇总", 12, 16),
    event("combine", 1, 1, "model", "汇总两份原稿", 16, 23, { ...model, responseCount: 2, firstTextAt: time(17) }),
    event("done", 1, 2, "output", "汇总交付", 23, 23, { parentId: "combine" }),
  ], usage: [measure(1, 50, 25)] };
const space = { id: "trace-test", assistants: [{ id: "author", name: "写作助手" }, { id: "research", name: "研究助手" }],
  tasks: [writer, reviewer, coordinator],
  channels: [{ id: "group", messages: [{ id: "topic", teamRun: { primary: "author" } }] }],
  docs: [{ id: "spring", title: "春天交付", task: "draft", version: 2, runEpoch: 2,
    files: [{ path: "甲组/科学的春天.md", text: "甲组原件" }, { path: "乙组/课堂/科学的春天.md", text: "乙组原件" }],
    citations: [{ kind: "sheet", doc: "workbook", revision: 1, sha: "fixture-workbook", sheet: "场次", cell: "B2" }],
  }, { id: "workbook", title: "合成安排.xlsx", blob: { sha: "fixture-workbook" } }],
};
let app, page, stage = binary ? "启动 Windows 正式包" : "启动源码 Electron";
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const panel = () => page.locator("#dailyTrace");
const detail = () => panel().getByRole("region", { name: "事件详情" });
const list = () => panel().getByRole("region", { name: "事件树" });
const chart = () => panel().getByRole("region", { name: "并行时间线" });
async function checkLanes() {
  assert.deepEqual(await chart().locator(".trace-phase strong").allTextContents(), ["写作", "复核", "汇总"]);
  assert.deepEqual(await chart().locator(".trace-phase span").allTextContents(), ["写作助手", "研究助手", "写作助手"]);
  assert.deepEqual(await chart().locator(".trace-elapsed").allTextContents(), ["16 秒", "12 秒", "11 秒"]);
}
async function pressMarker(pattern, expected) {
  const marker = chart().getByRole("button", { name: pattern });
  assert.match(await marker.getAttribute("title"), pattern);
  assert.equal(await marker.textContent(), "");
  await marker.focus();
  await page.keyboard.press("Enter");
  await detail().getByRole("heading", { name: expected, exact: true }).waitFor();
  assert.equal(await marker.evaluate(node => node === document.activeElement), true);
}
const shot = async (name) => {
  if (page && shots) await page.screenshot({ path: join(shots, name + ".png"), animations: "disabled" });
};
const update = next => page.evaluate(space => window.dispatchEvent(new CustomEvent("daily:trace-update", {
  detail: { space },
})), next);

try {
  app = await _electron.launch({ executablePath, cwd, args: [...(binary ? [] : ["."]), "--disable-gpu", "--disable-background-networking",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1", "--user-data-dir=" + profile],
    env: { ...process.env, DAILY_WORKBENCH_PORT: new URL(h.base).port, DAILY_WORKBENCH_DATA: h.folder } });
  page = await workbenchWindow(app, h.base);
  for (const [file, contentType] of [["trace-panel.js", "text/javascript"], ["trace-panel.css", "text/css"]]) {
    if (binary) {
      const response = await page.request.get(h.base + "/" + file);
      assert.ok(response.ok() && response.headers()["content-type"]?.includes(contentType), "正式包缺少资源 " + file);
    } else {
      await page.route("**/" + file, route => route.fulfill({ path: join(cwd, "public", file), contentType }));
    }
  }
  await page.setViewportSize({ width: 1500, height: 880 });
  await page.locator('#rail [data-id="chat"]').click();
  const draft = page.locator("#draft");
  await draft.fill("未发出的合成草稿");
  await draft.click();

  stage = "按原回复选中指定轮次，统计报告不重复";
  await page.evaluate(async space => {
    const { openTrace } = await import("/trace-panel.js");
    window.openTraceFixture = (source, extra = {}) => openTrace({
      space: source, taskId: "draft", origin: "topic", epoch: "2", focus: document.activeElement,
      openDoc: (id, target) => { window.openedTraceFile = [id, target]; }, ...extra,
    });
    window.openTraceFixture(space);
  }, space);
  await detail().getByRole("heading", { name: "交付春天作文" }).waitFor();
  const stats = panel().getByLabel("本轮用量");
  assert.match(await stats.innerText(), /模型计数\s*5/);
  assert.match(await stats.innerText(), /工具尝试\s*1/);
  assert.match(await stats.innerText(), /输入\s*350/);
  assert.match(await stats.innerText(), /输出\s*115/);
  await update(space);
  assert.match(await stats.innerText(), /输入\s*350/);
  assert.equal(await draft.inputValue(), "未发出的合成草稿");
  await checkLanes();
  if (checkScopes) {
    await panel().getByText(/整组用量/).waitFor();
    const attempt = panel().getByRole("region", { name: "本次尝试用量" });
    await attempt.getByText(/已报告输入 120 · 输出 40 · 费用估算 未提供估算/).waitFor();
    const people = panel().getByText("各助手用量", { exact: true });
    await people.focus();
    await page.keyboard.press("Enter");
    assert.equal(await people.evaluate(node => node.parentElement.open), true);
    const reviewLine = panel().getByRole("rowheader", { name: "研究助手", exact: true });
    await reviewLine.waitFor();
    const missing = { ...space, tasks: space.tasks.map(task => task.id === reviewer.id
      ? { ...task, usage: [], trace: task.trace.map(row => ({ ...row, counts: undefined })) } : task) };
    await update(missing);
    assert.match(await reviewLine.locator("..").innerText(), /未报告/);
    assert.match(await stats.innerText(), /输入\s*270（部分已报）/);
    await update(space);
    await page.keyboard.press("Enter");
    assert.equal(await people.evaluate(node => node.parentElement.open), false);
  }
  await chart().getByRole("button", { name: /复核 · 研究助手 · 等待执行复核/ }).click();
  await detail().getByRole("heading", { name: "等待执行复核", exact: true }).waitFor();
  await pressMarker(/写作 · 写作助手 · 等待执行写作/, "等待执行写作");
  await pressMarker(/写作 · 写作助手 · 交付春天作文/, "交付春天作文");
  await shot("01-trace-side");

  stage = "全屏、过滤、父子折叠、从失败到后续尝试";
  const detailed = button(panel(), "详细轨迹");
  await detailed.focus();
  await page.keyboard.press("Enter");
  await checkLanes();
  await pressMarker(/汇总 · 写作助手 · 首字 · 汇总两份原稿 · 延迟 1 秒/, "汇总两份原稿");
  await detail().getByText("响应次数", { exact: true }).waitFor();
  await shot("04-trace-team-full");
  await panel().getByLabel("助手", { exact: true }).selectOption("research");
  assert.equal(await list().getByText("首次撰写", { exact: true }).count(), 0);
  await list().getByText("核对原始观察", { exact: true }).waitFor();
  await panel().getByLabel("助手", { exact: true }).selectOption("");
  await panel().getByLabel("模型", { exact: true }).selectOption("合成实际模型");
  assert.equal(await list().getByText("读取日记失败", { exact: true }).count(), 0);
  await panel().getByLabel("模型", { exact: true }).selectOption("");
  await panel().getByLabel("只看失败").check();
  await list().getByText("读取日记失败", { exact: true }).waitFor();
  await list().getByText("首次撰写", { exact: true }).waitFor();
  assert.equal(await list().getByText("重新撰写", { exact: true }).count(), 0);
  await button(list(), "折叠子调用").click();
  assert.equal(await list().getByText("读取日记失败", { exact: true }).count(), 0);
  await button(list(), "展开子调用").click();
  await list().getByRole("button", { name: /读取日记失败/ }).click();
  await detail().getByText("notes.read", { exact: true }).waitFor();
  await shot("02-trace-failed-full");
  await button(detail(), "查看后续尝试").click();
  await detail().getByRole("heading", { name: "重新撰写" }).waitFor();
  await detail().getByText("合成实际模型", { exact: true }).waitFor();
  await detail().getByText("2 秒", { exact: true }).waitFor();
  await detail().getByText("不可估算", { exact: true }).waitFor();
  const cite = button(detail(), "依据 · 合成安排.xlsx · v1 · 场次!B2");
  assert.equal(await cite.getAttribute("data-act"), "chat.citation");
  assert.equal(await cite.getAttribute("data-id"), "spring:0");
  await page.keyboard.press("Escape");
  await button(panel(), "详细轨迹").waitFor();

  stage = "区分同名文件，权限缩减后移除搜索和打开入口";
  await panel().getByLabel("搜索事件").fill("乙组");
  await list().getByRole("button", { name: /交付春天作文/ }).click();
  await button(detail(), "乙组/课堂/科学的春天.md · v2").click();
  assert.deepEqual(await page.evaluate(() => window.openedTraceFile), ["spring", { fileIndex: 1 }]);
  await update({ ...space, docs: [] });
  await panel().getByText("没有匹配记录。", { exact: true }).waitFor();
  assert.equal(await panel().getByRole("button", { name: /乙组\/课堂/ }).count(), 0);
  await button(panel(), "关闭处理过程").click();
  assert.equal(await draft.evaluate(node => document.activeElement === node), true);

  stage = "已有文档编辑保留，窄窗口通过 Escape 返回";
  await page.evaluate(space => {
    const reader = document.querySelector("#readerDock");
    reader.hidden = false;
    document.querySelector("#shell").dataset.reading = "true";
    const editor = document.createElement("div");
    editor.className = "reader-draft-edit";
    editor.contentEditable = "true";
    editor.textContent = "未存原稿选段";
    reader.append(editor);
    editor.focus();
    const range = new Range();
    range.setStart(editor.firstChild, 2);
    range.setEnd(editor.firstChild, 4);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    window.openTraceFixture(space, { docId: "spring", focus: editor });
  }, space);
  await button(detail(), "乙组/课堂/科学的春天.md · v2").click();
  await detail().getByText("保存或退出当前文档编辑后可打开此稿。", { exact: true }).waitFor();
  const editor = page.locator("#readerDock .reader-draft-edit");
  assert.equal(await editor.innerText(), "未存原稿选段");
  await checkLanes();
  await shot("05-trace-reader-side");
  await page.setViewportSize({ width: 720, height: 800 });
  await checkLanes();
  await pressMarker(/写作 · 写作助手 · 交付春天作文/, "交付春天作文");
  await shot("03-trace-narrow");
  if (checkScopes) {
    await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
    await shot("06-trace-dark-narrow");
  }
  await page.keyboard.press("Escape");
  assert.equal(await editor.evaluate(node => document.activeElement === node), true);
  assert.equal(await page.evaluate(() => getSelection().toString()), "原稿");
  await page.evaluate(space => window.openTraceFixture(space), space);
  await update(null);
  await panel().waitFor({ state: "detached" });
  assert.equal(await editor.innerText(), "未存原稿选段");
  console.log((binary ? "Windows 正式包" : "Windows 源码 Electron") +
    "：并行轨迹、计量去重、失败定位、同名稿、焦点与权限清除通过。");
} catch (error) {
  await shot("failed").catch(() => {});
  throw Error(stage, { cause: error });
} finally {
  try {
    if (app) await app.close();
    await h.close();
  } finally {
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
  }
}
