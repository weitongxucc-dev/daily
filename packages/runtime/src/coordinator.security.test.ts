import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { ConnectorError, type ConnectorClient, type ConnectorCallRequest } from "../../connectors/src/contracts.ts";
import { JsonFileConnectorCallStore } from "./connector-call-store.ts";
import { InMemoryEvidenceStore, SingleAgentRunCoordinator, type SingleAgentRunInput } from "./coordinator.ts";
import { JsonFileRunStore } from "./file-store.ts";
import { createQueuedRun } from "./index.ts";
import { JsonFilePendingExecutionStore, type PendingExecutionResolver } from "./pending-execution-store.ts";

const clock = { now: () => "2026-12-08T00:00:00.000Z" };
const token = "test-token-value";
const secret = "test-secret-value";
const key = "test-api-key-value";
const password = "test-password-value";
const authorization = "test-authorization-value";

function fixture(t: TestContext, requiresApproval = true) {
  const directory = mkdtempSync(join(tmpdir(), "daily-coordinator-security-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const runPath = join(directory, "runs.json");
  const pendingPath = join(directory, "pending-runs.json");
  const requests: ConnectorCallRequest[] = [];
  let describeCount = 0;
  let fail = false;
  const connector: ConnectorClient = {
    describe: () => {
      describeCount += 1;
      return {
        id: "test-connector", name: "Test", kind: "custom", version: "1", dataLocality: "local", runtimeRequirements: [],
        capabilities: [{
          name: "write", description: "Fake external write", access: requiresApproval ? "write" : "read", inputSchema: {}, outputSchema: {},
          requiresApproval, producesEvidence: false, supportsCancellation: false, supportsPagination: false,
        }],
      };
    },
    health: async () => ({ ok: true }),
    async call<TInput, TOutput>(request: ConnectorCallRequest<TInput>) {
      requests.push(request);
      if (fail) throw new ConnectorError({
        code: "test_failed", message: `Connector returned ${secret} in a failure`, retryable: true,
        details: { secret, description: secret },
      });
      return { callId: "connector-result", output: { ok: true, token, alias: token } as TOutput };
    },
  };
  const input = {
    run: createQueuedRun({ id: "run-security", issueId: "issue-1", idempotencyKey: "writer-run:1" }, clock),
    connectorId: "test-connector",
    capability: "write",
    input: { title: "Visible summary", nested: [{ token, secret, apiKey: key, password, format: "markdown" }], alias: token },
    context: {
      workspaceId: "workspace-1", actorId: "actor-1", issueId: "issue-1", idempotencyKey: "writer-run:1",
      agent: {
        id: "agent-1", name: "Writer", instructions: "Create a reviewable draft.",
        model: { provider: "test", model: "test", extra: { Authorization: `Bearer ${authorization}`, region: "local" } },
        budget: { maxTokens: 300 },
        approvalPolicy: { default: requiresApproval ? "human" as const : "none" as const, highRiskActions: [], allowAgentToCreateIssues: false },
      },
    },
    agentId: "agent-1",
  } satisfies SingleAgentRunInput;
  function open(resolve?: PendingExecutionResolver) {
    const runs = new JsonFileRunStore(runPath, clock);
    const pending = new JsonFilePendingExecutionStore(pendingPath);
    const coordinator = new SingleAgentRunCoordinator(runs, new InMemoryEvidenceStore(), new Map([["test-connector", connector]]), clock, pending, resolve);
    return { runs, pending, coordinator };
  }
  return { directory, runPath, pendingPath, requests, input, open, getDescribeCount: () => describeCount, setFailure: (next: boolean) => { fail = next; } };
}

function assertNoCredentials(content: string) {
  for (const credential of [token, secret, key, password, authorization]) {
    assert.equal(content.includes(credential), false);
  }
}

test("pending summary preserves request metadata while credential values stay in process", async (t) => {
  const { input, open, requests, pendingPath, runPath } = fixture(t);
  const original = open();
  const queued = await original.coordinator.execute(input);
  assert.equal(queued.run.status, "awaiting_approval");
  assert.deepEqual(queued.run.connectorCallIds, [queued.connectorCall.id]);
  assert.deepEqual(original.runs.listConnectorCalls(input.run.id), [queued.connectorCall]);
  assert.equal(requests.length, 0);

  const content = readFileSync(pendingPath, "utf8");
  assertNoCredentials(content);
  const [summary] = JSON.parse(content).executions;
  assert.deepEqual(summary.input, {
    title: "Visible summary",
    nested: [{ token: "[REDACTED]", secret: "[REDACTED]", apiKey: "[REDACTED]", password: "[REDACTED]", format: "markdown" }],
    alias: "[REDACTED]",
  });
  assert.deepEqual(summary.context, {
    ...input.context,
    agent: {
      ...input.context.agent,
      model: { ...input.context.agent.model, extra: { Authorization: "[REDACTED]", region: "local" } },
    },
  });
  assert.equal(summary.agentId, "agent-1");
  assert.equal(summary.requiresRecovery, true);

  const completed = await original.coordinator.approveAndResume(input.run.id, { approverId: "reviewer", reason: "Approved draft" });
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].input, input.input);
  assert.deepEqual(requests[0].context, { ...input.context, runId: input.run.id });
  assert.equal(completed.connectorCall.id, queued.connectorCall.id);
  assert.equal(completed.connectorCall.status, "completed");
  assert.deepEqual(completed.connectorCall.output, { ok: true, token: "[REDACTED]", alias: "[REDACTED]" });
  assertNoCredentials(readFileSync(runPath, "utf8"));
  const restored = open();
  assert.equal(restored.runs.get(input.run.id)?.approval.approverId, "reviewer");
  assert.deepEqual(restored.runs.get(input.run.id)?.connectorCallIds, [completed.connectorCall.id]);
  assert.equal(restored.runs.listConnectorCalls(input.run.id)[0].approval.status, "approved");
  assert.deepEqual(restored.pending.list(), []);
});

test("restart needs a matching authorized recovery payload before approving", async (t) => {
  const { input, open, requests } = fixture(t);
  await open().coordinator.execute(input);
  const decision = { approverId: "reviewer" };
  const withoutResolver = open();
  await assert.rejects(withoutResolver.coordinator.approveAndResume(input.run.id, decision), /Authorized recovery payload required/);
  assert.equal(withoutResolver.runs.get(input.run.id)?.approval.status, "pending");

  const invalid = open(() => ({ input: { ...input.input, title: "Wrong draft" }, context: input.context }));
  await assert.rejects(invalid.coordinator.approveAndResume(input.run.id, decision), /does not match/);
  const redacted = open((summary) => ({ input: summary.input, context: summary.context }));
  await assert.rejects(redacted.coordinator.approveAndResume(input.run.id, decision), /does not match/);
  const incomplete = open(() => ({
    input: { ...input.input, nested: [{ ...input.input.nested[0], token: "[REDACTED]" }] },
    context: input.context,
  }));
  await assert.rejects(incomplete.coordinator.approveAndResume(input.run.id, decision), /does not match/);
  assert.equal(requests.length, 0);

  const controlled = open(() => ({ input: input.input, context: input.context }));
  const result = await controlled.coordinator.approveAndResume(input.run.id, decision);
  assert.equal(result.run.status, "completed");
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].input, input.input);
});

test("rejection after restart records the decision, clears the queue and never consults the connector", async (t) => {
  const { input, open, requests, getDescribeCount } = fixture(t);
  const queued = await open().coordinator.execute(input);
  const restored = open(() => { throw new Error("Rejection should never resolve a payload"); });
  const decision = { approverId: "reviewer", reason: "External change rejected" };
  const count = getDescribeCount();
  const denied = restored.coordinator.rejectApproval(input.run.id, decision);
  assert.equal(denied.status, "cancelled");
  assert.deepEqual(denied.approval, { required: true, status: "rejected", ...decision, decidedAt: clock.now() });
  assert.deepEqual(denied.connectorCallIds, [queued.connectorCall.id]);
  assert.equal(getDescribeCount(), count);
  assert.equal(requests.length, 0);
  const final = open();
  assert.equal(final.pending.get(input.run.id), undefined);
  assert.deepEqual(final.runs.get(input.run.id)?.approval, denied.approval);
  assert.deepEqual(final.runs.listConnectorCalls(input.run.id)[0].approval, denied.approval);
  assert.equal(final.runs.listConnectorCalls(input.run.id)[0].status, "cancelled");
  const event = final.runs.events().find((event) => event.type === "run.cancelled");
  assert.equal(event?.type === "run.cancelled" ? event.payload.reason : undefined, decision.reason);
  assert.throws(() => final.coordinator.rejectApproval(input.run.id, decision), /not awaiting approval/);
  await assert.rejects(final.coordinator.approveAndResume(input.run.id, decision), /not awaiting approval/);
  await assert.rejects(final.coordinator.execute(input), /not executable/);
  assert.equal(requests.length, 0);
});

test("overlapping decisions on the same Run can invoke the connector only once", async (t) => {
  const { input, open, requests } = fixture(t);
  const { coordinator } = open();
  await coordinator.execute(input);
  const decision = { approverId: "reviewer" };
  const approved = coordinator.approveAndResume(input.run.id, decision);
  assert.throws(() => coordinator.rejectApproval(input.run.id, decision), /not awaiting approval/);
  await assert.rejects(coordinator.approveAndResume(input.run.id, decision), /not awaiting approval/);
  assert.equal((await approved).run.status, "completed");
  assert.equal(requests.length, 1);
});

test("failed calls and later retry attempts each keep a persisted audit record", async (t) => {
  const { directory, input, open, pendingPath, runPath, requests, setFailure } = fixture(t, false);
  const first = open();
  setFailure(true);
  await assert.rejects(first.coordinator.execute(input), (error) => {
    assert.ok(error instanceof ConnectorError);
    assertNoCredentials(JSON.stringify(error.shape));
    return true;
  });
  const restored = open();
  const [failed] = restored.runs.listConnectorCalls(input.run.id);
  assert.equal(failed.status, "failed");
  assert.match(failed.error?.message ?? "", /\[REDACTED\]/);
  assertNoCredentials(readFileSync(runPath, "utf8"));
  assertNoCredentials(readFileSync(pendingPath, "utf8"));

  const pending = restored.pending.get(input.run.id)!;
  const retry = { ...input, run: restored.runs.retry(input.run.id), input: pending.input, context: pending.context };
  await assert.rejects(restored.coordinator.execute(retry), /Authorized recovery payload required/);
  assert.equal(requests.length, 1);
  const recovery = open(() => ({ input: input.input, context: input.context }));
  setFailure(false);
  const completed = await recovery.coordinator.execute(retry);
  assert.equal(requests.length, 2);
  assert.notEqual(completed.connectorCall.id, failed.id);
  const recorded = open().runs.get(input.run.id)!;
  assert.deepEqual(recorded.connectorCallIds, [failed.id, completed.connectorCall.id]);
  const file = join(directory, "connector-calls.json");
  const standalone = new JsonFileConnectorCallStore(file);
  standalone.save(failed);
  standalone.save(completed.connectorCall);
  assert.deepEqual(new JsonFileConnectorCallStore(file).listByRunId(input.run.id).map((call) => call.status), ["failed", "completed"]);
  assert.deepEqual(standalone.listByRunId("another-run"), []);
});

test("opening an old pending file replaces plaintext with a recovery-required summary", (t) => {
  const { input, pendingPath } = fixture(t);
  writeFileSync(pendingPath, JSON.stringify({
    version: 1,
    executions: [{ runId: input.run.id, connectorId: input.connectorId, capability: input.capability, input: input.input, context: input.context }],
  }));
  const legacy = new JsonFilePendingExecutionStore(pendingPath);
  assertNoCredentials(readFileSync(pendingPath, "utf8"));
  assert.equal(legacy.get(input.run.id)?.requiresRecovery, true);
  assert.equal(legacy.getPayload(input.run.id), undefined);
});
