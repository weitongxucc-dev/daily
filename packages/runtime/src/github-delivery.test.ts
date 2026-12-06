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
} finally {
  rmSync(directory, { recursive: true, force: true });
  rmSync(electronDirectory, { recursive: true, force: true });
  if (!electronParentExisted) rmSync(electronParent, { recursive: true, force: true });
}
