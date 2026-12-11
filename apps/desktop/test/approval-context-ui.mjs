import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const workbench = createRequire(new URL("../../workbench/package.json", import.meta.url));
const { _electron } = workbench("playwright-core");
const desktop = fileURLToPath(new URL("../", import.meta.url));
const local = join(desktop, ".local");
mkdirSync(local, { recursive: true });
const root = mkdtempSync(join(local, "approval-context-"));
const workspace = join(root, "workspace"), profile = join(root, "profile"), effects = join(root, "effects");
const store = join(profile, "daily"), exportPath = join(root, "W-17.md");
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const shots = process.env.DAILY_JOINT_SCREENSHOTS;
const artifacts = process.env.DAILY_JOINT_EVIDENCE;
const sources = {
  "I-01.md": "# I-01 合成访谈\n主管回忆昨天每条工单的首次人工响应都超过 30 分钟。",
  "W-17.csv": "工单,提交,首次人工响应,时限（分钟）\nW-17,09:00,09:12,30",
};
for (const dir of [workspace, effects, shots, artifacts].filter(Boolean)) mkdirSync(dir, { recursive: true });
for (const [name, text] of Object.entries(sources)) {
  const input = process.env.DAILY_JOINT_SOURCE ? readFileSync(join(process.env.DAILY_JOINT_SOURCE, name)) : Buffer.from(text);
  assert.equal(sha256(input), sha256(text), name);
  writeFileSync(join(workspace, name), input);
}
const materials = Object.keys(sources).map(name => ({ name, sha256: sha256(readFileSync(join(workspace, name))) }));
const title = "I-01 / W-17 · 审批恢复与方案交接";
const fixture = fileURLToPath(new URL("./approval-fixture.mjs", import.meta.url));
const secret = "synthetic-credential-approval-joint";
const idOf = row => row.id;
let app, child, page, stage = "启动 Windows Electron";
const pageErrors = [];
const file = name => join(store, name);
const db = name => JSON.parse(readFileSync(file(name), "utf8"));
const attempts = () => existsSync(join(root, "attempts.jsonl"))
  ? readFileSync(join(root, "attempts.jsonl"), "utf8").trim().split("\n").map(JSON.parse) : [];
const savedEffects = () => readdirSync(effects).map(name => JSON.parse(readFileSync(join(effects, name), "utf8")));
const call = (method, input) => page.evaluate(({ method, input }) => window.dailyDesktop[method](input), { method, input });
const button = name => page.getByRole("button", { name, exact: true });
const heading = name => page.getByRole("heading", { name, exact: true });
const control = name => page.locator(".run-target").getByRole("button", { name, exact: true });
const contextPanel = () => page.locator(".context-package");
const view = name => page.getByRole("navigation", { name: "工作台视图" }).getByRole("button", { name: new RegExp(name + "$") });
const shot = (name, locator) => shots && locator.screenshot({ path: join(shots, name + ".png"),
  style: ".notifications { visibility: hidden; }", animations: "disabled" });
async function launch(crash = "") {
  if (child && child.exitCode === null && child.signalCode === null) await app.close();
  const env = { ...process.env, DAILY_APPROVAL_FIXTURE: root, DAILY_APPROVAL_CRASH: crash, DAILY_APPROVAL_JOINT: "1" };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  app = await _electron.launch({ cwd: desktop, executablePath: process.env.DAILY_TEST_ELECTRON || workbench("electron"),
    args: [fixture, "--disable-gpu", "--user-data-dir=" + profile], env });
  child = app.process();
  await app.evaluate(({ dialog }, paths) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.workspace] });
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: paths.exportPath });
  }, { workspace, exportPath });
  page = await app.firstWindow();
  page.setDefaultTimeout(20000);
  page.on("pageerror", error => pageErrors.push(error.message));
}
async function openIssue(name) {
  await page.getByRole("button", { name: /命令与检索/ }).click();
  const search = page.getByRole("combobox", { name: "搜索命令或本地任务" });
  await search.fill(name);
  await search.press("Enter");
  await heading(name).waitFor();
}
const findIssue = async id => (await call("listLocalIssues")).find(issue => issue.id === id);
const runStatus = (id, status) => page.waitForFunction(async ([id, status]) =>
  (await window.dailyDesktop.getRun(id)).status === status, [id, status]);
async function exitAt(code, action) {
  const exited = once(child, "exit");
  await action.click().catch(error => { if (child.exitCode === null) throw error; });
  assert.equal((await exited)[0], code);
}
function assertDurablyRedacted() {
  for (const name of ["runs.json", "pending-runs.json", "audit.json"]) {
    if (existsSync(file(name))) assert.equal(readFileSync(file(name), "utf8").includes(secret), false, name);
  }
}
try {
  await launch();
  await button("选择工作区").click();
  await page.waitForFunction(async () => Boolean((await window.dailyDesktop.getWorkspace()).workspaceRoot));
  const opened = await call("getWorkspace");
  const workspaceId = opened.workspace.id;
  assert.equal(resolve(opened.workspaceRoot), resolve(workspace));
  await button("＋ 新建 Issue").click();
  const form = page.getByRole("dialog");
  await form.getByLabel("标题", { exact: true }).fill(title);
  await form.getByLabel("说明", { exact: true }).fill("对照 I-01 与 W-17 首次人工响应，审批后核算并交付。");
  await form.getByRole("combobox", { name: "任务类型", exact: true }).selectOption("research");
  await form.getByRole("combobox", { name: "Agent", exact: true }).selectOption("agent-investigator");
  await form.getByRole("button", { name: "创建任务" }).click();
  await heading(title).waitFor();
  const issue = (await call("listLocalIssues")).find(row => row.title === title);
  assert.equal(issue.typeId, "research");
  const issueId = issue.id;
  await button("运行分析").click();
  await control("批准并继续").waitFor();
  const [initial] = await call("listIssueRuns", issueId);
  const runId = initial.id;
  assert.equal(initial.status, "awaiting_approval");
  const pending = db("pending-runs.json").executions.find(row => row.runId === runId);
  assert.equal(pending.context.workspaceId, workspaceId);
  assert.equal(pending.context.issueId, issueId);
  assert.deepEqual(attempts(), []);
  assert.deepEqual(savedEffects(), []);
  await shot("issue05-06-approval", page.locator(".run-target"));

  stage = "待审批重启与失败脱敏";
  writeFileSync(join(root, "fail-before-write"), secret);
  await launch();
  await openIssue(title);
  assert.equal((await call("getWorkspace")).workspace.id, workspaceId);
  await runStatus(runId, "awaiting_approval");
  assert.deepEqual(attempts(), []);
  await control("批准并继续").click();
  await runStatus(runId, "failed");
  const failure = page.locator(".run-target .inline-error");
  await failure.getByText("fixture_write_unavailable").waitFor();
  assert.match(await failure.innerText(), /token=\[REDACTED\]/);
  assertDurablyRedacted();
  const failureReceipt = (await call("getRunAudit", runId)).calls[0];
  assert.equal(failureReceipt.status, "failed");
  assert.equal(failureReceipt.error.retryable, true);
  assert.equal(failureReceipt.error.message.includes(secret), false);
  assert.deepEqual(savedEffects(), []);
  rmSync(join(root, "fail-before-write"));

  stage = "恢复同一 Run，落盘后退出";
  await launch("1");
  await openIssue(title);
  await control("重试 Run").click();
  await runStatus(runId, "awaiting_approval");
  assert.deepEqual((await call("listIssueRuns", issueId)).map(idOf), [runId]);
  assert.deepEqual(attempts(), [runId]);
  assert.deepEqual(savedEffects(), []);
  await exitAt(86, control("批准并继续"));
  const [effect] = savedEffects();
  assert.equal(savedEffects().length, 1);
  assert.deepEqual(effect.output, { runId, ticket: "W-17", submittedAt: "09:00",
    respondedAt: "09:12", minutes: 12, limit: 30, interview: "I-01" });
  assert.equal(effect.workspaceId, workspaceId);
  assert.equal(effect.issueId, issueId);
  assert.equal(effect.idempotencyKey, pending.context.idempotencyKey);
  assert.equal(db("runs.json").runs.find(row => row.id === runId).status, "running");

  stage = "Run 和 Evidence 落库后、Renderer 收到结果前退出";
  await launch("after-run");
  await openIssue(title);
  await exitAt(87, control("核对写入回执"));
  const persisted = db("runs.json");
  const finished = persisted.runs.find(row => row.id === runId);
  assert.equal(finished.status, "completed");
  assert.equal(finished.outputEvidenceIds.length, 1);
  const [evidenceId] = finished.outputEvidenceIds;
  const contextId = "context-" + runId;
  assert.equal(existsSync(file("context-packages.json")), false);
  const completedCalls = persisted.connectorCalls.filter(row => row.runId === runId && row.status === "completed");
  assert.equal(completedCalls.length, 1);
  assert.deepEqual(completedCalls[0].evidenceIds, [evidenceId]);

  stage = "恢复可见结果、同一 Evidence 入 Context";
  await launch();
  await openIssue(title);
  await contextPanel().getByText("查看证据发现", { exact: true }).click();
  await contextPanel().locator("p").filter({ hasText: "W-17.csv" }).waitFor();
  const context = await call("getContextPackage", contextId);
  assert.deepEqual(context.sourceIssueIds, [issueId]);
  assert.deepEqual(context.evidenceRefs, [evidenceId]);
  assert.deepEqual(context.conclusionSources.map(source => [source.evidenceIds, source.runId]), [[[evidenceId], runId], [[evidenceId], runId]]);
  assert.deepEqual((await findIssue(issueId)).outputContextPackageIds, [contextId]);
  const [evidence] = await call("listIssueEvidence", issueId);
  assert.equal(evidence.id, evidenceId);
  assert.equal(evidence.sourceRef.id, "fixture://W-17/" + runId);
  assert.deepEqual(evidence.normalizedResult.files.map(row => row.path), ["I-01.md", "W-17.csv"]);
  const replay = await call("approveRun", { runId });
  assert.deepEqual(replay.run.outputEvidenceIds, [evidenceId]);
  assert.equal(replay.connectorCall.id, completedCalls[0].id);
  assert.deepEqual(attempts(), [runId, runId]);
  assert.equal(savedEffects().length, 1);
  assert.equal(await page.locator(".run-target [data-status=completed]").count(), 1);
  assert.equal(await control("批准并继续").count(), 0);
  const completionToasts = () => page.locator(".notifications .toast").filter({ hasText: runId + " · 已完成" }).count();
  assert.equal(await completionToasts(), 0);
  await page.locator(".run-target").getByText("审批与执行审计", { exact: true }).click();
  await page.locator(".run-target").getByText("run.recovery_checked", { exact: true }).waitFor();
  const endToEndAudit = await call("getRunAudit", runId);
  const completionEvents = endToEndAudit.events.filter(event => event.type === "run.completed");
  assert.equal(completionEvents.length, 1);
  assert.equal(endToEndAudit.calls.filter(row => row.status === "completed").length, 1);
  await shot("issue05-06-recovery", page.locator(".run-target"));

  stage = "审核 Evidence 和 Context 并交接";
  assert.equal(context.status, "draft");
  await assert.rejects(call("createSolutionIssue", { sourceIssueId: issueId, contextPackageId: contextId, title: "门禁测试" }), /Approve the Context Package/);
  await view("证据").click();
  await button("批准").click();
  await page.waitForFunction(async ({ issueId, evidenceId }) =>
    (await window.dailyDesktop.listIssueEvidence(issueId)).find(row => row.id === evidenceId)?.status === "approved", { issueId, evidenceId });
  await openIssue(title);
  const [interview, workbook] = context.findings;
  assert.match(interview.statement, /I-01\.md/);
  assert.match(workbook.statement, /W-17\.csv.*[\s\S]*12 分钟/);
  assert.deepEqual(context.findings.map(row => row.evidenceIds), [[evidenceId], [evidenceId]]);
  await page.getByText("记录证据冲突", { exact: true }).click();
  await page.getByLabel("第一条发现").selectOption(interview.id);
  await page.getByLabel("第二条发现").selectOption(workbook.id);
  await page.getByLabel("冲突说明").fill("I-01 的全部超时回忆与 W-17 日志冲突");
  await button("保存冲突").click();
  await page.getByText("请先处理全部上下文冲突。", { exact: true }).waitFor();
  assert.equal(await button("批准上下文").isDisabled(), true);
  await page.getByRole("radio", { name: /W-17.csv/ }).check();
  await page.getByLabel("审核说明").fill("W-17 用时 12 分钟，在 30 分钟时限内。整体超时率待全量核算。");
  await button("解决冲突").click();
  await button("批准上下文").click();
  await button("创建交接任务").click();
  const solutionTitle = "方案交接：" + title;
  await heading(solutionTitle).waitFor();
  const solution = (await call("listLocalIssues")).find(row => row.title === solutionTitle);
  assert.equal(solution.parentIssueId, issueId);
  assert.equal(solution.projectId, issue.projectId);
  assert.deepEqual(solution.inputContextPackageIds, [contextId]);
  assert.deepEqual((await call("listIssueEvidence", solution.id)).map(idOf), [evidenceId]);
  const approved = await call("getContextPackage", contextId);
  assert.equal(approved.status, "approved");
  assert.deepEqual(approved.evidenceRefs, [evidenceId]);
  assert.equal(approved.blockingConflictIds.length, 0);

  stage = "导出并重启核验全部血缘和审计";
  await button("生成 Markdown").click();
  await heading("Markdown 交付物").waitFor();
  const [deliverable] = await call("listDeliverables", solution.id);
  assert.deepEqual(deliverable.sourceContextPackageIds, [contextId]);
  await button("导出 .md").click();
  await page.getByText("Markdown 已导出。", { exact: true }).waitFor();
  const exported = readFileSync(exportPath, "utf8");
  assert.equal(exported, deliverable.content);
  for (const value of [issueId, solution.id, contextId, evidenceId, runId, approved.digest, "09:00", "09:12", "用时 12 分钟"]) {
    assert.ok(exported.includes(value), value);
  }
  await launch();
  await openIssue(solutionTitle);
  assert.deepEqual((await call("listIssueEvidence", solution.id)).map(idOf), [evidenceId]);
  assert.equal((await call("getWorkspace")).workspace.id, workspaceId);
  assert.equal((await call("getContextPackage", contextId)).digest, approved.digest);
  const approvedReplay = await call("approveRun", { runId });
  assert.equal(approvedReplay.contextPackage.status, "approved");
  assert.equal(approvedReplay.contextPackage.digest, approved.digest);
  assert.equal(approvedReplay.contextPackage.version, approved.version);
  assert.equal(savedEffects().length, 1);
  await view("交付物").click();
  await page.locator(".document-markdown").waitFor();
  assert.equal(await page.locator(".document-markdown").textContent(), exported);
  const evidenceAudit = await call("listAuditRecords", evidenceId);
  assert.equal(evidenceAudit.filter(row => row.action === "evidence.reviewed").length, 1);
  const contextAudit = await call("listAuditRecords", contextId);
  assert.deepEqual(contextAudit.map(row => row.action), ["context.created", "context.conflict.recorded", "context.conflict.reviewed", "context.reviewed"]);
  assert.equal(contextAudit[0].issueId, issueId);
  assert.equal(contextAudit[0].details.workspaceId, workspaceId);
  assert.deepEqual(contextAudit[0].details.runIds, [runId]);
  assert.deepEqual(contextAudit[0].details.evidenceIds, [evidenceId]);
  const [solutionAudit] = await call("listAuditRecords", solution.id);
  assert.equal(solutionAudit.details.sourceIssueId, issueId);
  assert.equal(solutionAudit.details.contextDigest, approved.digest);
  assert.deepEqual(solutionAudit.details.evidenceIds, [evidenceId]);
  const deliveryAudit = await call("listAuditRecords", deliverable.id);
  assert.deepEqual(deliveryAudit.map(row => row.action), ["deliverable.created", "deliverable.exported"]);
  assert.deepEqual(deliveryAudit[0].details.evidenceIds, [evidenceId]);
  assert.equal(deliveryAudit[0].details.contextDigest, approved.digest);
  assert.equal(await completionToasts(), 0);
  assertDurablyRedacted();
  assert.deepEqual(pageErrors, []);
  await shot("issue05-06-export", page.locator(".document-card"));
  const record = {
    sourceCaseReferences: { fieldIssue: "13202c92-6c49-4001-afd0-ed4d6781acad", priorIssue05: "AI-7E42D4DD" },
    workspaceId, projectId: issue.projectId, researchIssueId: issueId, runId,
    approvedConnectorCallId: completedCalls[0].id, evidenceId, contextId, contextVersion: approved.version,
    contextDigest: approved.digest, solutionIssueId: solution.id, deliverableId: deliverable.id,
    materials, exportedSha256: sha256(exported),
    counts: { connectorAttempts: 2, physicalWrites: savedEffects().length, outputEvidence: finished.outputEvidenceIds.length,
      durableCompletionEvents: completionEvents.length, completedConnectorCalls: completedCalls.length,
      visibleCompletionResults: 1, repeatedCompletionToasts: 0 },
    restartEdges: ["awaiting_approval", "failed_before_write", "write_committed_before_run_completion", "run_committed_before_renderer_reply"],
    audit: { runCompletion: completionEvents[0].eventId, evidence: evidenceAudit.map(idOf), context: contextAudit.map(idOf),
      solution: solutionAudit.id, deliverable: deliveryAudit.map(idOf) },
  };
  if (artifacts) {
    writeFileSync(join(artifacts, "issue05-06-joint.json"), JSON.stringify(record, null, 2) + "\n");
    writeFileSync(join(artifacts, "issue05-06-exported.md"), exported);
  }
  console.log(JSON.stringify(record));
} catch (error) {
  console.error(stage);
  throw error;
} finally {
  try { if (child && child.exitCode === null && child.signalCode === null) await app.close(); }
  finally { rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 }); }
}
