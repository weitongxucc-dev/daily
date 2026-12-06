import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { InMemoryPendingExecutionStore, JsonFilePendingExecutionStore, type PendingExecution } from "./pending-execution-store.ts";

const execution: PendingExecution = {
  runId: "run-pending-1",
  connectorId: "github",
  capability: "create_pull_request",
  input: { title: "Review change", labels: ["daily"] },
  context: {
    workspaceId: "workspace-1",
    issueId: "issue-1",
    actorId: "desktop-user",
    idempotencyKey: "run-pending-1:1",
    agent: {
      id: "agent-1",
      name: "Delivery Agent",
      instructions: "Prepare a reviewed change.",
      approvalPolicy: { default: "human", highRiskActions: ["create_pull_request"], allowAgentToCreateIssues: false },
    },
  },
  agentId: "agent-1",
};

const memory = new InMemoryPendingExecutionStore();
memory.save(execution);
const loaded = memory.get(execution.runId);
assert.deepEqual(loaded, execution);
assert.notEqual(loaded, execution);
assert.equal(memory.delete(execution.runId), true);
assert.equal(memory.get(execution.runId), undefined);
assert.equal(memory.delete(execution.runId), false);

const directory = mkdtempSync(join(tmpdir(), "daily-pending-execution-"));
try {
  const filePath = join(directory, "pending-runs.json");
  const first = new JsonFilePendingExecutionStore(filePath);
  first.save(execution);
  const second = new JsonFilePendingExecutionStore(filePath);
  assert.deepEqual(second.list(), [execution]);
  assert.deepEqual(second.get(execution.runId), execution);
  assert.equal(second.delete(execution.runId), true);
  const third = new JsonFilePendingExecutionStore(filePath);
  assert.deepEqual(third.list(), []);
} finally {
  rmSync(directory, { recursive: true, force: true });
}
