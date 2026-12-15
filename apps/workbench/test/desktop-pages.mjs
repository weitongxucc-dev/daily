import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, mkdirSync, rmSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { openMessageSource, workbenchWindow } from "./main-window.mjs";
import { baseline, hypothesis, corrected, rationale, reviewQuestions } from "./response-time-case.mjs";
import { excelWorkbook } from "../public/office-export.js";

import { startResponseTimeTool } from "./response-time-mcp.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const binary = process.env.MIRADESK_TEST_EXE;
const data = mkdtempSync(join(tmpdir(), "desk-eight-pages-"));
const shots = process.env.MIRADESK_TEST_SCREENSHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    /^(systemroot|windir|comspec|pathext|path|programfiles(?:[(]x86[)])?|systemdrive|temp|tmp)$/i.test(name))),
  USERPROFILE: data,
  APPDATA: join(data, "Roaming"),
  LOCALAPPDATA: join(data, "Local"),
  DAILY_WORKBENCH_DATA: data,
  DAILY_WORKBENCH_PORT: "0",
  DAILY_WORKBENCH_LAN_IP: "",
  DAILY_WORKBENCH_KIMI_BIN: join(data, "uninstalled-kimi.exe"),
};
const hostPath = binary
  ? join(resolve(binary, ".."), "resources/app/host.mjs")
  : join(root, "host.mjs");
const fixture = fileURLToPath(new URL("./host-fixture.mjs", import.meta.url));
const providerModel = process.env.DAILY_QA_LOOPBACK_DIAGNOSIS === "1" ? "qa-review-model" : null;
const diagnosisCalls = [];
let diagnosisServer, host, mcp;

function diagnosisCompletion(body, tokens) {
  const hasCounterexample = body.temperature === 0.6;
  return {
    model: providerModel,
    generation_settings: { temperature: body.temperature },
    tokens_evaluated: tokens.length,
    tokens_predicted: Math.min(body.n_predict, 2),
    stop_type: body.n_predict === 1 ? "limit" : "eos",
    content: JSON.stringify({
      verdict: hasCounterexample ? "有反证" : "证据不足",
      diagnosis: hasCounterexample
        ? "访谈 I-01 的回忆与 W-17 原件不符。09:00 到 09:12 是 12 分钟，低于 30 分钟时限。"
        : "访谈 I-01 只有主管回忆，缺少可独立核对的记录。",
      followUp: "能否再检查另一条工单的提交时间和首次人工响应时间？",
      citations: body.json_schema.properties.citations.items.enum?.slice(0, 2) || [],
    }),
  };
}

async function startDiagnosisFixture() {
  const tokens = [3, 7, 9, 5];
  diagnosisServer = createServer(async (request, response) => {
    response.setHeader("content-type", "application/json");
    try {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : {};
      const routes = {
        "/v1/models": () => ({ data: [{ id: providerModel }] }),
        "/apply-template": () => ({ prompt: body.messages.at(-1).content }),
        "/tokenize": () => ({ tokens }),
        "/completion": () => diagnosisCompletion(body, tokens),
      };
      const reply = Object.hasOwn(routes, request.url) && routes[request.url]();
      response.statusCode = reply ? 200 : 404;
      diagnosisCalls.push({ path: request.url, status: response.statusCode,
        ...(request.url === "/completion" && { n_predict: body.n_predict ?? null }) });
      response.end(JSON.stringify(reply || { error: "Unknown fixture route" }));
    } catch (error) {
      diagnosisCalls.push({ path: request.url, status: 400, error: error.message });
      response.statusCode = 400;
      response.end(JSON.stringify({ error: "Invalid fixture request" }));
    }
  });
  diagnosisServer.listen(0, "127.0.0.1");
  await once(diagnosisServer, "listening");
  env.DAILY_DIAGNOSIS_URL = "http://127.0.0.1:" + diagnosisServer.address().port;
}
let app, page,
  stage = "startup";
try {
  if (providerModel) await startDiagnosisFixture();
  host = spawn(binary || process.execPath, [fixture, "--regression-license", hostPath], {
    env: { ...env, ELECTRON_RUN_AS_NODE: "1" },
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const base = await new Promise((ok, fail) => {
    const t = setTimeout(() => fail(Error("Host timeout")), 13000);
    host.stdout.on("data", (v) => {
      const url = String(v).match(/Daily (http:\/\/127\.0\.0\.1:\d+)/);
      if (url) {
        clearTimeout(t);
        ok(url[1]);
      }
    });
    host.once("exit", () => {
      clearTimeout(t);
      fail(Error("Host exited"));
    });
  });
  const s = (await (await fetch(base + "/api/state")).json()).spaces[0];
  const command = async (op, params) => {
    const response = await fetch(base + "/api/command", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        requestId: crypto.randomUUID(),
        op,
        params: { space: s.id, ...params },
      }),
    });
    const out = await response.json();
    assert.equal(response.status, 200, out.error);
    return out.id;
  };
  const local = s.assistants.find((a) => a.engine === "local");
  const memo = await command("doc.save", {
    title: "协作备忘录",
    body: "本周确认的交付安排。\n\n- 数据组周三补齐抽检记录。\n- 现场负责人周五核对并签收。",
  });
  const mid = await command("message.send", {
    channel: s.channels[0].id,
    text: "请把讨论里确认的资料归到一起，方便明天核对。",
  });
  await command("message.send", {
    channel: s.channels[0].id,
    reply: mid,
    text: "已收到。本周工作在本机工作区整理，定稿后回到这里验收。",
  });
  app = await _electron.launch({
    cwd: root,
    executablePath: binary || undefined,
    args: [
      ...(binary ? [] : ["."]),
      "--disable-gpu",
      "--disable-background-networking",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1",
      "--user-data-dir=" + join(data, "ui"),
    ],
    env: { ...env, DAILY_WORKBENCH_PORT: new URL(base).port },
  });
  page = await workbenchWindow(app, base);
  await app.evaluate(({ app, BrowserWindow, session, shell }) => {
    const restrict = target => target.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*"] },
      ({ url }, done) => done({ cancel: !["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname) }));
    for (const target of new Set([session.defaultSession, ...BrowserWindow.getAllWindows().map(win => win.webContents.session)]))
      restrict(target);
    app.on("session-created", restrict);
    shell.openExternal = async url => { globalThis.testOpenedUrl = url; };
  });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1707, height: 1032 });
  await page.locator("#draft").waitFor();
  const nav = (id) => page.locator('#rail [data-id="' + id + '"]');
  const pages = {
    items: "事项",
    chat: "消息",
    tasks: "会话",
    docs: "资料库",
    members: "成员",
    plugins: "插件",
    workspace: "工作区",
    automation: "自动化",
  };
  let task;
  for (const [view, name] of Object.entries(pages)) {
    stage = view;
    if (view === "chat") {
      task = await command("task.create", {
        assistant: local.id,
        channel: s.channels[0].id,
        text: "归档本周协作资料",
        docs: [memo],
      });
    }
    await nav(view).click();
    await page.locator('#shell[data-place="' + view + '"]').waitFor();
    assert.equal(await nav(view).getAttribute("aria-current"), "page");
    if (view === "tasks")
      await page
        .locator('#side [data-act="task"][data-id="' + task + '"]')
        .first()
        .click();
    if (view === "plugins") {
      await page
        .getByRole("heading", { name: "插件", exact: true })
        .first()
        .waitFor();
      assert.equal(await page.locator("#side").isVisible(), false);
    } else
      await page
        .locator("#side")
        .getByRole("heading", { name, exact: true })
        .waitFor();
    assert.equal(
      await page
        .locator("#main")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 2),
      true,
      "Horizontal overflow " + view,
    );
    await page.evaluate(() => document.fonts.ready);
    if (shots)
      await page.screenshot({
        path: join(shots, view + ".png"),
        animations: "disabled",
      });
  }
  stage = "全局检索和设置搜索";
  await page.keyboard.press("Control+k");
  await page.locator("#query").fill("工作空间设置");
  await page.locator("#query").press("Enter");
  await page.locator("#settingsQuery").fill("用量");
  await page.locator("#settingsQuery").press("Enter");
  assert.equal(await page.locator("[data-usage-summary]").evaluate(el => el === document.activeElement), true);
  await page.locator('#dialog [data-act="dismiss"]').first().click();
  await page.locator("[data-setting-result]:focus").waitFor();
  assert.equal(await page.locator("#settingsQuery").inputValue(), "用量");
  await page.keyboard.press("Escape");
  await page.locator("#dialog").waitFor({ state: "hidden" });
  stage = "证据检查规则";
  await nav("automation").click();
  await page.getByRole("button", { name: /汇总待补的现场证据/ }).click();
  const dialog = page.locator("#dialog");
  assert.equal(await dialog.locator('[name="condition"]').inputValue(), "pending-evidence");
  await dialog.locator('footer .primary').click();
  await dialog.getByRole("button", { name: "确认授权" }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.locator('#main [data-act="ops.run"]').click();
  await dialog.locator('footer .primary').click();
  await dialog.waitFor({ state: "hidden" });
  const snapshot = async () => (await (await fetch(base + "/api/state")).json()).spaces[0];
  assert.equal((await snapshot()).schedules[0].lastCheck.count, 0);
  stage = "事项批量修改";
  const selected = [];
  for (const title of ["现场核对交接", "现场补充材料"]) {
    selected.push(await command("item.create", { channel: s.channels[0].id, title }));
  }
  await nav("items").click();
  await page.getByRole("button", { name: "批量修改", exact: true }).click();
  for (const id of selected) await dialog.locator('input[value="' + id + '"]').check();
  await dialog.locator('[name="status"]').selectOption("doing");
  await dialog.getByRole("button", { name: "应用到所选事项" }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal((await snapshot()).items.filter((item) => selected.includes(item.id) && item.status === "doing").length, 2);
  stage = "本轮交付拆为待办";
  await nav("tasks").click();
  await page.locator('#side [data-act="task"][data-id="' + task + '"]').first().click();
  await page.locator('[data-act="plan.fromDelivery"]').first().click();
  await dialog.locator('input[name="line"]').first().check();
  await dialog.getByRole("button", { name: "创建所选事项" }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.ok((await snapshot()).items.some((item) => item.sourceDelivery?.version === 1));
  stage = "会话执行过程、来源交付与人工接手";
  const firstTurn = page.locator("#main .desk-turn").first();
  const activity = firstTurn.locator("details.turn-activity");
  await firstTurn.waitFor();
  const turnShot = process.env.MIRADESK_TEST_TURN_SCREENSHOT || (shots && join(shots, "session-process.png"));
  if (await activity.count()) {
    assert.equal(await activity.getAttribute("open"), null);
    const summary = activity.locator("summary");
    await summary.focus();
    await page.keyboard.press("Enter");
    await activity.getByText("宿主已开始执行", { exact: false }).waitFor();
    const priorActivity = await activity.elementHandle();
    await command("session.pin", { id: task, pinned: true });
    await page.waitForFunction(prior => !prior.isConnected && document.activeElement?.matches(".turn-activity summary"), priorActivity);
    await priorActivity.dispose();
    assert.equal(await activity.evaluate(el => el.open), true);
    if (turnShot) await page.screenshot({ path: turnShot, animations: "disabled" });
    await page.keyboard.press("Enter");
    assert.equal(await activity.evaluate(el => el.open && el.contains(document.activeElement)), false);
    assert.equal(await summary.evaluate(el => document.activeElement === el), true);
  } else {
    const open = firstTurn.getByRole("button", { name: "查看过程", exact: true });
    const trace = page.locator("#dailyTrace");
    assert.equal(await trace.count(), 0);
    const before = (await snapshot()).tasks.find(row => row.id === task);
    const delivery = (await snapshot()).docs.find(row => row.id === before.versions[0]);
    const start = before.events.find(row => row.runEpoch === delivery.runEpoch && row.kind === "event" &&
      row.body === "宿主已开始执行 · local");
    assert.ok(start, "首稿应有同轮次的实际开始事件");
    await open.focus();
    await page.keyboard.press("Enter");
    await trace.getByRole("heading", { name: "处理过程", exact: true }).waitFor();
    assert.equal(await trace.locator("#dailyTraceTitle").evaluate(el => el === document.activeElement), true);
    const expand = trace.getByRole("button", { name: "详细轨迹", exact: true });
    await expand.focus();
    await page.keyboard.press("Enter");
    assert.equal(await trace.getAttribute("role"), "dialog");
    const event = trace.getByRole("region", { name: "事件树" }).getByRole("button", { name: /宿主已开始执行/ });
    assert.deepEqual(JSON.parse(await event.getAttribute("data-event")), [task, start.runEpoch, false, start.id]);
    await event.focus();
    await page.keyboard.press("Enter");
    const selected = trace.getByRole("region", { name: "事件详情" }).getByRole("heading", { name: start.body, exact: true });
    await selected.waitFor();
    assert.equal(await event.evaluate(el => el === document.activeElement), true, "键盘选中后事件树行保留焦点");
    const priorTrigger = await open.elementHandle();
    await command("session.pin", { id: task, pinned: true });
    await page.waitForFunction(prior => !prior.isConnected, priorTrigger);
    await priorTrigger.dispose();
    await selected.waitFor();
    assert.equal(await event.getAttribute("aria-pressed"), "true");
    assert.equal(await event.evaluate(el => el === document.activeElement), true);
    assert.equal(await trace.getAttribute("role"), "dialog");
    if (turnShot) await page.screenshot({ path: turnShot, animations: "disabled" });
    await page.keyboard.press("Escape");
    await trace.getByRole("button", { name: "详细轨迹", exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await trace.waitFor({ state: "detached" });
    assert.equal(await open.evaluate(el => el === document.activeElement), true);
    console.log("通过：首稿执行开始、键盘打开和展开、推送保焦、双层关闭还焦");
  }
  assert.match(await firstTurn.locator(".bubble").innerText(), /现场负责人/);
  await firstTurn.scrollIntoViewIfNeeded();
  // At a larger base size the summary hierarchy must survive the narrow layout.
  const reading = page.locator(".desk-turn .markdownPreview").first();
  const metrics = () => reading.evaluate((el) => {
    const size = (selector) => parseFloat(getComputedStyle(el.querySelector(selector)).fontSize);
    return { body: size("p"), heading: size("h2"), subheading: size("h3") };
  });
  const normal = await metrics();
  assert.ok(normal.heading > normal.body && normal.subheading >= normal.body);
  await page.setViewportSize({ width: 680, height: 800 });
  await page.evaluate(() => document.documentElement.style.fontSize = "125%");
  assert.equal((await metrics()).body, normal.body * 1.25);
  assert.ok(await reading.evaluate((el) => el.scrollWidth <= el.clientWidth + 2));
  await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
  await page.setViewportSize({ width: 1707, height: 1032 });
  await command("session.handoff", { id: task, step: "请本人核验现场签收记录。" });
  await page.locator(".turn-attention").getByText("请本人核验现场签收记录。").waitFor();
  await page.getByRole("button", { name: "查看本人操作" }).click();
  await dialog.getByRole("button", { name: "已完成，继续执行" }).click();
  await page.locator(".desk-turn").nth(1).getByRole("button", { name: /本轮交付 · 第 2 稿/ }).waitFor();
  await page.getByRole("button", { name: "回原消息" }).click();
  const originalDraft = (await snapshot()).tasks.find(t => t.id === task).versions[0];
  const draftAction = page.locator('[data-act="doc"][data-id="' + originalDraft + '"]');
  const inRoom = page.locator("#main article.message").filter({ has: draftAction });
  await inRoom.waitFor();
  assert.match(await inRoom.locator(".bubble").innerText(), /抽检记录/);
  assert.match(await inRoom.locator(".quote").first().innerText(), /归档本周协作资料/);
  await inRoom.locator(draftAction).click();
  const draftReader = page.locator("#readerDock:visible, #dialog[open]").filter({ hasText: "抽检记录" });
  await draftReader.waitFor();
  assert.match(await draftReader.innerText(), /现场负责人/);
  await draftReader.locator('[data-act="reader.close"], [data-act="dismiss"]').first().click();
  const completed = (await snapshot()).tasks.find((t) => t.id === task);
  const question = await command("message.post", { channel: completed.channel, reply: completed.origin, text: "进度如何？" });
  const latest = await snapshot();
  const response = latest.channels.find((r) => r.id === completed.channel).messages.find((m) => m.reply === question && m.progressReply);
  assert.ok(response);
  const shortReply = page.locator("#msg-" + response.id);
  await shortReply.getByText(/最新交付是第 2 稿/).waitFor();
  assert.equal(await shortReply.locator(".turn-activity,.delivery-link,.taskcard").count(), 0);
  await openMessageSource(page, shortReply);
  await page.locator("#main .desk-turn").nth(1).waitFor();
  stage = "未安装的引擎提供具体恢复操作";
  const offline = await command("assistant.save", { name: "离线测试员", role: "验证离线提示", engine: "kimi" });
  const failed = await command("task.create", { assistant: offline, channel: s.channels[0].id, text: "核对离线状态" });
  await nav("tasks").click();
  await page.locator('#side [data-act="task"][data-id="' + failed + '"]').first().click();
  await page.locator(".turn-attention").getByText(/本机未找到所选引擎/).waitFor();
  await page.getByRole("button", { name: "继续执行" }).waitFor();
  assert.equal(await page.locator(".desk-turn").count(), 0);
  stage = "列表与话题";
  await nav("chat").click();
  await page.getByRole("button", { name: "私信", exact: true }).first().click();
  assert.equal(await page.locator("#side .room-hash").count(), 0);
  await page
    .locator('#side [data-act="desk.chatFilter"][data-id="topics"]')
    .click();
  await page.locator('#side [data-act="desk.topic"]').first().click();
  await page.locator("#threadReply").waitFor();
  await page.getByRole("button", { name: "关闭话题", exact: true }).click();
  await page.locator("#desk-chat").fill("工作频道");
  assert.equal(await page.locator("#side .desk-room").count(), 1);
  stage = "浏览器入口";
  await page.locator('#toolrail [data-id="browser"]').click();
  await page
    .locator("#browserAddress")
    .fill("https://example.invalid/desk-browser-test");
  await page
    .getByRole("button", { name: "在系统浏览器打开", exact: true })
    .click();
  await page.waitForTimeout(250);
  assert.equal(
    await app.evaluate(() => globalThis.testOpenedUrl),
    "https://example.invalid/desk-browser-test",
  );
  stage = "助手新建、取消编辑、授权和动态";
  await nav("members").click();
  await page.locator('#side [data-act="agent"]').click();
  const form = page.locator("#modalForm");
  const evidence = (id, identity) => form.locator('label:has(input[name="doc"][value="' + id + '"])')
    .filter({ hasText: identity }).getByRole("checkbox");
  await form.getByLabel("名字").fill("回执核查助手");
  await form.getByLabel("职责").fill("核对交付回执与现场签收人。");
  await form.getByLabel("执行引擎").selectOption("codex");
  await form.locator(".assistant-context summary").click();
  await form.getByLabel("工作经验", { exact: false }).fill("以现场签收日期为准。");
  await form.getByLabel("提交企业图谱提案").uncheck();
  await form.getByRole("button", { name: "保存", exact: true }).click();
  await page.locator("#main").getByRole("heading", { name: "回执核查助手", exact: true }).waitFor();
  await page.getByRole("button", { name: "编辑助手" }).click();
  await form.getByRole("button", { name: "仅恢复模型默认值" }).click();
  assert.equal(await form.getByLabel("提交企业图谱提案").isChecked(), false);
  await form.getByLabel("提交企业图谱提案").check();
  assert.ok(await form.getByLabel("提交企业图谱提案").isChecked());
  await form.getByRole("button", { name: "取消" }).click();
  assert.match(await page.locator("#mkProfilePanel dl").last().innerText(), /提交企业图谱提案\s+关闭/);
  if (shots) {
    await page.waitForFunction(() => !document.querySelector("#toast").classList.contains("visible"));
    await page.screenshot({ path: join(shots, "assistant-settings.png"), animations: "disabled" });
  }
  await page.getByRole("button", { name: "编辑助手" }).click();
  await form.getByLabel("空间背景", { exact: false }).fill("每周五在现场核对签收单。");
  await form.getByRole("button", { name: "保存", exact: true }).click();
  await form.waitFor({ state: "hidden" });
  await page.getByRole("tab", { name: "动态" }).click();
  await page.getByRole("tab", { name: /学到的/ }).click();
  assert.match(await page.locator("#mkNotebook").innerText(), /现场签收日期/);
  await page.getByRole("tab", { name: /配置记录/ }).click();
  assert.match(await page.locator("#mkNotebook").innerText(), /关闭提交企业图谱提案/);
  assert.match(await page.locator("#mkNotebook").innerText(), /v2 · 空间背景/);
  if (shots) await page.screenshot({ path: join(shots, "assistant-activity.png"), animations: "disabled" });
  await page.locator('#side [data-act="market.assistant"][data-id="' + local.id + '"]').click();
  await page.getByRole("tab", { name: "动态" }).click();
  await page.locator('#mkNotebook [data-act="task"][data-id="' + task + '"]').click();
  await page.locator("#session-prompt").waitFor();
  stage = "从事项委派助手并撤回证据";
  const upstream = await command("item.create", { channel: s.channels[0].id, title: "确认抽样范围" });
  const openItem = async (key) => {
    await nav("items").click();
    await page.locator('#main [data-act="plan.detail"][data-id="' + key + '"]').first().click();
  };
  for (const after of ["", upstream]) {
    const title = after ? "复核工单样本" : "汇总工单样本";
    const origin = await command("message.send", { channel: s.channels[0].id, text: title });
    const item = await command("item.create", { channel: s.channels[0].id, message: origin, title });
    await openItem(item);
    await form.getByRole("button", { name: "派给助手" }).click();
    await form.getByLabel("执行助手").selectOption(local.id);
    await form.getByLabel("前置事项").selectOption(after);
    await evidence(memo, /协作备忘录 · v1$/).check();
    if (after && shots) await page.screenshot({ path: join(shots, "local-delegation.png") });
    await form.getByRole("button", { name: "确认委派" }).click();
    await form.getByRole("heading", { name: "本机委派" }).waitFor();
    if (after) {
      await form.getByRole("button", { name: "撤回授权" }).click();
      await form.getByText(/已撤权/).first().waitFor();
    }
    await form.getByRole("button", { name: "关闭", exact: true }).click();
    if (after) {
      await openItem(upstream);
      await form.getByRole("button", { name: "完成事项", exact: true }).click();
      await form.getByRole("button", { name: "重新打开" }).waitFor();
      await form.getByRole("button", { name: "关闭", exact: true }).click();
    }
    await page.waitForFunction(async ({ origin, blocked }) => {
      const s = (await (await fetch("/api/state")).json()).spaces[0];
      return s.channels[0].messages.some((m) => m.reply === origin &&
        (blocked ? m.body.includes("授权已撤回") : m.artifact));
    }, { origin, blocked: !!after });
    if (after) {
      await openItem(item);
      await form.getByText(/证据授权已撤回/).first().waitFor();
      if (shots) await page.screenshot({ path: join(shots, "local-delegation-blocked.png") });
      await form.getByRole("button", { name: "关闭", exact: true }).click();
    }
  }
  stage = "事项评论邀请独立审查助手";
  const primaryItem = (await snapshot()).items.find((row) => row.title === "汇总工单样本");
  const reviewer = await command("assistant.save", { name: "样本复核员", role: "核对工单原文", engine: "local" });
  await openItem(primaryItem.id);
  await form.getByRole("button", { name: "评论", exact: true }).click();
  await form.getByLabel("评论", { exact: true }).fill("@样本复核员 请按签收日期核对第 2 条记录");
  await form.getByRole("button", { name: "发表", exact: true }).click();
  await evidence(memo, /协作备忘录 · v1$/).check();
  await form.getByRole("button", { name: "确认邀请" }).click();
  await form.getByRole("button", { name: "查看审查意见" }).waitFor();
  const reviewed = await snapshot(), item = reviewed.items.find((row) => row.id === primaryItem.id);
  assert.equal(item.owner, primaryItem.owner);
  assert.equal(item.task, primaryItem.task);
  assert.equal(item.status, primaryItem.status);
  const reviewRun = reviewed.tasks.find((t) => t.id === item.reviews[0].task);
  assert.equal(reviewRun.assistant, reviewer);
  assert.notEqual(reviewRun.id, item.task);
  assert.deepEqual(reviewRun.inputs.map((d) => d.id), [memo]);
  assert.ok(reviewed.channels[0].messages.some((m) => m.reply === item.message &&
    m.relatedTask === reviewRun.id && m.body.includes("签收日期") && m.artifact === reviewRun.versions[0]));
  if (shots) await page.screenshot({ path: join(shots, "item-reviewer-comment.png"), animations: "disabled" });
  await form.getByRole("button", { name: "查看审查会话" }).click();
  await page.locator(".session-items").getByRole("button", { name: /汇总工单样本/ }).waitFor();
  stage = "负责人核对 I-01 与 W-17 后定案";
  const engine = "local";
  async function selectDiagnostic(temperature, budget, model = providerModel) {
    await form.getByLabel("诊断方式").selectOption("llamacpp");
    await form.getByLabel("模型标识").fill(model);
    await form.getByLabel("温度", { exact: true }).fill(String(temperature));
    await form.getByLabel("审查总预算（token）").fill(String(budget));
  }
  async function waitForReview(reviewId) {
    const deadline = Date.now() + 180000;
    let reviewedTask;
    do {
      reviewedTask = (await snapshot()).tasks.find((t) => t.reviewId === reviewId);
      if (["failed", "waiting", "paused"].includes(reviewedTask?.status)) throw Error(reviewedTask.events.at(-1).body);
      if (reviewedTask?.versions.length) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    } while (Date.now() < deadline);
    assert.ok(reviewedTask?.versions.length, "等待审查稿超时");
    return reviewedTask;
  }
  await command("assistant.save", { name: "响应时限审查员", role: "用提供的日志和访谈核对首次人工响应时限。", engine });
  const upload = async (name, bytes) => {
    const response = await fetch(base + "/api/upload?" + new URLSearchParams({ space: s.id, name }), {
      method: "POST", headers: { "content-type": "application/octet-stream" }, body: bytes });
    assert.equal(response.status, 201);
    return (await response.json()).id;
  };
  const interview = await upload("主管访谈 I-01.wav", readFileSync(new URL("./fixtures/i01-synthetic-interview.wav", import.meta.url)));
  const sample = await upload("工单日志 W-17.xlsx", await excelWorkbook({
    cols: ["工单", "提交", "首次人工响应", "时限（分钟）"], rows: [["W-17", "09:00", "09:12", "30"]]
  }).arrayBuffer());
  const origin = await command("message.send", { channel: s.channels[0].id, docs: [interview, sample], text: "昨日的工单是否全部超时？" });
  const key = await command("item.create", { channel: s.channels[0].id, message: origin, title: "核对首次响应", owner: "owner" });
  await openItem(key);
  await form.getByRole("button", { name: "查看来源消息" }).click();
  await page.locator('#main [data-act="doc"][data-id="' + interview + '"]').first().click();
  const recordingReader = page.locator("#readerDock:visible, #dialog[open]");
  await recordingReader.getByRole("button", { name: "添加时间戳转录" }).click();
  const spoken = "主管回忆，昨天每条工单的首次人工响应，都超过了三十分钟。";
  await form.getByRole("textbox").fill("00:00 [静音]\n00:03 " + spoken);
  await form.getByRole("button", { name: "保存转录" }).click();
  await recordingReader.getByRole("button", { name: "修改时间戳转录" }).waitFor();
  const transcript = (await snapshot()).docs.find(row => row.id === interview);
  assert.equal(transcript.revision, 2);
  assert.ok(transcript.body.includes(spoken));
  await recordingReader.getByRole("button", { name: /^(关闭预览|关闭)$/ }).click();
  const prerequisite = await command("item.create", { channel: s.channels[0].id, title: "确认当天的核算范围" });
  const policy = await command("doc.save", { title: "首次响应口径", body: "适用于昨日工单。\n以首次人工响应计算，时限为 30 分钟。" });
  await openItem(key);
  await form.getByRole("button", { name: "派给助手" }).click();
  await form.getByLabel("执行助手").selectOption(local.id);
  await form.getByLabel("先存为储备，手动放行").check();
  await form.getByLabel("前置事项").selectOption(prerequisite);
  await evidence(interview, /主管访谈 I-01\.wav · v2$/).check();
  await evidence(sample, /工单日志 W-17\.xlsx · v1$/).check();
  await form.getByRole("button", { name: "确认委派" }).click();
  await form.getByText(/储备中，等待放行/).first().waitFor();
  const ticket = async () => (await snapshot()).items.find((i) => i.id === key);
  assert.ok(!(await ticket()).task);
  await form.getByRole("button", { name: "放行委派" }).click();
  await form.getByText(/已放行委派 · 等待前置事项/).first().waitFor();
  assert.ok(!(await ticket()).task);
  await form.getByRole("button", { name: "关闭", exact: true }).click();
  await openItem(prerequisite);
  await form.getByRole("button", { name: "完成事项", exact: true }).click();
  await form.getByRole("button", { name: "重新打开" }).waitFor();
  await form.getByRole("button", { name: "关闭", exact: true }).click();
  let primary;
  for (let tries = 0; tries < 100; tries++) {
    const state = await snapshot();
    primary = state.tasks.find((t) => t.delegatedItem === key && !t.reviewId);
    if (primary?.versions.length && state.channels[0].messages.some((m) => m.reply === origin && m.artifact === primary.versions[0])) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.ok(primary?.versions.length);
  assert.ok((await snapshot()).channels[0].messages.some((m) => m.reply === origin && m.artifact === primary.versions[0]));
  assert.equal((await ticket()).owner, local.id);
  assert.equal((await ticket()).task, primary.id);

  stage = "同工单配置、调用与撤回 MCP 审查工具";
  const mcpModel = providerModel;
  mcp = await startResponseTimeTool();
  const catalog = async () => {
    await page.keyboard.press("Control+k");
    await page.locator("#query").fill("工作空间设置");
    await page.locator("#query").press("Enter");
    await form.getByRole("button", { name: "MCP 工具目录" }).click();
  };
  const assistant = (await snapshot()).assistants.find((a) => a.name === "响应时限审查员").id;
  const args = { ticket: "W-17", start: "09:00", end: "09:12" };
  await catalog();
  await form.getByRole("button", { name: "添加服务" }).click();
  await form.getByLabel("显示名称").fill("响应时限核算");
  await form.getByLabel("Streamable HTTP 地址").fill(mcp.url);
  await form.getByRole("button", { name: "添加服务" }).click();
  await form.getByRole("button", { name: "浏览工具" }).click();
  await form.getByRole("button", { name: "配置审查工具" }).click();
  await form.getByLabel("审查助手").selectOption(assistant);
  await form.getByLabel("发送给服务的 JSON 参数").fill(JSON.stringify(args));
  await form.getByRole("button", { name: "保存并启用" }).click();
  await form.getByRole("button", { name: "停用审查工具" }).waitFor();
  const binding = (await snapshot()).connectors.find((row) => row.url === mcp.url).bindings[0].id;
  await form.getByRole("button", { name: "关闭", exact: true }).click();

  for (const [index, question] of reviewQuestions.entries()) {
    stage = "工单响应审查与定案 · 第 " + (index + 1) + " 次";
    await openItem(key);
    await form.getByRole("button", { name: "评论", exact: true }).click();
    await form.getByLabel("评论", { exact: true }).fill("@响应时限审查员 " + question);
    await form.getByRole("button", { name: "发表", exact: true }).click();
    await evidence(interview, /主管访谈 I-01\.wav · v2$/).check();
    const model = index ? mcpModel : providerModel;
    if (index) {
      await evidence(sample, /工单日志 W-17\.xlsx · v1$/).check();
      await evidence(policy, /首次响应口径 · v1$/).check();
      await form.getByLabel("本次审查调用的 MCP 工具").selectOption(binding);
      await form.locator("#tool-target").getByText(/ticket = W-17/).waitFor();
      await form.getByLabel(/已核对目标/).check();
    }
    if (model) await selectDiagnostic(index ? 0.6 : 0.2, 2048, model);
    await form.getByRole("button", { name: "确认邀请" }).click();
    await form.getByRole("heading", { name: "协助审查" }).waitFor();
    const reviewId = (await snapshot()).items.find((row) => row.id === key).reviews[index].id;
    const reviewedTask = await waitForReview(reviewId);
    assert.equal((await ticket()).task, primary.id);
    assert.equal((await ticket()).owner, local.id);
    assert.notEqual(reviewedTask.id, primary.id);
    assert.equal(reviewedTask.assistant, assistant);
    assert.deepEqual(reviewedTask.inputs.map((d) => d.id).sort(), (index ? [interview, sample, policy] : [interview]).sort());
    assert.deepEqual(mcp.calls, index ? [{ name: "response_time", arguments: args }] : []);
    if (index) {
      assert.equal(reviewedTask.mcpBinding, binding);
      assert.equal(reviewedTask.mcpReceipts.length, 1);
      assert.equal(reviewedTask.mcpReceipts[0].text, "W-17 首次响应 12 分钟");
      await form.getByText("工具回执 · 响应时限核算 · response_time", { exact: true }).click();
      await form.getByText(reviewedTask.mcpReceipts[0].text, { exact: true }).waitFor();
      if (shots) await page.screenshot({ path: join(shots, "review-mcp-receipt.png"), animations: "disabled" });
    }
    if (model) {
      assert.equal(reviewedTask.engine, "llamacpp");
      const receipt = reviewedTask.diagnosticRuns.at(-1);
      assert.equal(receipt.model, model);
      assert.ok(Math.abs(receipt.temperature - (index ? 0.6 : 0.2)) < 0.00001);
      assert.ok(receipt.input > 0 && receipt.output > 0 && receipt.input + receipt.output <= 2048);
      await form.getByText("实际输入 " + receipt.input + "、输出 " + receipt.output + " token", { exact: false }).last().waitFor();
      console.log("审查回执", index + 1, JSON.stringify(receipt));
    }
    if (index) {
      await form.getByRole("button", { name: "查看来源消息", exact: true }).click();
      const draft = reviewedTask.versions.at(-1);
      const delivery = (await snapshot()).channels.flatMap((channel) => channel.messages)
        .find((message) => message.relatedTask === reviewedTask.id && message.artifact === draft);
      await page.locator("#msg-" + delivery.id).getByRole("button", { name: "核对证据并定案" }).click();
      assert.equal(await form.getByRole("combobox", { name: /^审查稿/ }).inputValue(), draft);
    } else {
      await form.locator('[data-act="plan.decision"][data-id="' + key + ':' + reviewId + '"]').click();
    }
    await form.getByText("查看所选稿原文").click();
    const draftBody = await form.locator("[data-draft-body]").innerText();
    assert.match(draftBody, /I[-‑–]?01/i);
    if (model) assert.match(draftBody, /追问 · \S[\s\S]*引文 · \S/);
    if (model) assert.ok(draftBody.startsWith("对原判断 · " + (index ? "有反证" : "证据不足")), draftBody);
    if (index && (model || engine !== "local")) {
      const diagnosis = draftBody.split("追问 · ")[0].split("引文 · ")[0];
      assert.match(diagnosis, /12\s*分|十二分钟/);
      if (model) {
        assert.equal(diagnosis.split("\n")[0], "对原判断 · 有反证");
        assert.match(diagnosis, /W[-‑–]?17/i);
        assert.match(diagnosis, /(?:30|三十)\s*分/);
        console.log("反证审查", diagnosis);
        if (shots) await page.screenshot({ path: join(shots, "diagnostic-review.png"), animations: "disabled" });
      }
    }
    await form.getByLabel("主管访谈 I-01.wav · v2").selectOption({ label: "00:03 · " + spoken });
    if (index) await form.getByLabel("工单日志 W-17.xlsx · v1").selectOption([
      { label: "记录!B2 · 09:00" }, { label: "记录!C2 · 09:12" }]);
    else await form.getByLabel("修改前诊断").fill(baseline);
    if (index) await form.getByLabel("首次响应口径 · v1").selectOption("2");
    await form.getByLabel("处理意见").selectOption(index ? "adopt" : "partial");
    await form.getByLabel("定案理由").fill(index ? rationale : "访谈没有附日志，先将主管的回忆记录为待验证假设。");
    await form.getByLabel("定案后诊断").fill(index ? corrected : hypothesis);
    await form.getByRole("button", { name: "确认定案" }).click();
    await form.getByRole("heading", { name: /诊断对照/ }).waitFor();
    const record = form.locator(".diagnosis-record").first();
    assert.match(await record.innerText(), index ? /定案后 · v3/ : /定案后 · v2/);
    if (index) {
      assert.ok((await record.innerText()).includes("记录!C2"));
      assert.ok((await record.innerText()).includes(hypothesis));
      assert.ok((await record.innerText()).includes(corrected));
      if (shots) await page.screenshot({ path: join(shots, "issue16-diagnosis-chain.png"), animations: "disabled" });
      await record.getByRole("button", { name: "核对原文位置" }).click();
      assert.match(await form.locator("mark").innerText(), /^2\s+以首次人工响应计算，时限为 30 分钟。$/);
      await form.getByRole("button", { name: "返回诊断对照" }).click();
      await record.getByRole("button", { name: "定位到录音" }).click();
      await form.getByText("已定位到 00:03").waitFor();
      const player = form.locator("audio");
      assert.ok(await player.evaluate((el) => el.duration > 3 && Math.abs(el.currentTime - 3) < .05));
      await player.evaluate(async (el) => { el.muted = true; await el.play(); });
      await page.waitForFunction(() => document.querySelector("#modalForm audio")?.currentTime > 3.2);
      await player.evaluate((el) => el.pause());
      if (shots) await page.screenshot({ path: join(shots, "original-interview.png"), animations: "disabled" });
      await form.getByRole("button", { name: "返回诊断对照" }).click();
      await record.locator("blockquote").filter({ hasText: "记录!B2" }).getByRole("button", { name: "定位到单元格" }).click();
      assert.equal(await form.locator('[data-selected-cell="B2"]:focus').innerText(), "09:00");
      await form.getByRole("button", { name: "返回诊断对照" }).click();
      await record.locator("blockquote").filter({ hasText: "记录!C2" }).getByRole("button", { name: "定位到单元格" }).click();
      const selected = form.locator('[data-selected-cell="C2"]:focus');
      assert.equal(await selected.innerText(), "09:12");
      assert.equal(await form.locator("caption").innerText(), "记录");
      assert.ok((await selected.locator("..").innerText()).includes("09:00"));
      if (shots) await page.screenshot({ path: join(shots, "original-workbook.png"), animations: "disabled" });
      await form.getByRole("button", { name: "返回诊断对照" }).click();
      const persisted = (await snapshot()).items.find((row) => row.id === key);
      assert.equal(await record.getByRole("button", { name: "打开第 1 稿审查意见" }).getAttribute("data-id"), persisted.decisions[1].draft);
      assert.equal(persisted.decisions.length, 2);
      const decision = persisted.decisions[1];
      assert.equal(decision.actor, "owner");
      assert.equal(decision.reviewId, reviewId);
      assert.equal(decision.task, reviewedTask.id);
      assert.equal(decision.draft, reviewedTask.versions.at(-1));
      assert.equal(decision.reason, rationale);
      assert.equal(decision.before.summary, hypothesis);
      assert.equal(decision.after.summary, corrected);
      assert.equal(persisted.owner, local.id);
      assert.equal(persisted.task, primary.id);
      console.log("同单定案", JSON.stringify({ ticket: "T-" + persisted.seq, primary: primary.id, review: reviewId,
        run: decision.task, draft: decision.draft, decision: decision.id, model: reviewedTask.model,
        before: decision.before.version, after: decision.after.version, mcp: reviewedTask.mcpReceipts[0].text }));
      await record.getByRole("button", { name: "打开第 1 稿审查意见" }).click();
      const reviewReader = page.locator("#readerDock:visible, #dialog[open]");
      await reviewReader.getByRole("heading", { name: /审查 T-/ }).first().waitFor();
      assert.match(await reviewReader.innerText(), /W[-‑–]?17/i);
      await reviewReader.getByRole("button", { name: /^(关闭预览|关闭)$/ }).click();
    } else {
      await form.getByRole("button", { name: "关闭", exact: true }).click();
    }
  }
  if (providerModel) {
    const budgets = [1];
    for (const budget of budgets) {
      stage = "同工单预算停止 · " + budget;
      await openItem(key);
      await form.getByRole("button", { name: "评论", exact: true }).click();
      await form.getByLabel("评论", { exact: true }).fill("@响应时限审查员 " + reviewQuestions[1]);
      await form.getByRole("button", { name: "发表", exact: true }).click();
      await evidence(interview, /主管访谈 I-01\.wav · v2$/).check();
      await evidence(sample, /工单日志 W-17\.xlsx · v1$/).check();
      await selectDiagnostic(0.6, budget);
      await form.getByRole("button", { name: "确认邀请" }).click();
      await form.getByText(budget === 1 ? /预算停止 · 输入需要/ : /预算停止 · 模型达到输出上限/).last().waitFor({ timeout: 180000 });
      const space = await snapshot(), item = space.items.find((i) => i.id === key);
      const stopped = space.tasks.find((t) => t.reviewId === item.reviews.at(-1).id);
      assert.equal(stopped.status, "paused");
      assert.equal(stopped.versions.length, 0);
      assert.equal(item.decisions.length, 2);
      if (budget === 1) {
        budgets.push(Number(stopped.budgetStop.match(/输入需要 (\d+) token/)[1]) + 1);
        assert.equal(stopped.diagnosticRuns?.length || 0, 0);
        assert.deepEqual(stopped.usage.at(-1).counts, { input: 0, output: 0 });
      }
      else {
        const receipt = stopped.diagnosticRuns.at(-1);
        assert.equal(receipt.input + receipt.output, budget);
        assert.equal(receipt.output, 1);
        await form.getByText(stopped.budgetStop, { exact: true }).last().scrollIntoViewIfNeeded();
        if (shots) await page.screenshot({ path: join(shots, "diagnostic-budget.png"), animations: "disabled" });
        await command("task.resume", { id: stopped.id });
        await form.getByText(/本次审查累计 token 已用完或已预留/).last().waitFor();
        const retried = (await snapshot()).tasks.find((t) => t.id === stopped.id);
        assert.equal(retried.status, "paused");
        assert.equal(retried.versions.length, 0);
        assert.deepEqual(retried.diagnosticRuns, stopped.diagnosticRuns);
      }
      console.log("预算回执", budget, stopped.budgetStop);
      await form.getByRole("button", { name: "关闭", exact: true }).click();
    }
  }
  stage = "同工单停用 MCP，复核旧授权和新审查";
  await catalog();
  await form.getByRole("button", { name: "停用审查工具" }).click();
  await form.getByRole("button", { name: "启用审查工具" }).waitFor();
  await form.getByRole("button", { name: "关闭", exact: true }).click();
  await assert.rejects(command("item.inviteReviewer", { id: key, assistant, text: "复核响应", docs: [interview, sample, policy],
    revisions: { [interview]: 2, [sample]: 1, [policy]: 1 }, mcpBinding: binding }), /未获此 MCP 工具授权/);
  await openItem(key);
  await form.getByRole("button", { name: "评论", exact: true }).click();
  await form.getByLabel("评论", { exact: true }).fill("@响应时限审查员 " + reviewQuestions[1]);
  await form.getByRole("button", { name: "发表", exact: true }).click();
  await evidence(interview, /主管访谈 I-01\.wav · v2$/).check();
  await evidence(sample, /工单日志 W-17\.xlsx · v1$/).check();
  await evidence(policy, /首次响应口径 · v1$/).check();
  assert.equal(await form.getByLabel("本次审查调用的 MCP 工具").count(), 0);
  if (mcpModel) await selectDiagnostic(0.6, 2048, mcpModel);
  await form.getByRole("button", { name: "确认邀请" }).click();
  await form.getByRole("heading", { name: "协助审查" }).waitFor();
  const disabled = await waitForReview((await ticket()).reviews.at(-1).id);
  assert.equal(disabled.mcpReceipts?.length || 0, 0);
  assert.deepEqual(mcp.calls, [{ name: "response_time", arguments: args }]);
  const finalSpace = await snapshot();
  assert.equal(finalSpace.tasks.filter((t) => t.delegatedItem === key && !t.reviewId).length, 1);
  assert.equal((await ticket()).decisions.length, 2);
  assert.equal((await ticket()).owner, local.id);
  assert.equal((await ticket()).task, primary.id);
  console.log("停用后同单审查", disabled.id, "本轮 0 次，服务累计调用", mcp.calls.length);
  await form.getByRole("button", { name: "关闭", exact: true }).click();
  stage = "窄屏";
  await page.setViewportSize({ width: 390, height: 844 });
  const narrowFailures = [];
  for (const view of Object.keys(pages)) {
    await nav(view).click();
    const viewport = await page.evaluate(() => {
      const { scrollWidth } = document.documentElement;
      if (scrollWidth <= innerWidth + 2) return { innerWidth, scrollWidth };
      const overflow = [...document.querySelectorAll("#shell *")].flatMap(element => {
        const box = element.getBoundingClientRect();
        return box.width && box.right > innerWidth + 2
          ? [{ element: element.id || element.getAttribute("class") || element.tagName, right: Math.round(box.right) }]
          : [];
      }).sort((a, b) => b.right - a.right).slice(0, 12);
      return { innerWidth, scrollWidth, overflow };
    });
    if (viewport.overflow) {
      narrowFailures.push({ view, ...viewport });
      if (shots) await page.screenshot({ path: join(shots, "narrow-" + view + ".png"), animations: "disabled" });
    }
  }
  assert.deepEqual({ narrowFailures, pageErrors: errors }, { narrowFailures: [], pageErrors: [] });
  console.log(
    "Verified reviewer mentions, independent review sessions and replies, named item delegation, revoked evidence, delivery in the original topic, eight desktop pages and narrow layouts, direct progress replies, per-draft activity, delivery in the source conversation, handoff/recovery, missing-engine errors, chat search and topics.",
  );
} catch (error) {
  if (page && shots) await page.screenshot({ path: join(shots, "failed.png"), animations: "disabled" }).catch(() => {});
  console.error(stage, error);
  if (diagnosisCalls.length) console.error("本机诊断夹具回执", JSON.stringify(diagnosisCalls));
  process.exitCode = 1;
} finally {
  try {
    if (mcp) await mcp.close();
    if (app) await app.close();
  } finally {
    if (host?.exitCode === null && host.signalCode === null) {
      const done = once(host, "exit");
      host.kill();
      await done;
    }
    if (diagnosisServer?.listening) {
      const closed = once(diagnosisServer, "close");
      diagnosisServer.close();
      await closed;
    }
    rmSync(data, {
      force: true,
      recursive: true,
      maxRetries: 6,
      retryDelay: 250,
    });
  }
}
