import { MockReaTransport, ReaConnector } from "../../connectors/src/rea.ts";
import { InMemoryRunStore, createQueuedRun } from "./index.ts";
import { InMemoryEvidenceStore, SingleAgentRunCoordinator } from "./coordinator.ts";

const runs = new InMemoryRunStore({ now: () => "2026-12-04T00:00:00.000Z" });
const evidence = new InMemoryEvidenceStore();
const connector = new ReaConnector(new MockReaTransport());
const coordinator = new SingleAgentRunCoordinator(runs, evidence, new Map([["rea", connector]]), { now: () => "2026-12-04T00:00:00.000Z" });
const result = await coordinator.execute({
  run: createQueuedRun({ id: "run-agent-1", issueId: "issue-1", idempotencyKey: "issue-1:rea:1" }),
  connectorId: "rea",
  capability: "analyze",
  input: { targetPath: "/tmp/demo", question: "How does search work?" },
  context: { workspaceId: "workspace-1", actorId: "user-1", idempotencyKey: "run-agent-1:rea:1" },
  agentId: "agent-1",
});

if (result.run.status !== "completed") throw new Error("single agent run did not complete");
if (result.connectorCall.status !== "completed") throw new Error("connector call did not complete");
if (result.evidence.length !== 1 || evidence.list().length !== 1) throw new Error("evidence was not persisted");
if (result.run.outputEvidenceIds.length !== 1 || result.run.outputEvidenceIds[0] !== result.evidence[0].id) throw new Error("run evidence lineage was not persisted");
if (runs.events().length !== 4) throw new Error("run lineage events are incomplete");

await import("./coordinator.approval.test.ts");
