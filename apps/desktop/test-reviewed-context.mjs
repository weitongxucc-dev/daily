import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "../workbench/node_modules/playwright-core/index.mjs";

const cwd = fileURLToPath(new URL(".", import.meta.url));
const handoffRoot = process.env.DAILY_CONTEXT_HANDOFF_DIR;
const base = handoffRoot ? resolve(handoffRoot) : tmpdir();
if (handoffRoot) mkdirSync(base, { recursive: true });
const directory = mkdtempSync(join(base, "daily-context-ui-"));
const workspace = join(directory, "workspace");
const profile = join(directory, "profile");
const exportPath = join(directory, "first-response.md");
const shots = process.env.DAILY_CONTEXT_SHOTS;
mkdirSync(workspace);
writeFileSync(join(workspace, "I-01.md"), "# I-01 合成访谈\n主管回忆昨天每条工单的首次人工响应都超过 30 分钟。", "utf8");
writeFileSync(join(workspace, "W-17.csv"), "工单,提交,首次人工响应,时限（分钟）\nW-17,09:00,09:12,30", "utf8");
let app, page;
async function launch() {
  const env = { ...process.env };
  delete env.VITE_DEV_SERVER_URL;
  delete env.ELECTRON_RUN_AS_NODE;
  app = await _electron.launch({ cwd, env, executablePath: process.env.DAILY_TEST_ELECTRON,
    args: [".", "--disable-gpu", "--user-data-dir=" + profile] });
  // Fix the OS chooser destinations. The shipped renderer, IPC and stores run as usual.
  await app.evaluate(({ dialog }, paths) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.workspace] });
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: paths.exportPath });
  }, { workspace, exportPath });
  page = await app.firstWindow();
  page.setDefaultTimeout(20000);
}
const call = (method, input) => page.evaluate(({ method, input }) => window.dailyDesktop[method](input), { method, input });
const btn = (name) => page.getByRole("button", { name, exact: true });
const view = (name) => page.getByRole("button", { name: new RegExp(name + "$") }).first();
const panel = () => page.locator(".context-package");
const heading = (name) => page.getByRole("heading", { name, exact: true });
const issues = () => call("listLocalIssues");
const readContext = (id) => call("getContextPackage", id);
const objective = "核对 I-01 访谈与 W-17 首次人工响应记录";
const squadName = "I-01／W-17 小组研究";
async function screenshot(name, locator) {
  if (shots) await locator.screenshot({ path: join(shots, name), animations: "disabled" });
}
async function openIssue(title) {
  await page.getByRole("button", { name: /命令与检索/ }).click();
  const search = page.getByRole("combobox", { name: "搜索命令或本地任务" });
  await search.fill(title);
  await search.press("Enter");
  await heading(title).waitFor();
}
async function startIssue(title, agent) {
  await btn("＋ 新建 Issue").click();
  const form = page.getByRole("dialog");
  await form.getByLabel("标题", { exact: true }).fill(title);
  await form.getByLabel("说明", { exact: true }).fill(objective);
  await form.getByRole("combobox", { name: "任务类型", exact: true }).selectOption("research");
  await form.getByRole("combobox", { name: "Agent", exact: true }).selectOption(agent);
  await form.getByRole("button", { name: "创建任务" }).click();
  await heading(title).waitFor();
  return (await issues()).find((item) => item.title === title);
}
async function assertBlocked(issue, context) {
  const before = (await issues()).length;
  await assert.rejects(() => call("createSolutionIssue", { sourceIssueId: issue.id, contextPackageId: context.id, title: "门禁测试" }),
    /Approve the Context Package|全部上下文冲突/);
  await assert.rejects(() => call("createMarkdownDeliverable", { issueId: issue.id, contextPackageId: context.id, title: "门禁测试" }),
    /Approve the Context Package|全部上下文冲突/);
  assert.equal((await issues()).length, before);
  assert.deepEqual(await call("listDeliverables", issue.id), []);
}
try {
  await launch();
  await btn("选择工作区").click();
  await page.waitForFunction(async () => Boolean((await window.dailyDesktop.getWorkspace()).workspaceRoot));
  const makeAgent = (name) => call("createAgent", { name, instructions: "读取工作区中已授权的合成材料。",
    connectorIds: ["local-files"], access: "workspace",
    approvalPolicy: { default: "none", highRiskActions: [], allowAgentToCreateIssues: false } });
  const a = await makeAgent("访谈核对员"), b = await makeAgent("工单核对员");
  await page.reload();
  const single = await startIssue("I-01／W-17 单 Agent 研究", a.id);
  await btn("运行分析").click();
  await panel().waitFor();
  const singleContext = await readContext((await issues()).find((item) => item.id === single.id).outputContextPackageIds[0]);
  assert.deepEqual(singleContext.sourceIssueIds, [single.id]);
  assert.deepEqual(singleContext.findings.map((f) => f.statement.split("\n")[0]), ["I-01.md", "W-17.csv"]);
  assert.deepEqual(new Set(singleContext.conclusionSources.map((row) => row.agentId)), new Set([a.id]));
  assert.ok(singleContext.conclusionSources.every((row) => row.runId));
  await assertBlocked(single, singleContext);
  for (const evidenceId of singleContext.evidenceRefs) await call("reviewEvidence", { evidenceId, status: "approved" });
  await btn("批准上下文").click();
  await btn("创建交接任务").click();
  const singleTitle = "方案交接：" + single.title;
  await heading(singleTitle).waitFor();
  await btn("生成 Markdown").click();
  await heading("Markdown 交付物").waitFor();
  await page.locator(".document-markdown").filter({ hasText: "09:12" }).waitFor();

  const source = await startIssue(squadName, a.id);
  await btn("配置小组").click();
  await page.getByRole("checkbox", { name: b.name }).check();
  await btn("启动小组执行").click();
  await panel().waitFor();
  const contextId = (await issues()).find((item) => item.id === source.id).outputContextPackageIds[0];
  const draft = await readContext(contextId);
  assert.equal(draft.status, "draft");
  assert.deepEqual(draft.findings.map((f) => f.statement), singleContext.findings.map((f) => f.statement));
  assert.deepEqual(new Set(draft.conclusionSources.map((row) => row.agentId)), new Set([a.id, b.id]));
  assert.equal(new Set(draft.conclusionSources.map((row) => row.runId)).size, 2);
  await assertBlocked(source, draft);

  await page.getByText("记录证据冲突", { exact: true }).click();
  await page.getByLabel("第一条发现").selectOption(draft.findings[0].id);
  await page.getByLabel("第二条发现").selectOption(draft.findings[1].id);
  await page.getByLabel("冲突说明").fill("I-01 的全部超时回忆与 W-17 日志冲突");
  await btn("保存冲突").click();
  await page.getByText("请先处理全部上下文冲突。", { exact: true }).waitFor();
  assert.equal(await btn("批准上下文").isDisabled(), true);
  await assert.rejects(() => call("reviewContextPackage", { contextPackageId: draft.id, status: "approved" }), /全部上下文冲突/);
  await assertBlocked(source, draft);
  await page.locator(".notifications").waitFor({ state: "hidden" });
  await screenshot("issue05-context-conflict.png", panel());

  await page.getByRole("radio", { name: /W-17.csv/ }).check();
  await page.getByLabel("审核说明").fill("W-17 用时 12 分钟，在 30 分钟时限内。整体超时率待全量核算。");
  await btn("解决冲突").click();
  await btn("批准上下文").click();
  await btn("创建交接任务").click();
  const solutionTitle = "方案交接：" + squadName;
  await heading(solutionTitle).waitFor();
  const solution = (await issues()).find((item) => item.title === solutionTitle);
  assert.equal(solution.parentIssueId, source.id);
  assert.deepEqual(solution.inputContextPackageIds, [contextId]);
  const approved = await readContext(contextId);
  assert.equal(approved.status, "approved");
  assert.equal(approved.blockingConflictIds.length, 0);
  assert.deepEqual((await call("listIssueEvidence", solution.id)).map((item) => item.id), approved.evidenceRefs);
  await btn("生成 Markdown").click();
  await heading("Markdown 交付物").waitFor();
  const markdownView = () => page.locator(".document-markdown");
  await markdownView().waitFor();
  const [deliverable] = await call("listDeliverables", solution.id);
  assert.deepEqual(deliverable.sourceContextPackageIds, [contextId]);
  for (const expected of [source.id, solution.id, contextId, approved.digest, "09:00", "09:12", "用时 12 分钟"]) {
    assert.ok(deliverable.content.includes(expected), expected);
  }
  await btn("导出 .md").click();
  await page.getByText("Markdown 已导出。", { exact: true }).waitFor();
  assert.equal(readFileSync(exportPath, "utf8"), deliverable.content);
  await app.close();

  await launch();
  await openIssue(solutionTitle);
  await btn("打开上游任务 " + source.id).click();
  await heading(squadName).waitFor();
  await openIssue(solutionTitle);
  assert.equal((await readContext(contextId)).digest, approved.digest);
  await panel().getByText(/输入 · v3/).waitFor();
  await view("交付物").click();
  await markdownView().waitFor();
  assert.equal(await markdownView().textContent(), deliverable.content);
  assert.ok((await call("listAuditRecords", singleContext.evidenceRefs[0])).some((row) => row.action === "evidence.reviewed"));
  assert.deepEqual((await call("listAuditRecords", contextId)).map((row) => row.action),
    ["context.created", "context.conflict.recorded", "context.conflict.reviewed", "context.reviewed"]);
  assert.deepEqual((await call("listAuditRecords", deliverable.id)).map((row) => row.action),
    ["deliverable.created", "deliverable.exported"]);
  assert.equal((await call("listAuditRecords", solution.id))[0].details.contextDigest, approved.digest);
  await screenshot("issue05-solution-deliverable.png", page.locator(".document-card"));
  console.log(JSON.stringify({ sourceIssueId: source.id, solutionIssueId: solution.id, contextId,
    version: approved.version, contextDigest: approved.digest, evidenceIds: approved.evidenceRefs, deliverableId: deliverable.id,
    ...(handoffRoot ? { profile, workspace, exportPath } : {}) }));
} finally {
  await app?.close().catch(() => {});
  if (!handoffRoot) rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
