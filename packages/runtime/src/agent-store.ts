import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Agent, Id } from "../../contracts/src/index.ts";

interface AgentSnapshot {
  version: 1;
  agents: Agent[];
}

export class JsonFileAgentStore {
  private readonly filePath: string;
  private readonly agents = new Map<Id, Agent>();

  constructor(filePath: string, seed: readonly Agent[] = []) {
    this.filePath = filePath;
    if (existsSync(filePath)) {
      const snapshot = JSON.parse(readFileSync(filePath, "utf8")) as AgentSnapshot;
      if (snapshot.version !== 1 || !Array.isArray(snapshot.agents)) throw new Error(`Unsupported Agent snapshot: ${filePath}`);
      for (const agent of snapshot.agents) this.agents.set(agent.id, cloneAgent(agent));
    } else {
      for (const agent of seed) this.agents.set(agent.id, cloneAgent(agent));
      if (seed.length > 0) this.persist();
    }
  }

  list(): readonly Agent[] {
    return [...this.agents.values()].map(cloneAgent);
  }

  get(id: Id): Agent | undefined {
    const agent = this.agents.get(id);
    return agent ? cloneAgent(agent) : undefined;
  }

  private persist(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.${process.pid}.tmp`;
    writeFileSync(temporaryPath, JSON.stringify({ version: 1, agents: [...this.agents.values()] }, null, 2), "utf8");
    renameSync(temporaryPath, this.filePath);
  }
}

function cloneAgent(agent: Agent): Agent {
  return {
    ...agent,
    skillIds: [...agent.skillIds],
    connectorIds: [...agent.connectorIds],
    knowledgeScope: {
      ...agent.knowledgeScope,
      workspaceIds: agent.knowledgeScope.workspaceIds ? [...agent.knowledgeScope.workspaceIds] : undefined,
      projectIds: agent.knowledgeScope.projectIds ? [...agent.knowledgeScope.projectIds] : undefined,
      issueIds: agent.knowledgeScope.issueIds ? [...agent.knowledgeScope.issueIds] : undefined,
    },
    approvalPolicy: { ...agent.approvalPolicy, highRiskActions: [...agent.approvalPolicy.highRiskActions] },
    model: agent.model ? { ...agent.model, extra: agent.model.extra ? { ...agent.model.extra } : undefined } : undefined,
  };
}
