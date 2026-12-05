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
  const created = first.create({
    name: "Custom Agent",
    instructions: "Review the selected context and summarize findings.",
    connectorIds: ["local-files"],
    approvalPolicy: { default: "human", highRiskActions: ["write_files"], allowAgentToCreateIssues: true },
    access: "selected_members",
  });
  if (!created.id.startsWith("agent-")) throw new Error("agent create failed");
  const updated = first.update(created.id, { name: "Updated Agent", connectorIds: ["rea"] });
  if (updated.name !== "Updated Agent" || updated.version !== 2 || updated.connectorIds[0] !== "rea") throw new Error("agent update failed");
  if (new JsonFileAgentStore(join(directory, "agents.json")).get(created.id)?.name !== "Updated Agent") throw new Error("agent update restore failed");
  try {
    first.create({ name: "", instructions: "missing name", connectorIds: ["local-files"], approvalPolicy: agent.approvalPolicy, access: "workspace" });
    throw new Error("invalid agent accepted");
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes("name")) throw error;
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}
