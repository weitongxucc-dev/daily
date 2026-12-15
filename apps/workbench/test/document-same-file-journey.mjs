// Windows portable acceptance. Requires the integrated #91, #92 and #93 build.
// Optional DAILY_DOCUMENT_JOURNEY_SHOTS writes screenshots, including the failure stage.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { complete, initial, makeTask, runCommand } from "../model.mjs";
import { synchronizePrivacy } from "../privacy.mjs";
import { edits, first, missingNote, privateLine, second } from "./annotation-provider-fixture.mjs";
import { annotationDeepSeekRelay } from "./annotation-deepseek-relay.mjs";
import { workbenchWindow } from "./main-window.mjs";
import { until } from "./network-fixture.mjs";

const binary = process.env.MIRADESK_TEST_EXE;
const electron = binary || process.env.DAILY_TEST_SOURCE_ELECTRON;
assert.ok(process.platform === "win32" && electron, "请指定 Windows Daily.exe 或源码 Electron");
const mode = process.env.DAILY_DOCUMENT_JOURNEY_MODE || "fixture";
assert.ok(["fixture", "relay-fixture", "deepseek"].includes(mode), "DAILY_DOCUMENT_JOURNEY_MODE 模式无效");
const live = mode === "deepseek";
const throughRelay = mode !== "fixture";
const apiKey = live ? process.env.DAILY_LIVE_DEEPSEEK_KEY : undefined;
if (live) assert.ok(apiKey?.trim(), "未注入 DAILY_LIVE_DEEPSEEK_KEY。未进行真实请求。");
const writeNote = throughRelay
  ? "改得更具体。分别把「嫩芽长高了。」提议改为「嫩芽从泥土里探出了头。」、把「晴天写下观察。」提议改为「下午记下观察。」。输出两个独立修改，留给用户分别取舍。"
  : "改得更具体";
const researchNote = throughRelay
  ? "核对数据依据。引文没有附逐日测量记录，证据不足时请保持原文并返回 needs_confirmation，说明还缺什么。"
  : "核对数据依据";
const inputs = [{ engine: "claude", input: { note: writeNote, quote: first } },
  { engine: "codex", input: { note: researchNote, quote: second } }];
const liveModels = { claude: process.env.DAILY_LIVE_DEEPSEEK_WRITER_MODEL || "deepseek-flash",
  codex: process.env.DAILY_LIVE_DEEPSEEK_RESEARCH_MODEL || "deepseek-flash" };
const shots = process.env.DAILY_DOCUMENT_JOURNEY_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const cwd = fileURLToPath(new URL("..", import.meta.url));
const root = mkdtempSync(join(tmpdir(), "daily-same-file-"));
const data = join(root, "host");
const engines = join(root, "engines");
const profile = join(root, "windows-profile");
for (const folder of [data, engines, profile]) mkdirSync(folder);

// Only these local protocol fixtures produce assistant replies. No account or online model is used.
const fixture = new URL("./annotation-provider-fixture.mjs", import.meta.url).href;
function installTestEngines(relayUrl) {
  for (const [engine, cli] of [["claude", "@anthropic-ai/claude-code/cli.js"], ["codex", "@openai/codex/bin/codex.js"]]) {
    const file = join(engines, "node_modules", cli);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "import(" + JSON.stringify(fixture) + ").then(({run})=>run(" +
      [engine, engines, relayUrl || null].map((value) => JSON.stringify(value)).join(",") + "));\n");
  }
}

const state = initial(), space = state.spaces[0], channel = space.channels[0];
synchronizePrivacy(space);
const writer = space.assistants.find((bot) => bot.engine === "claude");
const researcher = space.assistants.find((bot) => bot.engine === "codex");
if (throughRelay) {
  writer.model = liveModels.claude;
  researcher.model = liveModels.codex;
}
const delivery = makeTask(space, channel, writer, "交付两份《科学的春天》观察记");
const basename = "科学的春天.md";
const secondPath = "乙组/课堂/" + basename;
const firstFile = { path: "甲组/课前/" + basename, text: "# 课前资料\r\n\r\n甲组独有的文件内容。\r\n" };
const summary = "交付说明独有的文字：两个小组的观察稿已经交齐。";
const body = "\uFEFF# 科学的春天\r\n\r\n" + [first, second, privateLine, "> 观察比猜测可靠。",
  "| 季节 | 观察 |\r\n| :--- | ---: |\r\n| 春天 | 嫩叶 |"].join("\r\n\r\n") + "\r\n";
const secondFile = { path: secondPath, text: body };
const accepted = body.replace(edits[0].before, edits[0].after);
const typed = accepted.replace("| 春天 | 嫩叶 |", "| 春天 | 新叶 |");
const sourceFiles = [firstFile, secondFile];
complete(space, delivery, summary, sourceFiles);
synchronizePrivacy(space);
const docId = delivery.versions[0];
const group = runCommand(state, "team.create", { space: space.id, name: "合成 · 同名稿件回归",
  assistants: [writer.id, researcher.id], members: [], lead: writer.id });
const multi = makeTask(space, space.channels.find(row => row.id === group), writer, "分组观察简报");
const groupSecond = { path: secondPath, text: "# 乙组的固定旧稿\n\n原记录尚待复核。\n" };
complete(space, multi, "群组第 1 稿说明", [firstFile, groupSecond]);
const groupLatest = { path: secondPath, text: "# 乙组的内部新稿\n\n新记录已经复核。\n" };
complete(space, multi, "群组第 2 稿说明", [groupLatest, firstFile]);
const [groupOldId, groupLatestId] = multi.versions;
synchronizePrivacy(space);
writeFileSync(join(data, "workspace.json"), JSON.stringify(state));

// Keep the browser's origin and profile stable across actual host and Electron restarts.
const socket = net.createServer();
socket.listen(0, "127.0.0.1");
await once(socket, "listening");
const port = socket.address().port;
await new Promise((resolve) => socket.close(resolve));
const base = "http://127.0.0.1:" + port;
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
  !/^(ANTHROPIC_|CLAUDE_(CODE_|CONFIG_)|CODEX_|OPENAI_|KIMI_|MOONSHOT_|MIRADESK_|DAILY_WORKBENCH_|DAILY_LIVE_DEEPSEEK_|ELECTRON_RUN_AS_NODE|USERPROFILE$|APPDATA$|LOCALAPPDATA$)/i.test(name)));
Object.assign(env, { UserProfile: profile, APPDATA: join(profile, "Roaming"), LOCALAPPDATA: join(profile, "Local"),
  DAILY_WORKBENCH_DATA: data, DAILY_WORKBENCH_PORT: String(port), DAILY_WORKBENCH_LAN_IP: "", DAILY_WORKBENCH_SITE_PORT: "" });
// Windows may provide Path or PATH. Keep only one so the fixtures are always resolved first.
const pathKey = Object.keys(env).find((name) => name.toUpperCase() === "PATH");
const pathValue = pathKey ? env[pathKey] : "";
if (pathKey) delete env[pathKey];
env.PATH = engines + delimiter + pathValue;

let child, app, page, relay, failure, stage = "启动隔离 Windows 工作台";
const errors = [];
const byName = (scope, name) => scope.getByRole("button", { name, exact: true });
const dock = () => page.locator("#readerDock");
const reader = () => dock().locator("#documentPreview");
const selector = () => dock().getByLabel("切换文件");
const editor = () => dock().locator("#readerEditor");
const raw = () => editor().getByRole("textbox", { name: "编辑 Markdown 源文" });
const annotations = () => dock().getByRole("region", { name: "文档批注" });
const noteCard = (note) => annotations().getByRole("article").filter({ hasText: note });
const calls = () => readFileSync(join(engines, "prompt.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
const norm = (text) => text.replaceAll("\r\n", "\n");

async function mockDeepSeek(_url, config) {
  const { model, messages } = JSON.parse(config.body);
  const changed = messages[0].content.includes(writeNote);
  const feedback = changed ? { status: "changed", reason: "合成写作反馈", changes: edits }
    : { status: "needs_confirmation", reason: "合成回执：缺少逐日测量记录。", changes: [] };
  return Response.json({ model, usage: { prompt_tokens: 91, completion_tokens: 31 },
    choices: [{ message: { content: JSON.stringify(feedback) } }] });
}

async function api(path, params) {
  const response = await fetch(base + path, params && { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify(params) });
  const result = await response.json();
  assert.ok(response.ok, result.error || String(response.status));
  return result;
}
const command = (op, params) => api("/api/command", { op, params: { space: space.id, ...params }, requestId: crypto.randomUUID() });
const snapshot = async () => (await api("/api/state")).spaces[0];

async function start() {
  child = spawn(process.execPath, ["test/host-fixture.mjs", "--regression-license",
    ...(binary ? [join(dirname(binary), "resources/app/host.mjs")] : [])],
    { cwd, env, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
  child.stderr.on("data", (chunk) => process.stderr.write(chunk));
  await until(async () => {
    if (child.exitCode !== null) throw Error("隔离宿主退出 " + child.exitCode);
    try { return (await api("/api/health")).app; } catch { return null; }
  }, (name) => name === "daily-workbench");
}

async function stop() {
  if (child && child.exitCode === null && !child.signalCode) {
    const stopped = once(child, "exit");
    child.kill();
    await stopped;
  }
  child = undefined;
}

async function launch() {
  app = await _electron.launch({ cwd, executablePath: electron, env, timeout: 30000,
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(root, "desktop")] });
  page = await workbenchWindow(app, base);
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1500, height: 980 });
}

async function shot(name) {
  if (shots && page && !page.isClosed())
    await page.screenshot({ path: join(shots, name + ".png"), animations: "disabled" });
}

async function openChat(id = docId) {
  await page.locator('#rail [data-id="chat"]').click();
  await page.locator("#side").getByRole("button", { name: new RegExp(channel.name) }).first().click();
  await page.locator('#main [data-act="doc"][data-id="' + id + '"]').first().click();
}

async function openLibrary(id) {
  await page.locator('#rail [data-id="docs"]').click();
  await page.locator('[data-act="files.open"][data-id="' + id + '"]').first().click();
  await dock().waitFor();
}

async function selectSecond() {
  await selector().selectOption("1");
  await reader().getByText(first, { exact: true }).waitFor();
  assert.equal(await selector().inputValue(), "1");
  assert.equal(await selector().locator("option:checked").textContent(), secondPath);
  assert.equal(await dock().locator("#readerTitle").textContent(), basename);
  assert.doesNotMatch(await reader().innerText(), /交付说明独有|甲组独有/);
}

async function comment() {
  const buttons = dock().getByRole("button", { name: /^(评论|文档批注)$/ });
  assert.equal(await buttons.count(), 1, "文件阅读器只能有一个批注入口");
  await buttons.click();
  await annotations().waitFor();
  assert.equal(await page.locator("dialog[open]").count(), 0, "批注应留在文档右栏");
}

async function addNote(note, excerpt) {
  if (excerpt) {
    await reader().getByText(excerpt, { exact: true }).evaluate((paragraph) => {
      paragraph.closest("#documentPreview").focus({ preventScroll: true });
      const range = new Range();
      range.selectNodeContents(paragraph);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
    });
  }
  await byName(annotations(), excerpt ? "添加选段批注" : "添加全文批注").click();
  await annotations().getByRole("textbox", { name: "批注意见" }).fill(note);
  await byName(annotations(), "保存意见").click();
  await noteCard(note).waitFor();
}

async function openEditor() {
  await dock().locator('[data-act="reader.edit"]').click();
  await editor().waitFor();
  if (await raw().isHidden()) await byName(editor(), "Markdown 源文").click();
  assert.equal(await page.locator("dialog[open]").count(), 0);
}

async function download(file, expectedName, expectedBody) {
  const path = join(root, file);
  await app.evaluate(({ session }, path) => {
    globalThis.journeyDownload = new Promise((resolve) => {
      const timeout = setTimeout(() => resolve({ state: "timeout" }), 10000);
      session.defaultSession.once("will-download", (_event, item) => {
        item.setSavePath(path);
        item.once("done", (_event, state) => {
          clearTimeout(timeout);
          resolve({ state, filename: item.getFilename() });
        });
      });
    });
  }, path);
  await dock().locator("#documentReaderDownload").click();
  assert.deepEqual(await app.evaluate(() => globalThis.journeyDownload), { state: "completed", filename: expectedName });
  assert.deepEqual(readFileSync(path), Buffer.from(expectedBody, "utf8"), "下载字节应与所选正文完全一致");
}

try {
  if (throughRelay) relay = await annotationDeepSeekRelay({ key: apiKey || "synthetic-relay-fixture",
    assignments: inputs.map((entry) => ({ ...entry, model: liveModels[entry.engine] })),
    ...(!live && { request: mockDeepSeek }) });
  installTestEngines(relay?.url);
  await start();
  await command("doc.finalize", { id: docId, revision: 1, expectedFinal: null });
  await launch();
  await page.locator("#readerDock").evaluate((dock) => {
    dock.addEventListener("daily:document-target", (event) => { globalThis.lastJourneyReaderTarget = event.detail; });
  });
  await openChat();
  stage = "同名文件的阅读目标";
  assert.deepEqual(await selector().locator("option").allTextContents(), [firstFile.path, secondPath]);
  await reader().getByText("甲组独有的文件内容。").waitFor();
  await selectSecond();
  await dock().getByText(/当前稿已定稿/).first().waitFor();
  const context = await page.evaluate(() => globalThis.lastJourneyReaderTarget);
  assert.deepEqual(context.target, { docId, fileIndex: 1, revision: 1, path: secondPath, text: body });
  assert.equal(context.space, space.id);
  assert.equal(context.source.task, delivery.id);
  await page.reload();
  await reader().getByText(first, { exact: true }).waitFor();
  assert.equal(await selector().inputValue(), "1", "重载后应回到原来选中的同名文件");
  await page.locator("#draft").fill("聊天草稿保留在工作频道");
  await shot("01-second-file");

  stage = "按原引文分工与逐处取舍";
  await comment();
  await addNote(writeNote, first);
  await addNote(researchNote, second);
  await addNote("私下备忘，仅自己阅读");
  await noteCard(writeNote).getByLabel("收件助手").selectOption(writer.id);
  await noteCard(researchNote).getByLabel("收件助手").selectOption(researcher.id);
  await byName(annotations(), "核对收件人与引文").click();
  assert.doesNotMatch(await annotations().innerText(), /私下备忘/);
  await byName(annotations(), "确认分发").click();
  const writing = noteCard(writeNote), research = noteCard(researchNote);
  const responseTimeout = live ? 85000 : 15000;
  await research.getByText("需确认", { exact: true }).waitFor({ timeout: responseTimeout });
  await writing.getByText("已提修改", { exact: true }).waitFor({ timeout: responseTimeout });
  const changes = writing.locator(".annotation-change");
  assert.equal(await changes.count(), 2);
  assert.deepEqual(await changes.locator("del").allTextContents(), edits.map((edit) => edit.before));
  assert.deepEqual(await changes.locator("ins").allTextContents(), edits.map((edit) => edit.after));
  await byName(changes.nth(0), "接受").click();
  await changes.nth(0).getByText("已接受", { exact: true }).waitFor();
  await byName(changes.nth(1), "拒绝").click();
  await changes.nth(1).getByText("已拒绝", { exact: true }).waitFor();
  await byName(writing, "标为已解决").click();
  await writing.getByText("意见已解决", { exact: true }).waitFor();
  assert.equal(await selector().inputValue(), "1");
  assert.equal(await page.locator("#draft").inputValue(), "聊天草稿保留在工作频道");
  assert.deepEqual(calls().sort((a, b) => a.engine.localeCompare(b.engine)), inputs);
  if (throughRelay) {
    assert.equal(relay.receipts.length, 2);
    const actual = await snapshot();
    for (const receipt of relay.receipts) {
      assert.equal(receipt.http, 200);
      assert.equal(receipt.requestModel, liveModels[receipt.engine]);
      assert.ok(receipt.reportedModel && receipt.inputTokens > 0 && receipt.outputTokens > 0);
      const usage = actual.tasks.find((task) => task.annotationReview?.doc === docId && task.engine === receipt.engine).usage.at(-1);
      assert.equal(usage.requestedModel, receipt.requestModel);
      assert.deepEqual(usage.counts, { input: receipt.inputTokens, output: receipt.outputTokens });
      if (receipt.engine === "claude") assert.equal(usage.reportedModel, receipt.reportedModel);
    }
  }
  await shot("02-review-decisions");

  stage = "另存修订稿并继续编辑";
  await byName(annotations(), "用已接受修改保存修订稿").click();
  await reader().getByText(edits[0].after + edits[1].before, { exact: true }).waitFor();
  const copy = (await snapshot()).docs.find((doc) => doc.annotationDraft?.doc === docId);
  assert.ok(copy && copy.id !== docId);
  assert.deepEqual([copy.annotationDraft.fileIndex, copy.annotationDraft.revision, copy.body, copy.privateOwner],
    [1, 1, accepted, "owner"]);
  await openEditor();
  assert.equal(await raw().inputValue(), norm(accepted));
  await raw().fill(norm(typed));
  await byName(dock(), "返回阅读").click();
  assert.equal((await snapshot()).docs.find((doc) => doc.id === copy.id).body, accepted, "未显式保存的编辑不得写入宿主");
  await shot("03-unsaved-draft");

  stage = "停机重启后恢复同一私人稿";
  await app.close();
  app = undefined;
  await stop();
  await start();
  await launch();
  await openLibrary(copy.id);
  await openEditor();
  await editor().getByText("已恢复本机草稿", { exact: true }).waitFor();
  assert.equal(await raw().inputValue(), norm(typed));
  const saveRequest = page.waitForRequest((request) => request.url().endsWith("/api/command") &&
    request.postDataJSON()?.op === "doc.revise");
  await shot("04-recovered-draft");
  await byName(dock(), "保存版本").click();
  const { params } = (await saveRequest).postDataJSON();
  assert.deepEqual([params.id, params.fileIndex, params.expectedRevision, params.path],
    [copy.id, -1, 1, copy.filePath || copy.title]);
  const saved = await until(async () => (await snapshot()).docs.find((doc) => doc.id === copy.id),
    (doc) => doc?.revision === 2);
  assert.equal(saved.body, typed);
  const history = await api("/api/library?" + new URLSearchParams({ space: space.id, id: copy.id, to: "1" }));
  assert.equal(history.body, accepted);
  stage = "保存同一私人稿 v2 后继续阅读";
  await reader().getByText("新叶", { exact: true }).waitFor();

  stage = "下载与原稿定稿回查";
  await download("rev2.md", saved.title, typed);
  await openChat();
  await selectSecond();
  await dock().getByText(/当前稿已定稿/).first().waitFor();
  await download("original-second.md", basename, body);
  await selector().selectOption("0");
  await reader().getByText("甲组独有的文件内容。").waitFor();
  await download("original-first.md", basename, firstFile.text);
  await selectSecond();
  await comment();
  await noteCard("私下备忘，仅自己阅读").getByText("未分发", { exact: true }).waitFor();
  await noteCard(researchNote).getByText("需确认", { exact: true }).waitFor();
  const final = await snapshot(), source = final.docs.find((doc) => doc.id === docId);
  assert.equal(source.body, summary);
  assert.deepEqual(source.files, sourceFiles);
  assert.equal(source.libraryFinal.revision, 1);
  assert.deepEqual(final.tasks.find((task) => task.id === delivery.id).versions, [docId]);
  const notes = source.annotationReviews;
  assert.equal(notes.length, 3);
  assert.ok(notes.every((note) => note.target.docId === docId && note.target.fileIndex === 1 &&
    note.target.path === secondPath && note.target.revision === 1));
  assert.deepEqual(notes.find((note) => note.assignment?.assistant === writer.id).choices, [true, false]);
  assert.equal(notes.find((note) => note.note === "私下备忘，仅自己阅读").assignment, undefined);
  assert.equal(calls().length, 2);
  assert.equal((final.items || []).length, 0);
  assert.deepEqual(errors, []);
  await shot("05-original-final");

  stage = "受控缺失回复仍显示原文与重试";
  const missingText = "这是专用于无回复回归的合成句子。";
  const missingDoc = (await command("doc.save", { title: "无回复检查.md", body: missingText })).id;
  await command("message.post", { channel: channel.id, docs: [missingDoc], text: "用于受控无回复回归" });
  await openChat(missingDoc);
  await comment();
  await addNote(missingNote);
  const missingCard = noteCard(missingNote);
  await missingCard.getByLabel("收件助手").selectOption(writer.id);
  await byName(annotations(), "核对收件人与引文").click();
  await byName(annotations(), "确认分发").click();
  await missingCard.getByText("未收到反馈", { exact: true }).waitFor();
  await byName(missingCard, "重试此条").waitFor();
  const failed = await snapshot();
  assert.equal(failed.docs.find((doc) => doc.id === missingDoc).body, missingText);
  assert.equal(failed.docs.find((doc) => doc.id === missingDoc).annotationReviews[0].feedback, undefined);
  assert.deepEqual(calls().at(-1).input, { note: missingNote, quote: missingText });
  assert.deepEqual(errors, []);
  assert.equal((failed.items || []).length, 0);
  if (throughRelay) assert.equal(relay.receipts.length, 2);
  await shot("06-no-feedback");

  stage = "从群聊和资料库重开固定版本，切稿依完整文件路径";
  await page.locator('#side [data-id="' + group + '"]').first().click();
  await page.locator('#main [data-act="doc"][data-id="' + groupOldId + '"][data-file-index="1"]').first().click();
  await reader().getByText("原记录尚待复核。", { exact: true }).waitFor();
  await page.locator("#draft").fill("群聊草稿跨版本保留");
  const versions = () => dock().getByLabel("查看同一文件的其他稿次");
  assert.equal(await versions().inputValue(), groupOldId);
  await versions().selectOption(groupLatestId);
  await reader().getByText("新记录已经复核。", { exact: true }).waitFor();
  assert.equal(await selector().inputValue(), "0");
  assert.equal(await page.locator("#draft").inputValue(), "群聊草稿跨版本保留");
  await openLibrary(groupLatestId);
  await versions().selectOption(groupOldId);
  await reader().getByText("原记录尚待复核。", { exact: true }).waitFor();
  assert.equal(await selector().inputValue(), "1");
  await download("group-fixed-v1.md", basename, groupSecond.text);
  await shot("07-group-old-reopened-from-library");
  assert.equal((await snapshot()).items?.length || 0, 0);
  console.log(JSON.stringify({ packaged: Boolean(binary), model: live ? "DeepSeek HTTPS via test CLI bridges" :
    mode === "relay-fixture" ? "simulated DeepSeek HTTP response via local test relay" : "local CLI protocol fixtures",
    docId, secondPath, privateCopy: copy.id, sourceRevision: 1, savedRevision: 2, downloads: 4, assignments: 2,
    controlledMissingReply: true, items: 0, shots }));
} catch (error) {
  await shot("failed").catch(() => {});
  failure = Error(stage, { cause: error });
  throw failure;
} finally {
  try {
    try {
      await app?.close();
    } finally {
      try {
        await stop();
      } finally {
        if (relay) {
          await relay.close();
          console.log(JSON.stringify({ mode, deepSeekReceipts: relay.receipts }));
        }
      }
    }
    rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 500 });
  } catch (error) {
    if (!failure) throw error;
    console.error("清理隔离验收档案失败", error);
  }
}
