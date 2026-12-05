import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Agent } from "../../contracts/src/index.ts";
import { JsonFileAgentStore } from "./agent-store.ts";

const directory = mkdtempSync(join(tmpdir(), "daily-agents-"));
const agent: Agent = {
  id: "agent-investigator",
  name: "Investigator Agent",
  instructions: "Inspect approved workspace context and produce evidence.",
  skillIds: [],
  connectorIds: ["local-files"],
  knowledgeScope: { allowDynamicReferences: false },
  approvalPolicy: { default: "none", highRiskActions: [], allowAgentToCreateIssues: false },
  access: "workspace",
  version: 1,
  createdAt: "2026-12-05T00:00:00.000Z",
  updatedAt: "2026-12-05T00:00:00.000Z",
};
try {
  const first = new JsonFileAgentStore(join(directory, "agents.json"), [agent]);
  if (first.list()[0]?.name !== agent.name) throw new Error("agent store failed");
  if (new JsonFileAgentStore(join(directory, "agents.json")).get(agent.id)?.connectorIds[0] !== "local-files") throw new Error("agent restore failed");
} finally {
  rmSync(directory, { recursive: true, force: true });
}
