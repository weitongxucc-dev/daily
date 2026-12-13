// Run from windows-live-group-document.ps1. Models run inside the packaged production host.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { initial } from "../model.mjs";
import { edits, first, second } from "./annotation-provider-fixture.mjs";
import { delivery, model, openDocumentSseFixture, original, other, pathA, pathB, researchNote, researchTag,
  withheld, writeNote, writeTag } from "./group-document-sse-fixture.mjs";
import { workbenchWindow } from "./main-window.mjs";
import { until } from "./network-fixture.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
const mode = process.env.DAILY_FULL_DOCUMENT_MODE;
const sealed = process.env.DAILY_FULL_DOCUMENT_DPAPI_FILE;
const shots = process.env.DAILY_FULL_DOCUMENT_SHOTS;
assert.ok(process.platform === "win32" && binary && sealed && ["sse", "deepseek"].includes(mode),
  "请从 windows-live-group-document.ps1 启动");
assert.ok(!process.env.DAILY_LIVE_DEEPSEEK_KEY, "明文凭据不得进入 Node 验收进程");
const hostPath = join(dirname(binary), "resources/app/host.mjs");
assert.ok(existsSync(join(dirname(hostPath), "model-providers.mjs")), "候选包缺少正式供应商模块");
if (shots) mkdirSync(shots, { recursive: true });
const root = mkdtempSync(join(tmpdir(), "daily-live-group-"));
const data = join(root, "host");
const vault = join(data, "model-vault");
mkdirSync(vault, { recursive: true });
const cwd = fileURLToPath(new URL("..", import.meta.url));
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
  !/^(DAILY_|MIRADESK_|ANTHROPIC_|CLAUDE_|CODEX_|OPENAI_|DEEPSEEK_|KIMI_|MOONSHOT_|ELECTRON_RUN_AS_NODE|USERPROFILE$|LOCALAPPDATA$|APPDATA$|PATH$)/i.test(name)));
const path = Object.keys(process.env).find((key) => key.toLowerCase() === "path");
const fallbackFile = join(root, "unexpected-legacy-cli");
for (const target of ["@anthropic-ai/claude-code/cli.js", "@openai/codex/bin/codex.js", "@moonshot-ai/kimi-code/dist/main.mjs"]) {
  const cli = join(root, "node_modules", target);
  mkdirSync(dirname(cli), { recursive: true });
  writeFileSync(cli, "import('node:fs').then(fs=>{if(process.argv.includes('--version'))console.log('0.0.0 isolated');" +
    "else{fs.writeFileSync(" + JSON.stringify(fallbackFile) + ",'legacy engine invoked');process.exitCode=3;}});\n");
}
Object.assign(env, { PATH: root + delimiter + (path ? process.env[path] : ""), USERPROFILE: root,
  LOCALAPPDATA: join(root, "local"), APPDATA: join(root, "roaming"),
  DAILY_WORKBENCH_DATA: data, DAILY_WORKBENCH_LAN_IP: "", DAILY_WORKBENCH_SITE_PORT: "" });

const provider = { id: crypto.randomUUID(), generation: crypto.randomUUID(), credential: crypto.randomUUID(),
  name: "独立验收 DeepSeek", protocol: "openai-chat", access: "owner", enabled: true,
  models: [{ id: model, name: model, efforts: [], manual: true }], checks: {} };
const reference = { providerId: provider.id, engine: "openai", modelId: model };
const state = initial(), space = state.spaces[0];
const writer = space.assistants.find((bot) => bot.engine === "claude");
const researcher = space.assistants.find((bot) => bot.engine === "codex");
for (const bot of [writer, researcher]) bot.modelSelection = { ...reference, source: "provider" };
const live = mode === "deepseek";
const html = process.env.DAILY_HTML_REVIEW === "1" ? await import("./windows-html-review.mjs") : null;
const groupText = html ? html.htmlRequest : live ? [
  "请一起写一篇《科学的春天》，以窗台上的发芽实验为线索。写作助手先写故事，研究助手独立核对哪些观察需要证据。",
  "总控请结合两人的建议，交付两份 Markdown 文件。第一份是旧稿 " + pathA + "，内容原样保留：" + other,
  "第二份是 " + pathB + "，写成约 400 字的完整作文，标题用一级标题。请以这份课堂作文为主稿，旧稿只作对照。文中把下面两行观察日记作为待核实的原始记录，各自独立成段，前后空行，逐字保留，不加引号、引用符或编号。",
  first, second, "要说明没有逐日的测量数据，不能把日记里的数字当作已经证实的事实。交付说明只写一句摘要。",
].join("\n\n") : [
  "这是合成课堂写作，主题《科学的春天》。写作和研究各用约 220 字纯文本独立回复，真实输出正文。",
  "研究只指出原文缺逐日测量依据，不添加数据。总控汇总时，使用“交付说明”作为独立摘要，",
  "并只输出一个 JSON 交付对象，包含下面两份同名 Markdown，按给出的顺序和原文保存。",
  JSON.stringify(delivery),
].join("\n");
const title = "合成《科学的春天》分工";

let child, app, page, server, base, stage = "初始化正式供应商与临时 DPAPI";
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const dock = () => page.locator("#readerDock");
const notes = () => dock().getByRole("region", { name: "文档批注" });
const preview = () => dock().locator("#documentPreview");
const dialog = () => page.locator("#dialog");
const card = (note) => notes().getByRole("article").filter({ hasText: note });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function snapshot() {
  // Polling is read-only. Never replay a command or a provider request.
  const get = () => fetch(base + "/api/state", { headers: { connection: "close" } });
  const response = await get().catch(error => {
    if (error.cause?.code !== "ECONNRESET" || child.exitCode !== null) throw error;
    return get();
  });
  assert.equal(response.status, 200);
  return (await response.json()).spaces[0];
}
const outbound = (op) => page.waitForRequest((request) => request.url().endsWith("/api/command") &&
  request.postDataJSON()?.op === op);
async function command(op, params) {
  const response = await fetch(base + "/api/command", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ op, params: { space: space.id, ...params }, requestId: crypto.randomUUID() }) });
  assert.ok(response.ok, op + " HTTP " + response.status);
  return (await response.json()).id;
}
async function shot(name) {
  if (!shots || !page || page.isClosed()) return;
  const path = join(shots, name + ".png");
  try {
    await page.screenshot({ path, animations: "disabled", timeout: 12000 });
  } catch (err) {
    if (err.name !== "TimeoutError") throw err;
    // An occluded Windows renderer may not deliver a compositor frame.
    await page.bringToFront();
    await page.screenshot({ path, animations: "disabled", timeout: 20000 });
  }
}
async function boot() {
  const socket = net.createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  base = "http://127.0.0.1:" + port;
  env.DAILY_WORKBENCH_PORT = String(port);
  child = spawn(process.execPath, ["test/host-fixture.mjs", "--regression-license", hostPath],
    { cwd, env, windowsHide: true, stdio: "ignore" });
  await until(async () => {
    if (child.exitCode !== null) throw Error("隔离宿主启动失败 " + child.exitCode);
    try { return (await (await fetch(base + "/api/health")).json()).app; } catch { return null; }
  }, (app) => app === "daily-workbench");
}
async function pick(slot) {
  await slot.locator(".model-picker-model").click();
  const picker = page.getByRole("dialog", { name: "模型选择" });
  await picker.getByRole("searchbox", { name: "搜索模型" }).fill(model);
  await picker.getByRole("button", { name: /deepseek-flash.*独立验收 DeepSeek/ }).click();
  await button(picker, "确认选择").click();
}
async function addNote(note, excerpt) {
  if (excerpt) await preview().getByText(excerpt, { exact: true }).evaluate((paragraph) => {
    const selected = window.getSelection();
    const range = new Range();
    range.selectNodeContents(paragraph);
    selected.removeAllRanges();
    selected.addRange(range);
  });
  await button(notes(), excerpt ? "添加选段批注" : "添加全文批注").click();
  await notes().getByRole("textbox", { name: "批注意见" }).fill(note);
  await button(notes(), "保存意见").click();
  await card(note).waitFor();
}
function usage(task) {
  const row = task?.usage?.at(-1);
  assert.equal(task?.modelSelection?.providerId, provider.id, "运行必须保留正式供应商来源");
  assert.equal(task.modelSelection.modelId, model);
  assert.equal(row?.requestedModel, model);
  assert.match(row.reportedModel || "", /^deepseek[-.\w]*$/i);
  assert.ok(row.counts?.input > 0 && row.counts?.output > 0, "供应商应上报两个实际计数");
  return { requested: row.requestedModel, reported: row.reportedModel, input: row.counts.input, output: row.counts.output };
}
async function checkMeters(rows, tools, prefix) {
  const stats = page.locator(".trace-stats strong");
  await stats.first().waitFor({timeout:12000});
  assert.deepEqual((await stats.allTextContents()).map(v => Number(v.replace(/,/g, ""))),
    [rows.length, tools, ...["input", "output"].map(k => rows.reduce((a, r) => a + r[k], 0))]);
  await shot(prefix + "-side");
  await page.locator(".trace-scroll").locator("..").locator("[data-expand]").click();
  await shot(prefix + "-full");
}
async function checkGroupTrace(current, run, receipts) {
  const intervals = run.steps.map(step => {
    const task = current.tasks.find(row => row.id === step.task);
    const calls = task.trace.filter(e => e.kind === "model");
    assert.equal(calls.length, 1);
    const call = calls[0];
    assert.ok(call.started && call.finished && call.status === "completed");
    assert.equal(call.responseCount, 1);
    assert.match(call.summary, /分工授权/);
    return [Date.parse(call.started), Date.parse(call.finished)];
  });
  assert.ok(Math.max(intervals[0][0], intervals[1][0]) < Math.min(intervals[0][1], intervals[1][1]), "两人应并行执行");
  await page.getByRole("button", {name:"查看协作过程",exact:true}).first().click({timeout:12000});
  await checkMeters(receipts, 0, "06-team");
  await page.locator("[data-close][aria-label='关闭处理过程']").click();
  await page.locator(".trace-stats").waitFor({state:"hidden"});
}
async function checkMcp() {
  const state = await snapshot();
  const channel = state.channels.find(row => row.assistantId === writer.id).id;
  const tool = "markdown-outline";
  await command("tool.install", {tool});
  await command("tool.assign", {tool,assistant:writer.id,enabled:true});
  const doc = await command("doc.save",{title:"观察记录.md",body:"# 窗台观察\n\n第一天记录播种。\n\n## 第三天\n\n观察到出芽。"});
  await page.locator('#side [data-id="' + channel + '"]').first().click();
  await command("message.post", {channel, docs:[doc], modelSelection:reference,
    text:"根据附件及 Markdown 大纲工具的结果，请直接告诉我一级标题和二级标题，不生成文件。"});
  let recalled = false;
  const deadline = Date.now()+90000;
  while (Date.now() < deadline) {
    const next = await snapshot();
    const task = next.tasks.find(t => !state.tasks.some(old => old.id === t.id));
    if (!recalled && task?.status === "running") {
      const id = task.id;
      const item = await command("session.enqueue",{id,text:"这条补充将在开始前撤回。",modelSelection:reference});
      const queued = (await snapshot()).tasks.find(t=>t.id===id);
      assert.equal(queued.followups.find(r=>r.id===item)?.modelSelection?.providerId,reference.providerId);
      assert.equal(queued.steerEpoch, undefined);
      await command("session.recall",{id,item});
      recalled = true;
    }
    if (task && !["running","queued"].includes(task.status)) {
      assert.ok(recalled && !task.followups?.length);
      assert.equal(task.usage.length,1);
      const trace = task.trace || [];
      const steps = trace.filter(e => e.kind === "tool");
      assert.equal(steps.length,1,"必须触发一次授权 MCP");
      const step = steps[0];
      assert.equal(step.status,"completed");
      assert.match(step.result, /返回 2 个标题/);
      assert.ok(step.finished && trace.some(e=>e.kind==="model" && e.seq>step.seq && e.status==="completed"));
      assert.equal(next.items.length,0);
      const row = usage(task);
      await page.locator("#main .timeline [data-act='trace.open']").last().click({timeout:12000});
      await checkMeters([row],1,"07-mcp");
      await page.locator(".trace-list").getByRole("button",{name:/宿主预读/}).first().click({timeout:10000});
      await page.locator(".trace-detail").getByText(/返回 2 个标题/).first().waitFor({timeout:10000});
      await shot("08-tool");
      return {recalled,method:step.tool, result:step.result, model:row};
    }
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  throw Error("MCP 及模型未完成");
}
async function waitRun(channel, origin) {
  const deadline = Date.now() + (mode === "deepseek" ? 240000 : 30000);
  while (Date.now() < deadline) {
    const current = await snapshot();
    const run = current.channels.find((row) => row.id === channel)?.messages.find((row) => row.id === origin)?.teamRun;
    if (run?.status === "completed") return { current, run };
    assert.ok(!["failed", "revoked", "canceled", "budget"].includes(run?.status), "群分工状态 " + run?.status);
    await sleep(200);
  }
  throw Error("等候群协作汇总超时");
}

try {
  server = mode === "sse" ? await openDocumentSseFixture(html?.fixtureReply) : undefined;
  provider.endpoint = server?.endpoint || "https://api.deepseek.com";
  const cipher = readFileSync(sealed, "ascii");
  assert.ok(/^[a-zA-Z0-9+/]{32,4096}={0,2}$/.test(cipher), "隔离 DPAPI 密文格式不正确");
  writeFileSync(join(vault, provider.credential + ".dpapi"), cipher, { flag: "wx", mode: 0o600 });
  space.modelProviders = [provider];
  writeFileSync(join(data, "workspace.json"), JSON.stringify(state));
  await boot();
  const ready = await snapshot();
  assert.ok(ready.modelCatalog?.some((row) => row.providerId === provider.id && row.modelId === model && row.available));
  const group = await command("team.create", { name: title, members: [], assistants: [writer.id, researcher.id], lead: writer.id });
  // Setup creates only the group's empty origin. Actual model selection and dispatch below are UI actions.
  const origin = await command("message.post", { channel: group, text: groupText });
  app = await _electron.launch({ cwd, executablePath: binary, env,
    args: ["--disable-gpu", "--disable-backgrounding-occluded-windows", "--user-data-dir=" + join(root, "desktop")] });
  page = await workbenchWindow(app, base);
  page.setDefaultTimeout(mode === "deepseek" ? 90000 : 15000);
  await page.setViewportSize({ width: 1560, height: 980 });
  if (live && process.env.DAILY_OFFICE_SAMPLES) {
    stage = "Word、PowerPoint、Excel 正文预览与私信核对";
    const { verifyOffice } = await import("./windows-office-flow.mjs");
    await verifyOffice({ folder: process.env.DAILY_OFFICE_SAMPLES, page, writer, snapshot, pick, usage, shot });
  }
  await page.locator('#rail [data-id="chat"]').click();
  await page.locator('#side [data-id="' + group + '"]').first().click();
  await page.evaluate(() => {
    const lengths = globalThis.verifiedLiveLengths = {};
    const scan = () => {
      for (const view of document.querySelectorAll("[data-answer-stream]")) {
        const measured = view.innerText?.trim().length;
        if (!measured || !view.getClientRects().length) continue;
        const samples = lengths[view.dataset.answerStream] ??= [];
        if (!samples.includes(measured)) samples.push(measured);
      }
    };
    new MutationObserver(scan).observe(document.querySelector("#main"), {
      subtree: true, childList: true, characterData: true, attributes: true,
    });
    globalThis.automaticallyOpened = [];
    document.querySelector("#readerDock").addEventListener("daily:document-target", ({ detail }) => {
      globalThis.automaticallyOpened.push([detail.target.docId, detail.target.fileIndex]);
    });
  });
  stage = "群聊选择两位助手及汇总模型";
  await button(page.locator("#msg-" + origin), "分工协作").click();
  const write = dialog().locator('[data-participant="' + writer.id + '"]');
  const research = dialog().locator('[data-participant="' + researcher.id + '"]');
  for (const [slot, instruction] of [[write, writeTag], [research, researchTag]]) {
    await slot.locator('[name="join"]').check();
    const requirement = slot === write
      ? "从孩子每天守着一粒种子的细节写起，写约 240 字故事正文，留出核实数字的悬念。"
      : "就生长记录是否可信，写约 300 字的核查建议。指出缺失的对照和测量记录。";
    await slot.locator('[name="instruction"]').fill(live ? requirement + "本步骤只交普通正文，首行直接写中文，不用 JSON、代码块或文件包装。文件全部由总控最后生成。" :
      instruction + "。只给纯文本，请按照群需求开展。");
    await pick(slot);
  }
  assert.equal(await dialog().locator('[name="primary"]').inputValue(), writer.id);
  await dialog().locator(".team-advanced summary").click();
  const summaryAssistant = dialog().locator('[name="summaryAssistant"]');
  assert.equal(await summaryAssistant.inputValue(), "");
  await summaryAssistant.selectOption(writer.id);
  await pick(dialog().locator("#teamLeadModel"));
  await shot("01-group-model-selection");
  const confirmation = outbound("team.confirm");
  await button(dialog(), "确认分工").click();
  const selections = (await confirmation).postDataJSON().params.modelSelections;
  for (const id of [writer.id, researcher.id]) {
    assert.equal(selections?.[id]?.providerId, provider.id);
    assert.equal(selections[id].modelId, model);
  }
  await dialog().waitFor({ state: "hidden" });
  await page.locator("#draft").fill("主稿生成途中仍在编辑这条合成消息");
  await page.locator("#draft").focus();

  stage = "两位助手的流式正文与群汇总";
  const liveShot = page.waitForFunction(() => Object.values(globalThis.verifiedLiveLengths || {}).some((list) => list.length > 1),
    null, { timeout: mode === "deepseek" ? 90000 : 12000 }).then(() => shot("02-streaming")).catch(() => {});
  const { current, run } = await waitRun(group, origin);
  await liveShot;
  const liveLengths = await page.evaluate(() => globalThis.verifiedLiveLengths);
  const contributors = run.steps.filter((step) => step.key !== "summary");
  assert.equal(contributors.length, 2);
  const incompleteStreams = contributors.filter((step) => (liveLengths[step.task] || []).length < 2);
  console.log(JSON.stringify({streams:contributors.map(step=>{
    const task = current.tasks.find(t=>t.id===step.task);
    const call = task.trace.find(e=>e.kind==="model");
    return {samples:liveLengths[task.id]?.length||0,
      afterFirstMs:call?.firstTextAt ? Date.parse(call.finished)-Date.parse(call.firstTextAt) : null};
  })}));
  const groupReceipts = run.steps.map((step) => usage(current.tasks.find((task) => task.id === step.task)));
  const docId = run.steps.find((step) => step.key === "summary").result;
  const source = current.docs.find((doc) => doc.id === docId);
  if (html) {
    stage = "HTML 原稿、元素与区域批注、逐条取舍及重启";
    assert.equal(incompleteStreams.length, 0);
    const restart = async () => {
      await app.close();
      const ended = once(child, "exit");
      child.kill();
      await ended;
      await boot();
      app = await _electron.launch({ cwd, executablePath: binary, env,
        args: ["--disable-gpu", "--disable-backgrounding-occluded-windows", "--user-data-dir=" + join(root, "desktop")] });
      page = await workbenchWindow(app, base);
      await page.locator("#rail").waitFor();
      await until(async () => app.windows().some(win => win.url() === base + "/island.html"), Boolean);
      await app.windows().find(win => win.url() === base + "/island.html").waitForLoadState("load");
      await page.locator('#side [data-id="' + group + '"]').first().click();
      await page.locator("#msg-" + origin).waitFor();
      await shot("08-restarted");
    };
    const reviewed = await html.reviewHtml({ app, page, source, button, dock, notes, card, shot, snapshot,
      writer, researcher, usage, restart });
    assert.ok(!existsSync(fallbackFile));
    if (server) assert.deepEqual(server.calls.map(c=>c.phase).sort(),
      ["research","research-annotation","summary","write","write-annotation"]);
    console.log(JSON.stringify({ mode, groupReceipts, ...reviewed }));
  } else {
  assert.ok(source.body && !source.body.includes(first));
  assert.deepEqual(source.files.map(file => file.path), [pathA, pathB]);
  assert.equal(source.files[0].text.trim(), other);
  const essay = source.files[1].text;
  if (live) {
    assert.match(essay, /^# .*科学的春天/);
    assert.ok(essay.length > 200 && essay.includes(first) && essay.includes(second));
  } else {
    assert.ok(source.body.includes(delivery.delivery));
    assert.deepEqual(source.files, delivery.files);
  }
  assert.equal(source.primaryFile, pathB);
  await dock().waitFor();
  assert.equal(await dock().getByLabel("切换文件").locator("option:checked").textContent(), pathB);
  await preview().getByText(first, { exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(() => globalThis.automaticallyOpened), [[docId, 1]]);
  assert.equal(await page.locator("#draft").inputValue(), "主稿生成途中仍在编辑这条合成消息");
  assert.equal(await page.locator("#draft").evaluate((field) => field === document.activeElement), true);
  assert.equal(await page.locator("#dialog[open]").count(), 0);
  await shot("03-same-delivery-reader");

  stage = "同一份右栏文档向两个正式供应商任务分发批注";
  await button(dock(), "文档批注").click();
  await addNote(writeNote, first);
  await addNote(researchNote, second);
  await addNote(withheld);
  await card(writeNote).getByLabel("收件助手").selectOption(writer.id);
  await card(researchNote).getByLabel("收件助手").selectOption(researcher.id);
  await button(notes(), "核对收件人与引文").click();
  assert.doesNotMatch(await notes().innerText(), /未授权的第三条意见/);
  await button(notes(), "确认分发").click();
  const feedback = card(writeNote), pending = card(researchNote);
  await feedback.getByText("已提修改", { exact: true }).waitFor();
  await pending.getByText("需确认", { exact: true }).waitFor();
  const changes = feedback.locator(".annotation-change");
  assert.deepEqual(await changes.locator("del").allTextContents(), edits.map((edit) => edit.before));
  assert.deepEqual(await changes.locator("ins").allTextContents(), edits.map((edit) => edit.after));
  await button(changes.nth(0), "接受").click();
  await changes.nth(0).getByText("已接受", { exact: true }).waitFor();
  await button(changes.nth(1), "拒绝").click();
  await changes.nth(1).getByText("已拒绝", { exact: true }).waitFor();
  await shot("04-annotation-decisions");

  stage = "取舍后的新版本和原件核对";
  await button(notes(), "用已接受修改保存修订稿").click();
  const accepted = essay.replace(edits[0].before, edits[0].after);
  await preview().getByText(edits[0].after + edits[1].before, { exact: true }).waitFor();
  const final = await snapshot();
  const unchanged = final.docs.find((doc) => doc.id === docId);
  const saved = final.docs.find((doc) => doc.annotationDraft?.doc === docId);
  assert.ok(saved && saved.id !== docId);
  assert.deepEqual([saved.annotationDraft.fileIndex, saved.annotationDraft.revision, saved.body], [1, source.version, accepted]);
  assert.deepEqual(unchanged.files, source.files);
  const reviews = unchanged.annotationReviews;
  assert.equal(reviews.length, 3);
  assert.ok(reviews.every((note) => note.target.docId === docId && note.target.fileIndex === 1 &&
    note.target.path === pathB && note.target.revision === source.version));
  assert.deepEqual(reviews.find((note) => note.note === writeNote).choices, [true, false]);
  assert.equal(reviews.find((note) => note.note === withheld).assignment, undefined);
  const annotationReceipts = reviews.filter((note) => note.assignment).map((note) =>
    usage(final.tasks.find((task) => task.id === note.assignment.task)));
  assert.equal(annotationReceipts.length, 2);
  assert.equal((final.items || []).length, 0);
  assert.ok(!existsSync(fallbackFile), "触发了旧引擎，不能作为正式供应商验收");
  if (server) {
    assert.deepEqual(server.calls.map(({ phase }) => phase).sort(), ["research", "research-annotation", "summary", "write", "write-annotation"]);
    assert.ok(server.calls.filter(({ phase }) => ["write", "research"].includes(phase)).every(({ streamed }) => streamed));
  }
  await shot("05-revised-document");
  assert.equal(incompleteStreams.length, 0, "至少一位参与者的增量不足两次，实际采样次数 " +
    contributors.map((step) => (liveLengths[step.task] || []).length).join(", "));
  stage = "群消息汇总和实际 Token 核对";
  await checkGroupTrace(current, run, groupReceipts);
  stage = "真实授权工具和模型独立计数";
  const mcp = live ? await checkMcp() : undefined;
  console.log(JSON.stringify({ mode, mcp, upstream: server ? "controlled loopback SSE" : "DeepSeek HTTPS",
    docId, fileIndex: 1, path: pathB, revision: source.version, revisedDoc: saved.id,
    increments: contributors.map((step) => liveLengths[step.task].length),
    essayLength: essay.length, groupReceipts, annotationReceipts, withheld: true, items: 0 }));
  }
} catch (error) {
  await shot("failed").catch(() => {});
  if (server) console.log(JSON.stringify({ mode, fixtureRequests: server.calls }));
  throw Error(stage, { cause: error });
} finally {
  if (app) await app.close();
  if (child && child.exitCode === null && !child.signalCode) {
    const ended = once(child, "exit");
    child.kill();
    await ended;
  }
  if (server) await server.close();
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
}
