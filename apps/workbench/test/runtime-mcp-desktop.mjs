// Build apps/desktop before running this production-renderer / IPC regression.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { _electron } from "playwright-core";
import { startResponseTimeTool } from "./response-time-mcp.mjs";

const profile = mkdtempSync(join(tmpdir(), "daily-runtime-mcp-"));
const workspace = join(profile, "workspace");
mkdirSync(workspace);
mkdirSync(join(profile, "daily"));
writeFileSync(join(profile, "daily", "workspace-config.json"), JSON.stringify({ version: 1, workspaceRoot: workspace }));
const folder = fileURLToPath(new URL("../../desktop/", import.meta.url));
const mcp = await startResponseTimeTool();
const args = { ticket: "W-17", start: "09:00", end: "09:12" };
const env = { ...process.env, ELECTRON_NO_ATTACH_CONSOLE: "1", ELECTRON_DISABLE_SECURITY_WARNINGS: "true" };
delete env.ELECTRON_RUN_AS_NODE;
delete env.VITE_DEV_SERVER_URL;
const launch = () => _electron.launch({ cwd: folder, executablePath: createRequire(import.meta.url)("electron"),
  timeout: 25000, args: [".", "--user-data-dir=" + profile, "--disable-gpu"], env });
let app;
try {
  app = await launch();
  const page = await app.firstWindow({ timeout: 18000 });
  page.setDefaultTimeout(12000);
  await page.getByRole("button", { name: /Connector Gateway/ }).click();
  const form = page.getByRole("form", { name: "MCP 审查工具" });
  await form.getByLabel("显示名称").fill("响应时限核算");
  await form.getByLabel("Streamable HTTP 地址").fill(mcp.url);
  await form.getByLabel("工具名").fill("response_time");
  await form.getByLabel("发送给服务的 JSON 参数").fill(JSON.stringify(args));
  await form.getByRole("button", { name: "验证并添加工具" }).click();
  await page.getByText("response_time · 已启用").waitFor();
  const issue = await page.evaluate(async () => {
    const api = window.dailyDesktop;
    const [tool] = await api.listMcpTools();
    const agent = await api.createAgent({ name: "响应时限审查员", instructions: "核对首次响应耗时", connectorIds: [tool.id],
      access: "workspace", approvalPolicy: { default: "none", highRiskActions: [], allowAgentToCreateIssues: false } });
    const issue = await api.createLocalIssue({ title: "核对首次响应 I-01 / W-17", typeId: "diagnosis",
      description: "对照主管访谈与工单记录", agentId: agent.id });
    await api.startRun({ issueId: issue.id, targetPath: "workspace://current-project", question: "核算 W-17" });
    return issue.id;
  });
  assert.deepEqual(mcp.calls, [{ name: "response_time", arguments: args }]);
  const evidence = await page.evaluate((id) => window.dailyDesktop.listIssueEvidence(id), issue);
  assert.ok(JSON.stringify(evidence).includes("W-17 首次响应 12 分钟"));
  await page.getByRole("button", { name: "停用", exact: true }).click();
  await page.getByText("response_time · 已停用").waitFor();
  await app.close();
  app = await launch();
  const reopened = await app.firstWindow();
  await reopened.waitForFunction(() => Boolean(window.dailyDesktop));
  await assert.rejects(reopened.evaluate((id) => window.dailyDesktop.startRun({
    issueId: id, targetPath: "workspace://current-project", question: "复核 W-17" }), issue), /MCP 工具已停用或移除/);
  assert.equal(mcp.calls.length, 1);
  console.log("DailyRuntimeService 桌面实测：已配置工具，写入核算证据，停用重启后仍拒绝执行；累计 tools/call = 1。");
} finally {
  try { await app?.close(); } finally {
    await mcp.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 });
  }
}
