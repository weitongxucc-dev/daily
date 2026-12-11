import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directory = mkdtempSync(join(tmpdir(), "daily-github-delivery-"));
const workspaceDirectory = join(directory, "workspace");
const electronDirectory = join(process.cwd(), "apps/desktop/src/main/services/node_modules/electron");
const electronParent = join(electronDirectory, "..");
const electronParentExisted = existsSync(electronParent);

try {
  mkdirSync(workspaceDirectory, { recursive: true });
  mkdirSync(electronDirectory, { recursive: true });
  writeFileSync(join(electronDirectory, "package.json"), '{"name":"electron","main":"index.cjs"}\n', "utf8");
  writeFileSync(join(electronDirectory, "index.cjs"), "exports.safeStorage = { isEncryptionAvailable: () => false };\n", "utf8");
  const { DailyRuntimeService } = await import("../../../apps/desktop/src/main/services/daily-runtime.ts");
  const service = new DailyRuntimeService(join(directory, "data"), {
    githubHttpClient: async (_url, init) => {
      const method = init?.method ?? "GET";
      if (method === "GET") return new Response(JSON.stringify({ object: { sha: "base-sha" } }), { status: 200 });
      return new Response(JSON.stringify({ ref: "refs/heads/feature", object: { sha: "feature-sha" } }), { status: 201 });
    },
  });
  service.setWorkspaceRoot(workspaceDirectory);
  const agent = service.createAgent({
    id: "agent-github-delivery-test",
    name: "GitHub Delivery Agent",
    instructions: "Create approved GitHub delivery changes.",
    connectorIds: ["github"],
    approvalPolicy: { default: "none", highRiskActions: [], allowAgentToCreateIssues: false },
    access: "workspace",
  });
  const issue = service.createLocalIssue({ title: "Delivery Issue", description: "Create a reviewed branch.", typeId: "research", agentId: agent.id });
  const pending = await service.startGitHubDelivery({ issueId: issue.id, capability: "create_branch", repository: "acme/app", branch: "feature", baseRef: "main" });
  assert.equal(pending.run.status, "awaiting_approval");
  const approved = await service.approveRun({ runId: pending.run.id, approverId: "reviewer-1" });
  assert.equal(approved.run.status, "completed");
  assert.ok("artifact" in approved);
  assert.equal(approved.artifact.kind, "branch");
  assert.equal(service.listArtifacts(issue.id).length, 1);
  assert.equal(service.listAuditRecords(approved.artifact.id).some((record) => record.action === "artifact.created"), true);

  writeFileSync(join(workspaceDirectory, "W-17.csv"), "工单,提交,首次人工响应\nW-17,09:00,09:12", "utf8");
  const research = service.createLocalIssue({ title: "调查首响", description: "核对 W-17", typeId: "research" });
  const analysis = await service.startRun({ issueId: research.id, question: research.title, targetPath: "workspace://current-project" });
  assert.ok(analysis.contextPackage);
  const context = service.reviewContextPackage(analysis.contextPackage.id, "approved");
  const solution = await service.createSolutionIssue({ sourceIssueId: research.id, contextPackageId: context.id, title: "编写核算方案" });
  const write = await service.startGitHubDelivery({ issueId: solution.id, capability: "create_branch",
    repository: "acme/app", branch: "feature", baseRef: "main" });
  assert.equal(write.run.status, "awaiting_approval");
  assert.equal(write.run.inputContextDigest, context.digest);
  const finished = await service.approveRun({ runId: write.run.id, approverId: "reviewer-1" });
  assert.ok("artifact" in finished);
  assert.equal(service.listAuditRecords(finished.artifact.id)[0].details?.contextDigest, context.digest);
} finally {
  rmSync(directory, { recursive: true, force: true });
  rmSync(electronDirectory, { recursive: true, force: true });
  if (!electronParentExisted) rmSync(electronParent, { recursive: true, force: true });
}
