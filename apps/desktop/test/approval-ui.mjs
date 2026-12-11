import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const workbench = createRequire(new URL("../../workbench/package.json", import.meta.url));
const { _electron } = workbench("playwright-core");
const local = fileURLToPath(new URL("../.local", import.meta.url));
mkdirSync(local, { recursive: true });
const root = mkdtempSync(join(local, "approval-ui-"));
const workspace = join(root, "workspace"), profile = join(root, "profile"), effects = join(root, "effects");
for (const directory of [workspace, join(profile, "daily"), effects]) mkdirSync(directory, { recursive: true });
writeFileSync(join(workspace, "I-01.txt"), "I-01 00:03 主管称首次响应普遍超时。\n");
writeFileSync(join(workspace, "W-17.csv"), "工单,提交,首次人工响应,时限（分钟）\nW-17,09:00,09:12,30\n");
writeFileSync(join(profile, "daily", "workspace-config.json"), JSON.stringify({ version: 1, workspaceRoot: workspace }));
const fixture = fileURLToPath(new URL("./approval-fixture.mjs", import.meta.url));
const shots = process.env.DAILY_APPROVAL_SCREENSHOTS;
if (shots) mkdirSync(shots, { recursive: true });
let app, child, page, stage;
const errors = [];
const attemptsPath = join(root, "attempts.jsonl");
const attempts = () => existsSync(attemptsPath) ? readFileSync(attemptsPath, "utf8").trim().split("\n").map(JSON.parse) : [];
const writes = id => readdirSync(effects).map(file => JSON.parse(readFileSync(join(effects, file), "utf8"))).filter(row => row.runId === id);
async function launch(crash = false) {
  if (child && child.exitCode === null && child.signalCode === null) await app.close();
  const env = { ...process.env, DAILY_APPROVAL_FIXTURE: root, DAILY_APPROVAL_CRASH: crash ? "1" : "0" };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.VITE_DEV_SERVER_URL;
  app = await _electron.launch({ cwd: resolve(local, ".."), executablePath: workbench("electron"),
    args: [fixture, "--user-data-dir=" + profile, "--disable-gpu"], env });
  child = app.process();
  page = await app.firstWindow();
  page.on("pageerror", error => errors.push(error.message));
}
const api = (method, data) => page.evaluate(([method, arg]) => window.dailyDesktop[method](arg), [method, data]);
async function open(title) {
  await page.locator(".issue-row").filter({ hasText: title }).click();
  await page.getByRole("heading", { name: title, exact: true }).waitFor();
}
async function issue(suffix) {
  const title = "I-01 / W-17 · " + suffix;
  const created = await api("createLocalIssue", { title, description: "对照 I-01 与 W-17 复核首次响应", typeId: "diagnosis" });
  return { id: created.id, title };
}
async function queue(target) {
  return (await api("startRun", { issueId: target.id, question: "W-17", targetPath: "workspace://current-project" })).run;
}
const status = (id, expected) => page.waitForFunction(async ([id, expected]) =>
  (await window.dailyDesktop.getRun(id))?.status === expected, [id, expected]);
const pane = () => page.locator(".run-target");
const action = name => pane().getByRole("button", { name, exact: true });
const snapshot = name => shots && pane().screenshot({
  path: join(shots, name + ".png"), style: ".notifications { visibility: hidden; }",
});
async function verify(target, id, expectedAttempts = 1) {
  const result = await api("getRun", id);
  assert.equal(result.status, "completed");
  assert.equal((await api("listIssueRuns", target.id)).filter(r => r.id === id).length, 1);
  assert.equal((await api("listIssueEvidence", target.id)).filter(e => e.sourceRef.id === "fixture://W-17/" + id).length, 1);
  assert.equal(attempts().filter(r => r === id).length, expectedAttempts);
  assert.deepEqual(writes(id), [{ runId: id, ticket: "W-17", submittedAt: "09:00", respondedAt: "09:12",
    minutes: 12, limit: 30, interview: "I-01" }]);
  return result;
}
try {
  stage = "单 Agent 跨进程批准";
  await launch();
  const single = await issue("单 Agent 审批");
  const pending = await queue(single);
  assert.equal(pending.status, "awaiting_approval");
  assert.deepEqual(attempts(), []);
  await launch();
  await open(single.title);
  await action("批准并继续").waitFor();
  await snapshot("desktop-approval-pending");
  await action("批准并继续").click();
  await status(pending.id, "completed");
  const repeat = await api("approveRun", { runId: pending.id });
  assert.equal(repeat.run.id, pending.id);
  await verify(single, pending.id);
  console.log("单 Agent", pending.id, "跨进程批准并重送，1 次写入、1 份证据");

  stage = "已知失败、重启、重新批准";
  const failedIssue = await issue("写入失败恢复");
  const failed = await queue(failedIssue);
  writeFileSync(join(root, "fail-before-write"), "");
  await launch();
  await open(failedIssue.title);
  await action("批准并继续").click();
  await status(failed.id, "failed");
  await pane().locator(".inline-error").getByText("fixture_write_unavailable").waitFor();
  await snapshot("desktop-approval-failed");
  assert.equal(writes(failed.id).length, 0);
  rmSync(join(root, "fail-before-write"));
  await launch();
  await open(failedIssue.title);
  await action("重试 Run").click();
  await status(failed.id, "awaiting_approval");
  assert.equal(writes(failed.id).length, 0);
  await action("批准并继续").click();
  await status(failed.id, "completed");
  await verify(failedIssue, failed.id, 2);
  console.log("已知失败", failed.id, "2 次调用尝试、1 次真实落盘、1 份证据");

  stage = "单 Agent 取消后重启";
  const cancelledIssue = await issue("取消审批");
  const cancelled = await queue(cancelledIssue);
  await launch();
  await open(cancelledIssue.title);
  await action("取消 Run").click();
  await status(cancelled.id, "cancelled");
  await launch();
  await open(cancelledIssue.title);
  assert.equal((await api("getRunAudit", cancelled.id)).calls[0].approval.status, "rejected");
  await assert.rejects(api("approveRun", { runId: cancelled.id }), /not awaiting approval/);
  assert.equal(attempts().filter(id => id === cancelled.id).length, 0);
  assert.equal(writes(cancelled.id).length, 0);
  console.log("单 Agent", cancelled.id, "取消后重启，0 次写入");

  stage = "顺序 Squad 写入后中断并恢复";
  const group = await issue("顺序 Squad 崩溃恢复");
  const squad = await page.evaluate(async id => {
    const desktop = window.dailyDesktop;
    const policy = { default: "none", highRiskActions: [], allowAgentToCreateIssues: false };
    const agentIds = [];
    for (const name of ["复核员 I-01", "复核员 W-17"]) {
      const agent = await desktop.createAgent({ name, instructions: "复核首次响应", connectorIds: ["local-files"],
        access: "workspace", approvalPolicy: policy });
      agentIds.push(agent.id);
    }
    await desktop.assignIssueAgents({ issueId: id, agentIds, strategy: "sequential" });
    const created = await desktop.createSquadRun({ issueId: id, strategy: "sequential" });
    return desktop.resumeSquadRun({ squadRunId: created.id, question: "W-17", targetPath: "workspace://current-project" });
  }, group.id);
  const [first, second] = squad.childRuns;
  assert.equal(first.status, "awaiting_approval");
  assert.equal(second.status, "queued");
  assert.deepEqual(attempts().filter(id => [first.id, second.id].includes(id)), []);
  writeFileSync(join(root, "fail-before-write"), "");
  await launch();
  await open(group.title);
  await action("批准并继续").click();
  await status(first.id, "failed");
  assert.equal((await api("getRunAudit", first.id)).calls[0].error.code, "fixture_write_unavailable");
  assert.equal(writes(first.id).length, 0);
  await page.waitForFunction(async id =>
    (await window.dailyDesktop.getSquadStatus(id)).squadRun.status === "failed", squad.squadRun.id);
  rmSync(join(root, "fail-before-write"));
  await launch(true);
  await open(group.title);
  await page.getByRole("button", { name: "重试小组执行", exact: true }).click();
  await status(first.id, "awaiting_approval");
  assert.deepEqual((await api("getSquadStatus", squad.squadRun.id)).childRuns.map(r => r.id), [first.id, second.id]);
  assert.deepEqual(attempts().filter(id => [first.id, second.id].includes(id)), [first.id]);
  await action("批准并继续").waitFor();
  const exited = once(child, "exit");
  await action("批准并继续").click().catch(error => {
    if (child.exitCode === null && child.signalCode === null) throw error;
  });
  assert.equal((await exited)[0], 86);
  const durable = JSON.parse(readFileSync(join(profile, "daily", "runs.json"), "utf8")).runs;
  assert.equal(durable.find(r => r.id === first.id).status, "running");
  assert.equal(writes(first.id).length, 1);

  stage = "核对缺失回执并恢复原有回执";
  const file = readdirSync(effects).find(name => JSON.parse(readFileSync(join(effects, name), "utf8")).runId === first.id);
  const savedReceipt = join(root, file);
  renameSync(join(effects, file), savedReceipt);
  await launch();
  await open(group.title);
  await action("核对写入回执").click();
  await status(first.id, "failed");
  await pane().locator(".inline-error").getByText("connector_outcome_unknown").waitFor();
  assert.equal(await action("重试 Run").count(), 0);
  assert.deepEqual(attempts().filter(id => id === first.id), [first.id, first.id]);
  renameSync(savedReceipt, join(effects, file));
  await action("核对写入回执").click();
  await status(first.id, "completed");
  await verify(group, first.id, 2);
  await pane().getByText("审批与执行审计").click();
  await pane().getByText("run.recovery_checked").waitFor();
  await snapshot("desktop-approval-recovered");
  await page.getByRole("button", { name: "继续小组执行", exact: true }).click();
  await status(second.id, "awaiting_approval");
  await page.getByRole("button", { name: "取消小组执行", exact: true }).click();
  await status(second.id, "cancelled");
  await launch();
  await open(group.title);
  const after = await api("getSquadStatus", squad.squadRun.id);
  assert.equal(after.squadRun.status, "cancelled");
  assert.deepEqual(after.childRuns.map(r => r.id), [first.id, second.id]);
  assert.deepEqual(after.childRuns.map(r => r.status), ["completed", "cancelled"]);
  await assert.rejects(api("approveRun", { runId: second.id }), /not awaiting approval/);
  assert.deepEqual(attempts().filter(id => [first.id, second.id].includes(id)), [first.id, first.id]);
  assert.equal(writes(second.id).length, 0);
  assert.deepEqual(errors, []);
  console.log("Squad", squad.squadRun.id, first.id, second.id, "失败重启后重试，再于落盘后崩溃恢复，共 1 次写入；取消子 Run 重启后 0 次写入");
} catch (error) {
  console.error(stage);
  throw error;
} finally {
  try { if (child && child.exitCode === null && child.signalCode === null) await app.close(); }
  finally { rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 }); }
}
