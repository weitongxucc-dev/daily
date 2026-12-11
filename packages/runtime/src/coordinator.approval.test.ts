import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ConnectorClient, ConnectorCallRequest, ConnectorCallResponse } from "../../connectors/src/contracts.ts";
import type { Run } from "../../contracts/src/index.ts";
import { InMemoryRunStore, createQueuedRun } from "./index.ts";
import { InMemoryEvidenceStore, SingleAgentRunCoordinator } from "./coordinator.ts";
import { JsonFileRunStore } from "./file-store.ts";
import { JsonFilePendingExecutionStore } from "./pending-execution-store.ts";

const clock = { now: () => "2026-12-06T00:00:00.000Z" };

function connector(requiresApproval: boolean, call: (request: ConnectorCallRequest) => Promise<ConnectorCallResponse>, access = requiresApproval ? "write" as const : "read" as const): ConnectorClient {
  return {
    describe: () => ({
      id: "approval-test",
      name: "Approval Test",
      kind: "custom",
      version: "1.0.0",
      dataLocality: "local",
      runtimeRequirements: [],
      capabilities: [{
        name: "write",
        description: "test write",
        access,
        inputSchema: {},
        outputSchema: {},
        producesEvidence: false,
        supportsCancellation: false,
        supportsPagination: false,
        requiresApproval,
      }],
    }),
    health: async () => ({ ok: true }),
    call: async <TInput, TOutput>(request: ConnectorCallRequest<TInput>) => call(request) as Promise<ConnectorCallResponse<TOutput>>,
  };
}

function run(id: string): Run {
  return createQueuedRun({ id, issueId: `issue-${id}`, idempotencyKey: `${id}:approval-test:1` }, clock);
}

const policy = { default: "human" as const, highRiskActions: [], allowAgentToCreateIssues: false };
const noApprovalPolicy = { default: "none" as const, highRiskActions: [], allowAgentToCreateIssues: false };

{
  let calls = 0;
  const runs = new InMemoryRunStore(clock);
  const coordinator = new SingleAgentRunCoordinator(
    runs,
    new InMemoryEvidenceStore(),
    new Map([["approval-test", connector(false, async () => { calls += 1; return { callId: "call-1", output: { ok: true } }; })]]),
    clock,
  );
  const result = await coordinator.execute({
    run: run("run-no-approval"),
    connectorId: "approval-test",
    capability: "write",
    input: { value: "safe" },
    context: { workspaceId: "workspace-1", actorId: "user-1", idempotencyKey: "run-no-approval:1", agent: { id: "agent-1", name: "Agent", instructions: "", approvalPolicy: noApprovalPolicy } },
  });
  assert.equal(calls, 1);
  assert.equal(result.run.status, "completed");
  assert.equal(result.connectorCall.status, "completed");
}

{
  const runs = new InMemoryRunStore(clock);
  const coordinator = new SingleAgentRunCoordinator(
    runs,
    new InMemoryEvidenceStore(),
    new Map([["approval-test", connector(true, async () => ({ callId: "call-unconditional", output: { ok: true } }))]]),
    clock,
  );
  const pending = await coordinator.execute({
    run: run("run-unconditional-approval"),
    connectorId: "approval-test",
    capability: "write",
    input: { value: "must-review" },
    context: { workspaceId: "workspace-1", actorId: "user-1", idempotencyKey: "run-unconditional-approval:1", agent: { id: "agent-1", name: "Agent", instructions: "", approvalPolicy: noApprovalPolicy } },
  });
  assert.equal(pending.run.status, "awaiting_approval");
}

{
  const directory = mkdtempSync(join(tmpdir(), "daily-approval-restart-"));
  try {
    let calls = 0;
    const connectorMap = new Map([["approval-test", connector(true, async () => { calls += 1; return { callId: "call-restarted", output: { ok: true } }; })]]);
    const runPath = join(directory, "runs.json");
    const pendingPath = join(directory, "pending-runs.json");
    const first = new SingleAgentRunCoordinator(new JsonFileRunStore(runPath, clock), new InMemoryEvidenceStore(), connectorMap, clock, new JsonFilePendingExecutionStore(pendingPath));
    const input = {
      run: run("run-approval-restart"),
      connectorId: "approval-test",
      capability: "write",
      input: { value: "resume-after-restart" },
      context: { workspaceId: "workspace-1", actorId: "user-1", idempotencyKey: "run-approval-restart:1", agent: { id: "agent-1", name: "Agent", instructions: "", approvalPolicy: noApprovalPolicy } },
    };
    const pending = await first.execute(input);
    assert.equal(pending.run.status, "awaiting_approval");

    const second = new SingleAgentRunCoordinator(new JsonFileRunStore(runPath, clock), new InMemoryEvidenceStore(), connectorMap, clock, new JsonFilePendingExecutionStore(pendingPath));
    const resumed = await second.approveAndResume(input.run.id, { approverId: "reviewer-after-restart" });
    assert.equal(calls, 1);
    assert.equal(resumed.run.status, "completed");
    assert.equal(new JsonFilePendingExecutionStore(pendingPath).list().length, 0);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

{
  let calls = 0;
  const runs = new InMemoryRunStore(clock);
  const coordinator = new SingleAgentRunCoordinator(
    runs,
    new InMemoryEvidenceStore(),
    new Map([["approval-test", connector(true, async () => { calls += 1; return { callId: "call-2", output: { ok: true } }; })]]),
    clock,
  );
  const input = {
    run: run("run-awaiting-approval"),
    connectorId: "approval-test",
    capability: "write",
    input: { token: "super-secret", value: "safe" },
    context: { workspaceId: "workspace-1", actorId: "user-1", idempotencyKey: "run-awaiting-approval:1", agent: { id: "agent-1", name: "Agent", instructions: "", approvalPolicy: policy } },
  };
  const pending = await coordinator.execute(input);
  assert.equal(calls, 0);
  assert.equal(pending.run.status, "awaiting_approval");
  assert.equal(runs.recoverable().some((item) => item.id === "run-awaiting-approval"), true);
  assert.equal(pending.run.approval.status, "pending");
  assert.equal(pending.connectorCall.status, "queued");
  assert.equal(pending.connectorCall.approval.status, "pending");
  assert.equal((pending.connectorCall.input as { token: string }).token, "[REDACTED]");
  assert.equal((await coordinator.execute(input)).run.status, "awaiting_approval");

  const resumed = await coordinator.approveAndResume("run-awaiting-approval", { approverId: "reviewer-1", reason: "Approved for test" });
  assert.equal(calls, 1);
  assert.equal(resumed.run.status, "completed");
  assert.equal(resumed.run.approval.status, "approved");
  assert.equal(resumed.run.approval.approverId, "reviewer-1");
  assert.equal(resumed.connectorCall.status, "completed");
  assert.equal(resumed.connectorCall.approval.status, "approved");
}

{
  const runs = new InMemoryRunStore(clock);
  const coordinator = new SingleAgentRunCoordinator(
    runs,
    new InMemoryEvidenceStore(),
    new Map([["approval-test", connector(false, async () => { throw new Error("remote token=super-secret failed"); })]]),
    clock,
  );
  await assert.rejects(() => coordinator.execute({
    run: run("run-failed"),
    connectorId: "approval-test",
    capability: "write",
    input: { value: "safe" },
    context: { workspaceId: "workspace-1", actorId: "user-1", idempotencyKey: "run-failed:1" },
  }), /remote token=\[REDACTED\] failed/);
  const failed = runs.get("run-failed");
  assert.equal(failed?.status, "failed");
  assert.equal(failed?.error?.message.includes("super-secret"), false);
  assert.equal(failed?.error?.code, "connector_failed");
}

for (const access of ["write", "read"] as const) {
  let calls = 0;
  const runtime = new SingleAgentRunCoordinator(new InMemoryRunStore(clock), new InMemoryEvidenceStore(),
    new Map([["approval-test", connector(false, async () => { calls++; return { callId: "receipt", output: null }; }, access)]]), clock);
  const current = run("gate-" + access);
  const result = await runtime.execute({
    run: current, connectorId: "approval-test", capability: "write", input: null,
    context: { workspaceId: "workspace-1", actorId: "user-1", idempotencyKey: current.idempotencyKey,
      agent: { id: "agent-1", name: "Agent", instructions: "", approvalPolicy: {
        ...noApprovalPolicy, highRiskActions: access === "read" ? ["approval-test:write"] : [],
      } } },
  });
  assert.equal(result.run.status, "awaiting_approval");
  assert.equal(calls, 0);
}
