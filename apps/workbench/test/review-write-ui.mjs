import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { workbenchWindow } from "./main-window.mjs";
import { fixtureTLS, seedOriginals, until } from "./network-fixture.mjs";
import { checkpoint, captureFailure } from "./journey-receipt.mjs";
import { verifyReceiptBrowser } from "./client-receipts-ui.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const binary = process.env.MIRADESK_TEST_EXE;
const hostPath = binary ? join(dirname(binary), "resources/app/host.mjs") : join(root, "host.mjs");
const temp = join(root, ".local");
mkdirSync(temp, { recursive: true });
const data = mkdtempSync(join(temp, "review-write-"));
const callsFile = join(data, "approved-review-write-calls.jsonl");
const effects = join(data, "approved-review-writes");
const calls = () => existsSync(callsFile) ? readFileSync(callsFile, "utf8").trim().split("\n").map(JSON.parse) : [];
const receipts = () => existsSync(effects) ? readdirSync(effects).filter(file => file.endsWith(".json")) : [];
const screenshots = process.env.MIRADESK_TEST_SCREENSHOTS;
let child, app, page, base, env;
const pageErrors = [];
let stage = "启动";

async function startHost(crash = false) {
  child = spawn(process.execPath, ["--require", join(root, "test/review-write-fixture.cjs"),
    join(root, "test/host-fixture.mjs"), "--regression-license", hostPath],
  { env: { ...env, DAILY_TEST_STOP_AFTER_REVIEW_WRITE: crash ? "1" : "0" }, windowsHide: true, stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("宿主启动超时")), 15000);
    child.once("exit", code => { clearTimeout(timer); reject(Error("宿主提前退出 " + code)); });
    child.stdout.on("data", chunk => {
      if (String(chunk).includes("Daily " + base)) { clearTimeout(timer); resolve(); }
    });
  });
}
async function stopHost() {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const stopped = once(child, "exit");
  child.kill();
  await stopped;
}
async function desktop() {
  if (app) await app.close();
  app = await _electron.launch({ cwd: root, executablePath: binary || undefined,
    args: [...(binary ? [] : ["."]), "--disable-gpu", "--user-data-dir=" + join(data, "desktop")], env });
  page = await workbenchWindow(app, base);
  page.setDefaultTimeout(12000);
  page.on("pageerror", err => pageErrors.push(err.message));
}
const snapshot = async () => {
  const read = async () => (await (await fetch(base + "/api/state")).json()).spaces[0];
  try { return await read(); }
  catch (error) {
    if (error.cause?.code !== "ECONNRESET") throw error;
    return read();
  }
};
let space, item, topic, workbook, reviewer;
async function post(op, params, requestId = crypto.randomUUID()) {
  return fetch(base + "/api/command", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ op, params: { space, ...params }, requestId }) });
}
async function command(op, params, requestId) {
  const res = await post(op, params, requestId);
  const body = await res.json();
  assert.equal(res.status, 200, body.error);
  return body.id;
}
async function upload(name, bytes) {
  const res = await fetch(base + "/api/upload?" + new URLSearchParams({ space, name }), { method: "POST",
    headers: { "content-type": "application/octet-stream" }, body: bytes });
  assert.equal(res.status, 201);
  return (await res.json()).id;
}
const writeOn = (s, id) => s.items.find(i => i.id === item).reviewWrites.find(write => write.id === id);
const getWrite = async id => writeOn(await snapshot(), id);
const dialog = () => page.locator("#dialog");
const card = id => dialog().locator('[data-review-write="' + id + '"]');
async function fromTopic() {
  await page.locator('#main [data-act="plan.detail"][data-id="' + item + '"]').click();
  await dialog().getByRole("heading", { name: /W-17 审批复核/ }).waitFor();
}
async function invite(docs, assistant = reviewer) {
  const id = await command("item.inviteReviewer", { id: item, assistant, text: "核对 W-17 首次人工响应",
    docs, revisions: Object.fromEntries((await snapshot()).docs.filter(doc => docs.includes(doc.id)).map(doc => [doc.id, doc.revision || 1])) });
  const run = await until(snapshot, s => s.tasks.some(t => t.reviewId === id && t.versions.length));
  return { id, run: run.tasks.find(t => t.reviewId === id).id };
}
async function assertFinished(id) {
  const state = await snapshot(), write = writeOn(state, id);
  assert.equal(write.status, "completed");
  assert.deepEqual(write.result, { submittedAt: "09:00", respondedAt: "09:12", minutes: 12, limit: 30 });
  assert.deepEqual(write.source.cells, ["A2", "B2", "C2", "D2"]);
  assert.deepEqual(state.docs.filter(doc => doc.reviewWrite === id).map(doc => doc.id), [write.evidence]);
  const messages = state.channels.flatMap(room => room.messages).filter(m => m.reviewWrite === id);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].reply, topic);
  assert.equal(messages[0].id, write.receipt);
  assert.deepEqual(messages[0].docs, [write.evidence]);
  assert.match(await (await fetch(base + "/files/" + write.evidence)).text(), /09:00.*09:12.*12 分钟.*30 分钟/);
  assert.equal(state.tasks.filter(t => t.id === write.run).length, 1);
  const file = JSON.parse(readFileSync(join(effects, id + ".json"), "utf8"));
  assert.deepEqual(file.result, write.result);
  assert.deepEqual(file.source, write.source);
  return write;
}

try {
  const socket = net.createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  base = "http://127.0.0.1:" + port;
  const tls = await fixtureTLS(data);
  env = { ...process.env, DAILY_WORKBENCH_DATA: data, DAILY_WORKBENCH_PORT: String(port),
    DAILY_WORKBENCH_LAN_IP: "127.0.0.1", DAILY_WORKBENCH_LAN_PORT: String(tls.port),
    DAILY_WORKBENCH_TLS_CERT: tls.cert, DAILY_WORKBENCH_TLS_KEY: tls.key, DAILY_WORKBENCH_SITE_PORT: "" };
  delete env.ELECTRON_RUN_AS_NODE;
  await startHost();
  const blank = await snapshot();
  space = blank.id;
  assert.equal(blank.tasks.length, 0);
  assert.equal(blank.items.length, 0);
  await desktop();
  if (binary) assert.equal(await app.evaluate(({ app }) => app.isPackaged), true);
  checkpoint("空白顾问空间", { space, items: 0, sessions: 0 });
  const grant = await seedOriginals({ snapshot, command, upload });
  workbook = grant.workbook.doc;
  reviewer = grant.assistant;
  const docs = [grant.interview.doc, workbook];
  stage = "在频道将访谈和表格附到原话题";
  const main = page.locator("#main");
  await page.locator('#rail [data-id="chat"]').click();
  await page.locator("#side").getByRole("button", { name: /工作频道/ }).first().click();
  await main.locator('[data-act="attach"]').click();
  await dialog().getByLabel("I-01.wav", { exact: true }).check();
  await dialog().getByLabel("W-17.xlsx", { exact: true }).check();
  await dialog().getByRole("button", { name: "确定", exact: true }).click();
  const question = "核对访谈与工单中的首次人工响应，保留出处。";
  await main.getByRole("textbox", { name: "消息或任务要求" }).fill(question);
  await main.getByRole("button", { name: "发送", exact: true }).click();
  const source = await until(async () => (await snapshot()).channels.find(c => c.id === grant.channel).messages.find(m => m.body === question), Boolean);
  topic = source.id;
  assert.deepEqual(source.docs.toSorted(), docs.toSorted());
  assert.equal((await snapshot()).items.length, 0);
  checkpoint(stage, { topic, interview: docs[0], workbook });
  stage = "从原消息转为事项并邀请审查";
  const message = page.locator("#msg-" + topic);
  await message.hover();
  await message.getByRole("button", { name: "更多", exact: true }).click();
  const messageMenu = page.locator("#messageMenu");
  await messageMenu.getByRole("button", { name: "工作操作", exact: true }).click();
  await messageMenu.getByRole("button", { name: "转为事项", exact: true }).click();
  await dialog().getByLabel("事项标题").fill("W-17 审批复核");
  await dialog().getByRole("button", { name: "创建事项" }).click();
  item = await until(async () => (await snapshot()).items.find(i => i.message === topic)?.id, Boolean);
  await dialog().getByRole("button", { name: "评论", exact: true }).click();
  const reviewerName = blank.assistants.find(a => a.id === reviewer).name;
  await dialog().getByLabel("评论", { exact: true }).fill("@" + reviewerName + " 核对 W-17 首次人工响应。");
  await dialog().getByRole("button", { name: "发表", exact: true }).click();
  await dialog().getByLabel("I-01.wav · v2").check();
  await dialog().getByLabel("W-17.xlsx · v1").check();
  await dialog().getByRole("button", { name: "确认邀请" }).click();
  const reviewId = await until(async () => (await snapshot()).items.find(i => i.id === item).reviews?.[0]?.id, Boolean);
  const run = await until(async () => (await snapshot()).tasks.find(t => t.reviewId === reviewId && t.versions.length)?.id, Boolean);
  const review = { id: reviewId, run };
  checkpoint(stage, { item, topic, review: reviewId, run });

  stage = "桌面提交待审批";
  await dialog().getByRole("button", { name: "申请本机写入" }).click();
  await dialog().getByLabel("工单编号").fill("W-17");
  await dialog().getByRole("button", { name: "提交审批" }).click();
  await dialog().getByText("W-17 · 待审批").waitFor();
  const pending = (await snapshot()).items.find(i => i.id === item).reviewWrites[0];
  const id = pending.id;
  checkpoint(stage, { item, write: id });
  assert.equal(pending.review, review.id);
  const traceFor = async () => (await snapshot()).tasks.find(task => task.id === pending.run).trace;
  const awaiting = (await traceFor()).find(row => row.kind === "approval");
  assert.equal(awaiting.status, "waiting");
  assert.deepEqual(calls(), []);
  assert.deepEqual(receipts(), []);
  assert.equal((await snapshot()).docs.filter(d => d.reviewWrite).length, 0);
  if (screenshots) await dialog().screenshot({ path: join(screenshots, "review-write-awaiting.png") });

  stage = "重启后从原话题批准，写入完成后中断";
  await stopHost();
  await startHost(true);
  await desktop();
  await page.locator("#main").getByRole("button", {name:"收件箱",exact:true}).click();
  await page.locator('#main [data-act="mail.inboxFilter"][data-id="pending"]').click();
  const openWrite = page.getByRole("button",{name:"核对写入",exact:true});
  await openWrite.waitFor();
  assert.equal(await openWrite.count(),1);
  if (screenshots) await page.screenshot({path:join(screenshots,"write-inbox.png")});
  await openWrite.click();
  await card(id).getByText("W-17 · 待审批").waitFor();
  await page.keyboard.press("Escape");
  await fromTopic();
  await card(id).getByText("W-17 · 待审批").waitFor();
  assert.deepEqual(calls(), []);
  const approval = page.waitForRequest(req => req.url().endsWith("/api/command") &&
    req.postDataJSON()?.op === "item.approveReviewWrite");
  const crash = once(child, "exit");
  await card(id).getByRole("button", { name: "批准写入" }).click();
  const approvedRequest = (await approval).postDataJSON().requestId;
  assert.equal((await crash)[0], 86);
  assert.deepEqual(calls(), [id]);
  assert.deepEqual(receipts(), [id + ".json"]);
  const beforePublish = JSON.parse(readFileSync(join(data, "workspace.json"), "utf8")).spaces[0];
  assert.equal(writeOn(beforePublish, id).status, "writing");
  assert.equal(beforePublish.docs.filter(d => d.reviewWrite === id).length, 0);
  assert.equal(beforePublish.channels.flatMap(c => c.messages).filter(m => m.reviewWrite === id).length, 0);

  stage = "重启后补回证据和回执，重送批准";
  await startHost();
  await until(snapshot, s => writeOn(s, id).status === "completed");
  const result = await assertFinished(id);
  const recoveredTrace = await traceFor();
  const approvalRow = recoveredTrace.find(row => row.id === awaiting.id);
  const writeStep = recoveredTrace.find(row => row.tool === "local.response-time-record");
  assert.equal(approvalRow.status, "completed");
  assert.equal(writeStep.status, "completed");
  assert.equal(writeStep.parentId, approvalRow.id);
  assert.equal(recoveredTrace.filter(row => row.docId === result.evidence && row.parentId === writeStep.id).length, 1);
  checkpoint(stage, { write: id, evidence: result.evidence, receipt: result.receipt, origin: topic, calls: calls().length });
  const params = { id: item, write: id };
  assert.equal(await command("item.approveReviewWrite", params, approvedRequest), id);
  assert.equal(await command("item.approveReviewWrite", params), id);
  assert.equal(await command("item.requestReviewWrite", { id: item, reviewId: review.id, doc: workbook, ticket: "W-17" }), id);
  assert.deepEqual(calls(), [id]);
  await desktop();
  await fromTopic();
  await card(id).getByText("W-17 · 已写入并回传").waitFor();
  if (screenshots) await dialog().screenshot({ path: join(screenshots, "review-write-recovered.png") });
  await card(id).getByRole("button", { name: "查看原话题回执" }).click();
  await page.locator("#thread-msg-" + result.receipt).getByText(/本机写入回执 · W-17 09:00 提交，09:12/).waitFor();
  console.log(JSON.stringify({ item, review: review.id, run: result.run, origin: topic, write: id,
    evidence: result.evidence, receipt: result.receipt, calls: calls().length, source: result.source, result: result.result }));

  stage = "核对相反证据并生成可追溯交付";
  const getItem = async () => (await snapshot()).items.find(i => i.id === item);
  const requestDelivery = async decision => post("item.prepareReviewedDelivery", { id: item, decision, expectedRevision: (await getItem()).revision });
  assert.equal((await requestDelivery("pending")).ok, false);
  const single = process.env.DAILY_REVIEW_SINGLE === "1";
  const interviewReview = single ? null : await invite([docs[0]], await command("assistant.save", {
    name: "访谈复核员", role: "记录单方访谈的范围", engine: "local" }));
  await fromTopic();
  const hypothesis = "主管回忆所有工单超时，尚待核对日志。";
  const summary = "W-17 于 09:00 提交、09:12 首次人工响应，耗时 12 分钟，在 30 分钟时限内；全量超时率待核算。";
  async function decide(which, first) {
    await dialog().locator('[data-act="plan.decision"][data-id="' + item + ':' + which.id + '"]').click();
    await dialog().getByLabel("I-01.wav · v2").selectOption({ index: 0 });
    if (first || single) await dialog().getByLabel("修改前诊断").fill(single ? hypothesis : "待确认首次响应时限");
    if (!first) await dialog().getByLabel("W-17.xlsx · v1").selectOption([{label:"记录!B2 · 09:00"},{label:"记录!C2 · 09:12"}]);
    await dialog().getByLabel("处理意见").selectOption(first ? "partial" : "adopt");
    await dialog().getByLabel("定案理由").fill(first ? "单方回忆仍需工单日志支持。" : "W-17 两个时间戳对该单构成反证。");
    await dialog().getByLabel("定案后诊断").fill(first ? hypothesis : summary);
    await dialog().getByRole("button",{ name:"确认定案" }).click();
    await dialog().getByRole("heading", { name:/诊断对照/ }).waitFor();
    return (await getItem()).decisions.at(-1);
  }
  let partial;
  if (interviewReview) {
    partial = await decide(interviewReview, true);
    const blocked = await requestDelivery(partial.id);
    assert.match((await blocked.json()).error, /审查意见待负责人处理/);
    assert.equal((await snapshot()).items.filter(row => row.reviewedSource).length, 0);
    await dialog().getByRole("button", { name:"返回事项" }).click();
  }
  const verdict = await decide(review, false);
  assert.equal(verdict.before.summary, hypothesis);
  assert.ok(verdict.citations.some(c => c.cell === "C2" && c.quote === "09:12"));
  checkpoint("对照旧诊断并采纳审查稿", { item, topic, review: review.id, draft: verdict.draft, decision: verdict.id,
    workbook, cells: verdict.citations.filter(c => c.cell).map(c => c.cell) });
  await dialog().getByRole("button", { name:"根据定案准备交付" }).click();
  await dialog().getByRole("button", { name:"打开交付稿" }).waitFor();
  const savedDelivery = (await getItem()).decisions.at(-1).delivery;
  assert.equal(await command("item.prepareReviewedDelivery", { id:item, decision:verdict.id }), savedDelivery.item);
  if (screenshots) await dialog().screenshot({ path: join(screenshots, "reviewed-solution.png") });
  await dialog().getByRole("button", { name:"打开交付稿" }).click();
  await page.locator("#readerDock #documentPreview").waitFor();
  assert.match(await page.locator("#readerDock #documentPreview").innerText(), /记录!B2.*09:00/);
  await stopHost();
  await startHost();
  const reopened = await snapshot();
  const solution = reopened.items.find(row => row.id === savedDelivery.item);
  const doc = reopened.docs.find(row => row.id === savedDelivery.doc);
  assert.equal(solution.reviewedSource.item, item);
  assert.deepEqual(doc.reviewedSource.evidence, [result.evidence]);
  assert.deepEqual(doc.reviewedSource.decisions, partial ? [verdict.id, partial.id] : [verdict.id]);
  assert.equal(doc.reviewedSource.solution, solution.id);
  assert.equal(reopened.channels.flatMap(c => c.messages).find(m => m.id === solution.message).reply, topic);
  stage = "客户签收固定 v2，负责人查看回执";
  const signed = await verifyReceiptBrowser({ base, space, cmd: command, data,
    reviewed: { id:doc.id, title:doc.title, summary, binary } });
  assert.equal(signed.doc, doc.id);
  assert.equal(signed.sourceRevision, 2);
  checkpoint("客户签收固定稿", { item, topic, decision: verdict.id, solution: solution.id, doc: doc.id, revision: signed.sourceRevision, customer: signed.actorId });
  console.log("同单固定稿次签收", JSON.stringify({ item, topic, draft:verdict.draft, review:review.id,
    decision:verdict.id, solution:solution.id, doc:doc.id, evidence: result.evidence, write:id,
    signedBy:signed.actorId, version:signed.version, customerQuote:signed.quote }));
  await desktop();

  await fromTopic();
  await dialog().getByRole("button", { name:/查看诊断对照/ }).click();
  await dialog().getByRole("button", { name:"查看方案交付" }).click();
  await dialog().getByRole("button", { name:"打开交付稿" }).click();
  await page.locator("#readerDock .reader-controls > summary").click();
  await page.locator("#readerDock").getByRole("button", { name:/查看客户交付与签收/ }).click();
  await dialog().getByText("已签收", {exact:true}).waitFor();
  assert.match(await dialog().innerText(), /内部资料当前 v3/);
  await dialog().getByRole("button", { name:"关闭", exact:true }).first().click();

  stage = "取消后重启并重送请求";
  const canceledReview = await invite(docs);
  const canceledParams = { id: item, reviewId: canceledReview.id, doc: workbook, ticket: "W-17" };
  const canceled = await command("item.requestReviewWrite", canceledParams);
  await fromTopic();
  await card(canceled).getByRole("button", { name: "取消写入" }).click();
  await card(canceled).getByText("W-17 · 已取消").waitFor();
  await stopHost();
  await startHost();
  await desktop();
  await fromTopic();
  await card(canceled).getByText("W-17 · 已取消").waitFor();
  assert.equal(await command("item.requestReviewWrite", canceledParams), canceled);
  assert.equal(await command("item.cancelReviewWrite", { id: item, write: canceled }), canceled);
  assert.equal((await post("item.approveReviewWrite", { id: item, write: canceled })).status, 400);
  assert.equal((await post("item.retryReviewWrite", { id: item, write: canceled })).status, 400);
  assert.deepEqual(receipts(), [id + ".json"]);
  assert.deepEqual(calls(), [id]);
  const afterCancel = await snapshot();
  assert.equal(afterCancel.docs.filter(d => d.reviewWrite === canceled).length, 0);
  assert.equal(afterCancel.channels.flatMap(c => c.messages).filter(m => m.reviewWrite === canceled).length, 0);
  console.log("PASS 取消后重启仍为已取消，重送不产生写入、Evidence 或原话题回执");

  stage = "失败和不确定状态";
  const failureReview = await invite(docs);
  const failed = await command("item.requestReviewWrite", { id: item, reviewId: failureReview.id, doc: workbook, ticket: "W-17" });
  const failedParams = { id: item, write: failed };
  const inaccessibleTemp = join(effects, failed + ".tmp");
  mkdirSync(inaccessibleTemp);
  await command("item.approveReviewWrite", failedParams);
  await until(() => getWrite(failed), w => w.status === "failed");
  await card(failed).getByRole("status").filter({ hasText: "REVIEW_WRITE_FAILED" }).waitFor();
  assert.deepEqual(calls(), [id]);
  rmSync(inaccessibleTemp, { recursive: true });
  const conflict = join(effects, failed + ".json");
  writeFileSync(conflict, "test conflict");
  await card(failed).getByRole("button", { name: "重试写入" }).click();
  await card(failed).getByRole("status").filter({ hasText: "REVIEW_WRITE_UNCERTAIN" }).waitFor();
  const attempts = (await getWrite(failed)).history.length;
  await card(failed).getByRole("button", { name: "核对已有回执" }).click();
  await until(() => getWrite(failed), w => w.status === "uncertain" && w.history.length === attempts + 2);
  await card(failed).getByRole("status").filter({ hasText: "REVIEW_WRITE_UNCERTAIN" }).waitFor();
  assert.equal(readFileSync(conflict, "utf8"), "test conflict");
  assert.deepEqual(calls(), [id]);
  assert.equal((await getWrite(failed)).evidence, undefined);
  assert.equal((await getWrite(failed)).receipt, undefined);
  assert.deepEqual(pageErrors, []);
  checkpoint("取消、失败及不确定写入验证", { item, canceled, failed, calls: calls().length });
  console.log("PASS 已知失败可重试；冲突文件保持原样，结果待确认只核对回执，不重新写入");
} catch (error) {
  await captureFailure(page, stage);
  console.error(stage);
  throw error;
} finally {
  try { await app?.close(); } finally {
    await stopHost();
    rmSync(data, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 });
  }
}
