import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MockReaTransport } from "../../connectors/src/index.ts";

const directory = mkdtempSync(join(tmpdir(), "daily-issue-lifecycle-traceability-"));
const workspaceDirectory = join(directory, "workspace");
const electronStubDirectory = join(process.cwd(), "apps/desktop/src/main/services/node_modules/electron");
const electronStubParentDirectory = join(electronStubDirectory, "..");
const electronStubParentExisted = existsSync(electronStubParentDirectory);

try {
  mkdirSync(workspaceDirectory, { recursive: true });
  mkdirSync(electronStubDirectory, { recursive: true });
  writeFileSync(join(electronStubDirectory, "package.json"), '{"name":"electron","main":"index.cjs"}\n', "utf8");
  writeFileSync(join(electronStubDirectory, "index.cjs"), "exports.safeStorage = { isEncryptionAvailable: () => false };\n", "utf8");

  const { DailyRuntimeService } = await import("../../../apps/desktop/src/main/services/daily-runtime.ts");
  const dataDirectory = join(directory, "daily-data");
  const service = new DailyRuntimeService(dataDirectory, { reaTransport: new MockReaTransport() });
  service.setWorkspaceRoot(workspaceDirectory);

  const agent = service.createAgent({
    id: "agent-lifecycle-traceability",
    name: "Lifecycle traceability agent",
    instructions: "Produce deterministic traceable evidence.",
    connectorIds: ["rea"],
    approvalPolicy: { default: "none", highRiskActions: [], allowAgentToCreateIssues: false },
    access: "workspace",
  });
  const typedIssueType = service.createIssueType({
    name: "Validated research",
    fieldDefinitions: [
      { id: "confidence", name: "confidence", label: "Confidence", type: "number", required: true },
      { id: "channel", name: "channel", label: "Channel", type: "select", required: true, options: ["support", "sales"] },
    ],
    completionCriteria: [
      { id: "criterion-confidence", description: "Confidence is recorded", kind: "field", required: true },
      { id: "criterion-review", description: "Evidence is reviewed", kind: "evidence", required: true },
    ],
  });

  const sourceIssue = service.createLocalIssue({
    title: "Trace support workflow",
    description: "Find the support workflow and its limitations.",
    typeId: "research",
    agentId: agent.id,
  });
  assert.equal(sourceIssue.status, "todo");
  assert.throws(() => service.transitionIssue(sourceIssue.id, "done"), /Invalid Issue transition/);
  assert.equal(service.transitionIssue(sourceIssue.id, "in_progress").status, "in_progress");

  const typedIssue = service.createLocalIssue({
    title: "Validated typed issue",
    description: "Exercise custom fields and completion criteria.",
    typeId: typedIssueType.id,
    customFields: { confidence: 0.8, channel: "support" },
  });
  assert.deepEqual(typedIssue.customFields, { confidence: 0.8, channel: "support" });
  assert.deepEqual(typedIssue.completionCriteria.map((criterion) => criterion.id), ["criterion-confidence", "criterion-review"]);
  assert.throws(
    () => service.createLocalIssue({ title: "Missing required field", description: "Invalid", typeId: typedIssueType.id, customFields: { channel: "support" } }),
    /Issue field is required: Confidence/,
  );
  assert.throws(
    () => service.createLocalIssue({ title: "Invalid select field", description: "Invalid", typeId: typedIssueType.id, customFields: { confidence: 0.8, channel: "finance" } }),
    /Issue field has an invalid value: Channel/,
  );

  assert.throws(
    () => service.createLocalIssue({ title: "Missing parent", description: "Invalid", typeId: "research", parentIssueId: "issue-does-not-exist" }),
    /Parent Issue must belong to the same project/,
  );
  const childIssue = service.createLocalIssue({
    title: "Child issue",
    description: "A same-project child.",
    typeId: typedIssueType.id,
    parentIssueId: sourceIssue.id,
    customFields: { confidence: 0.9, channel: "support" },
  });
  assert.equal(childIssue.parentIssueId, sourceIssue.id);
  assert.throws(() => service.updateLocalIssue(childIssue.id, { parentIssueId: childIssue.id }), /An Issue cannot be its own parent/);

  const runResult = await service.startRun({
    issueId: sourceIssue.id,
    targetPath: "workspace://current-project",
    question: "What did the support workflow reveal?",
  });
  const evidence = runResult.evidence[0];
  assert.ok(evidence, "the run should produce evidence");
  service.reviewEvidence(evidence.id, "approved", "reviewer-lifecycle");
  const contextPackage = runResult.contextPackage;
  assert.ok(contextPackage, "completed run should produce a Context Package");
  assert.deepEqual(contextPackage.sourceIssueIds, [sourceIssue.id]);
  assert.deepEqual(contextPackage.evidenceRefs, [evidence.id]);
  await assert.rejects(
    () => service.createSolutionIssue({ sourceIssueId: sourceIssue.id, contextPackageId: contextPackage.id, title: "Blocked solution" }),
    /Approve the Context Package before creating a solution Issue/,
  );
  service.reviewContextPackage(contextPackage.id, "approved", "reviewer-lifecycle");

  const unrelatedIssue = service.createLocalIssue({ title: "Unrelated issue", description: "A separate source.", typeId: "research" });
  await assert.rejects(
    () => service.createSolutionIssue({ sourceIssueId: unrelatedIssue.id, contextPackageId: contextPackage.id, title: "Wrongly linked solution" }),
    /Context Package is not linked to the source Issue/,
  );
  const solution = await service.createSolutionIssue({ sourceIssueId: sourceIssue.id, contextPackageId: contextPackage.id, title: "Implement support workflow improvements" });
  const solutionIssue = service.listLocalIssues().find((issue) => issue.id === solution.id);
  assert.ok(solutionIssue, "the Solution Issue should be persisted");
  assert.equal(solution.sourceIssueId, sourceIssue.id);
  assert.equal(solution.contextPackageId, contextPackage.id);
  assert.equal(solutionIssue?.parentIssueId, sourceIssue.id);
  assert.deepEqual(solutionIssue?.inputContextPackageIds, [contextPackage.id]);
  assert.equal(solutionIssue?.typeId, "solution");
  assert.equal(solutionIssue?.stageId, "stage-solution");

  assert.ok(service.listAuditRecords(evidence.id).some((record) => record.action === "evidence.reviewed"));
  assert.ok(service.listAuditRecords(contextPackage.id).some((record) => record.action === "context.reviewed" && record.details?.status === "approved"));
  const solutionAudit = service.listAuditRecords(solution.id).find((record) => record.action === "issue.created");
  assert.ok(solutionAudit);
  assert.equal(solutionAudit?.details?.sourceIssueId, sourceIssue.id);
  assert.equal(solutionAudit?.details?.contextPackageId, contextPackage.id);

  const restarted = new DailyRuntimeService(dataDirectory, { reaTransport: new MockReaTransport() });
  const restoredType = restarted.listIssueTypes().find((item) => item.id === typedIssueType.id);
  assert.deepEqual(restoredType?.fieldDefinitions.map((field) => field.name), ["confidence", "channel"]);
  assert.deepEqual(restoredType?.completionCriteria.map((criterion) => criterion.id), ["criterion-confidence", "criterion-review"]);
  const restoredSource = restarted.listLocalIssues().find((issue) => issue.id === sourceIssue.id);
  assert.equal(restoredSource?.status, "in_progress");
  assert.deepEqual(restoredSource?.outputContextPackageIds, [contextPackage.id]);
  const restoredSolution = restarted.listLocalIssues().find((issue) => issue.id === solution.id);
  assert.equal(restoredSolution?.parentIssueId, sourceIssue.id);
  assert.deepEqual(restoredSolution?.inputContextPackageIds, [contextPackage.id]);
  assert.equal(restarted.getContextPackage(contextPackage.id)?.status, "approved");
  assert.ok(restarted.listAuditRecords(solution.id).some((record) => record.action === "issue.created"));
} finally {
  rmSync(directory, { recursive: true, force: true });
  rmSync(electronStubDirectory, { recursive: true, force: true });
  if (!electronStubParentExisted) rmSync(electronStubParentDirectory, { recursive: true, force: true });
}
