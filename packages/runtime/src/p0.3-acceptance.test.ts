import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Evidence, Issue } from "../../contracts/src/index.ts";
import { ConnectorError, ReaCliTransport, ReaConnector, MockReaTransport } from "../../connectors/src/index.ts";
import { JsonFileAuditStore } from "./audit.ts";
import { SingleAgentRunCoordinator, InMemoryEvidenceStore } from "./coordinator.ts";
import { ContextPackageBuilder } from "./context.ts";
import { JsonFileContextPackageStore, JsonFileEvidenceStore } from "./domain-store.ts";
import { JsonFileDeliverableStore } from "./deliverable-store.ts";
import { JsonFileIssueStore } from "./issue-store.ts";
import { InMemoryRunStore, createQueuedRun, createQueuedSquadRun } from "./index.ts";
import { SquadRunCoordinator } from "./squad-coordinator.ts";
import { InMemorySquadRunStore } from "./squad-store.ts";

const clock = { now: () => "2026-12-05T00:00:00.000Z" };
const directory = mkdtempSync(join(tmpdir(), "daily-p0-3-acceptance-"));
const electronStubDirectory = join(process.cwd(), "apps/desktop/src/main/services/node_modules/electron");
const electronStubParentDirectory = join(electronStubDirectory, "..");
const electronStubParentExisted = existsSync(electronStubParentDirectory);

function sourceIssue(id: string, status: Issue["status"] = "todo"): Issue {
  return {
    id,
    projectId: "project-1",
    typeId: "research",
    title: "Trace support search",
    description: "Find the observed search workflow and its limitations.",
    status,
    inputContextPackageIds: [],
    outputContextPackageIds: [],
    runIds: [],
    artifactIds: [],
    relationIds: [],
    completionCriteria: [],
    customFields: {},
    sync: { status: "local", version: 1 },
    createdAt: clock.now(),
    updatedAt: clock.now(),
  };
}

try {
  // The success path uses MockReaTransport. It is deterministic and does not
  // inspect a target, so it proves lineage and review flow only.
  const runs = new InMemoryRunStore(clock);
  const evidence = new InMemoryEvidenceStore();
  const mockRea = new ReaConnector(new MockReaTransport());
  const singleAgent = new SingleAgentRunCoordinator(runs, evidence, new Map([["rea", mockRea]]), clock);
  const single = await singleAgent.execute({
    run: createQueuedRun({ id: "p03-single-run", issueId: "issue-research", agentId: "agent-researcher", idempotencyKey: "p03-single" }, clock),
    connectorId: "rea",
    capability: "analyze",
    input: { targetPath: "/workspace/app", question: "How does search work?" },
    context: { workspaceId: "workspace-1", issueId: "issue-research", actorId: "acceptance", idempotencyKey: "p03-single" },
    agentId: "agent-researcher",
  });
  assert.equal(single.run.status, "completed");
  assert.equal(single.connectorCall.status, "completed");
  assert.equal(single.evidence.length, 1);
  assert.deepEqual(single.run.outputEvidenceIds, [single.evidence[0].id]);
  assert.deepEqual(runs.events().map((event) => event.type), ["run.queued", "run.dispatched", "run.started", "run.completed"]);

  // A Squad Run fans out to two child Runs and summarizes both Evidence items
  // on the Squad Run and its parent Run.
  const parent = runs.create(createQueuedRun({ id: "p03-parent-run", issueId: "issue-research", idempotencyKey: "p03-parent" }, clock));
  const squadRuns = new InMemorySquadRunStore(clock);
  const squad = new SquadRunCoordinator(runs, squadRuns, singleAgent, clock);
  const squadResult = await squad.execute({
    squadRun: createQueuedSquadRun({ id: "p03-squad-run", issueId: "issue-research", parentRunId: parent.id, strategy: "parallel", idempotencyKey: "p03-squad" }, clock),
    assignments: [
      { agentId: "agent-researcher", role: "researcher", order: 0, connectorId: "rea", capability: "analyze", input: { targetPath: "/workspace/app", question: "Find search entry points" }, context: { workspaceId: "workspace-1", actorId: "acceptance", idempotencyKey: "p03-squad-a" } },
      { agentId: "agent-reviewer", role: "reviewer", order: 1, connectorId: "rea", capability: "analyze", input: { targetPath: "/workspace/app", question: "Find search limitations" }, context: { workspaceId: "workspace-1", actorId: "acceptance", idempotencyKey: "p03-squad-b" } },
    ],
  });
  assert.equal(squadResult.squadRun.status, "completed");
  assert.equal(squadResult.childRuns.length, 2);
  assert.equal(squadResult.summaryOutputEvidenceIds.length, 2);
  assert.deepEqual(runs.get(parent.id)?.outputEvidenceIds, squadResult.summaryOutputEvidenceIds);
  assert.deepEqual(squadResult.squadRun.childRunIds, squadResult.childRuns.map((run) => run.id));

  // This executable is a protocol fixture, not a real REA installation. It
  // verifies that a non-zero CLI exit becomes a failed Run without leaking stderr.
  const failingCli = join(directory, "rea-fails.sh");
  writeFileSync(failingCli, "#!/bin/sh\ncat >/dev/null\nprintf '%s' 'private-cli-diagnostic' >&2\nexit 7\n", "utf8");
  chmodSync(failingCli, 0o700);
  const failingRea = new ReaConnector(new ReaCliTransport({ command: failingCli, timeoutMs: 5_000 }));
  const failedRun = createQueuedRun({ id: "p03-failed-run", issueId: "issue-research", idempotencyKey: "p03-failed" }, clock);
  const failedRuns = new InMemoryRunStore(clock);
  const failedCoordinator = new SingleAgentRunCoordinator(failedRuns, new InMemoryEvidenceStore(), new Map([["rea", failingRea]]), clock);
  await assert.rejects(
    () => failedCoordinator.execute({
      run: failedRun,
      connectorId: "rea",
      capability: "analyze",
      input: { targetPath: "/workspace/app", question: "This must fail" },
      context: { workspaceId: "workspace-1", actorId: "acceptance", idempotencyKey: "p03-failed" },
    }),
    (error: unknown) => error instanceof ConnectorError
      && error.shape.code === "rea_cli_failed"
      && !error.shape.message.includes("private-cli-diagnostic")
      && !JSON.stringify(error.shape.details).includes("private-cli-diagnostic"),
  );
  assert.equal(failedRuns.get(failedRun.id)?.status, "failed");
  assert.equal(failedRuns.events().some((event) => event.type === "run.failed"), true);

  // Review, Solution Issue lineage, and Markdown export use the same durable
  // stores as the desktop service. The evidence starts normalized and becomes
  // approved before downstream objects are created.
  const evidencePath = join(directory, "evidence.json");
  const contextPath = join(directory, "context-packages.json");
  const issuePath = join(directory, "issues.json");
  const deliverablePath = join(directory, "deliverables.json");
  const auditPath = join(directory, "audit.json");
  const durableEvidence = new JsonFileEvidenceStore(evidencePath);
  const evidenceItem: Evidence = {
    ...single.evidence[0],
    id: "evidence-p03-reviewed",
    content: "Search traverses three systems.",
    unknowns: ["Success rate is not measured."],
  };
  durableEvidence.save(evidenceItem);
  assert.equal(durableEvidence.review(evidenceItem.id, "approved", "reviewer-1").status, "approved");
  const contextStore = new JsonFileContextPackageStore(contextPath);
  const context = new ContextPackageBuilder(contextStore).build({ id: "context-p03", issueId: "issue-research", objective: "Diagnose search friction", evidence: durableEvidence.list(), createdBy: "agent-researcher", createdAt: clock.now() });
  const approvedContext = contextStore.update(context.id, { status: "approved", reviewedBy: "reviewer-1", freshness: "current" });
  assert.equal(approvedContext.status, "approved");
  assert.deepEqual(approvedContext.evidenceRefs, [evidenceItem.id]);

  const issues = new JsonFileIssueStore(issuePath, [sourceIssue("issue-research")]);
  const solution: Issue = {
    ...sourceIssue("issue-solution"),
    typeId: "solution",
    title: "Implement search index improvements",
    inputContextPackageIds: [approvedContext.id],
    parentIssueId: "issue-research",
  };
  issues.save(solution);
  assert.equal(issues.get(solution.id)?.parentIssueId, "issue-research");
  assert.deepEqual(issues.get(solution.id)?.inputContextPackageIds, [approvedContext.id]);

  const audit = new JsonFileAuditStore(auditPath);
  audit.append({ id: "audit-context-p03", action: "context.reviewed", entityType: "context_package", entityId: approvedContext.id, issueId: "issue-research", actorId: "reviewer-1", occurredAt: clock.now(), details: { status: "approved" } });
  const deliverables = new JsonFileDeliverableStore(deliverablePath);
  const deliverable = deliverables.save({ id: "deliverable-p03", issueId: solution.id, title: "Search improvement plan", format: "markdown", content: `# Search improvement plan\n\nContext Package: ${approvedContext.digest}\n\nEvidence: ${approvedContext.evidenceRefs.join(", ")}\n`, sourceContextPackageIds: [approvedContext.id], status: "draft", createdAt: clock.now(), updatedAt: clock.now() });
  const exportPath = join(directory, "search-improvement-plan.md");
  writeFileSync(exportPath, deliverable.content, { encoding: "utf8", flag: "wx" });
  assert.match(deliverable.content, /Context Package: /);
  assert.match(deliverable.content, /Evidence: evidence-p03-reviewed/);
  assert.throws(() => writeFileSync(exportPath, deliverable.content, { encoding: "utf8", flag: "wx" }), /EEXIST/);
  audit.append({ id: "audit-deliverable-p03", action: "deliverable.exported", entityType: "deliverable", entityId: deliverable.id, issueId: solution.id, actorId: "acceptance", occurredAt: clock.now(), details: { path: exportPath } });
  assert.equal(audit.list(deliverable.id).length, 1);

  // Exercise the actual desktop facade with a test-only Electron safeStorage
  // stub. This keeps the acceptance test runnable in Node while invoking the
  // same create/review/solution/export entry points used by IPC.
  if (existsSync(electronStubDirectory)) throw new Error(`Unexpected Electron test stub path: ${electronStubDirectory}`);
  mkdirSync(electronStubDirectory, { recursive: true });
  writeFileSync(join(electronStubDirectory, "package.json"), "{\"name\":\"electron\",\"main\":\"index.cjs\"}\n", "utf8");
  writeFileSync(join(electronStubDirectory, "index.cjs"), "exports.safeStorage = { isEncryptionAvailable: () => false };\n", "utf8");
  const { DailyRuntimeService } = await import("../../../apps/desktop/src/main/services/daily-runtime.ts");
  const serviceDataDirectory = join(directory, "desktop-data");
  const serviceWorkspaceDirectory = join(directory, "desktop-workspace");
  mkdirSync(serviceWorkspaceDirectory, { recursive: true });
  const service = new DailyRuntimeService(serviceDataDirectory, { reaTransport: new MockReaTransport() });
  service.setWorkspaceRoot(serviceWorkspaceDirectory);
  const serviceAgent = service.createAgent({
    id: "agent-p03-service",
    name: "P0.3 Service Agent",
    instructions: "Produce traceable evidence.",
    connectorIds: ["rea"],
    approvalPolicy: { default: "none", highRiskActions: [], allowAgentToCreateIssues: false },
    access: "workspace",
  });
  const serviceIssue = service.createLocalIssue({ title: "Service acceptance issue", description: "Exercise the desktop facade.", typeId: "research", agentId: serviceAgent.id });
  const typedIssueType = service.createIssueType({
    name: "Typed diagnosis",
    fieldDefinitions: [{ id: "confidence", name: "confidence", label: "Confidence", type: "number", required: true }],
    completionCriteria: [{ id: "criterion-confidence", description: "Confidence is recorded", kind: "field", required: true }],
  });
  const typedIssue = service.createLocalIssue({ title: "Typed issue", description: "Validate custom fields.", typeId: typedIssueType.id, customFields: { confidence: 0.8 } });
  assert.deepEqual(typedIssue.completionCriteria.map((criterion) => criterion.id), ["criterion-confidence"]);
  assert.throws(() => service.createLocalIssue({ title: "Invalid typed issue", description: "Missing confidence.", typeId: typedIssueType.id }), /Issue field is required/);
  assert.throws(() => service.transitionIssue(serviceIssue.id, "done"), /Invalid Issue transition/);
  assert.equal(service.transitionIssue(serviceIssue.id, "in_progress").status, "in_progress");
  const serviceRun = await service.startRun({ issueId: serviceIssue.id, targetPath: "workspace://current-project", question: "What did the mock REA find?" });
  assert.equal(serviceRun.run.status, "completed");
  assert.ok(serviceRun.contextPackage, "completed run should produce a Context Package");
  service.reviewEvidence(serviceRun.evidence[0].id, "approved");
  service.reviewContextPackage(serviceRun.contextPackage.id, "approved");
  const serviceSolution = await service.createSolutionIssue({ sourceIssueId: serviceIssue.id, contextPackageId: serviceRun.contextPackage.id, title: "Service solution" });
  assert.equal(serviceSolution.sourceIssueId, serviceIssue.id);
  assert.equal(serviceSolution.contextPackageId, serviceRun.contextPackage.id);
  assert.equal(service.listAuditRecords(serviceSolution.id).some((record) => record.action === "issue.created"), true);
  const serviceDeliverable = service.createMarkdownDeliverable(serviceSolution.id, serviceRun.contextPackage.id, "Service deliverable");
  const serviceExport = service.exportDeliverable(serviceDeliverable.id, join(directory, "service-export.md"));
  assert.equal(existsSync(serviceExport.path), true);
  assert.equal(service.listAuditRecords(serviceDeliverable.id).some((record) => record.action === "deliverable.exported"), true);
} finally {
  rmSync(directory, { recursive: true, force: true });
  rmSync(electronStubDirectory, { recursive: true, force: true });
  if (!electronStubParentExisted) rmSync(electronStubParentDirectory, { recursive: true, force: true });
}
