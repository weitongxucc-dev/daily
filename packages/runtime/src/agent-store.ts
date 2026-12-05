import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Agent, ApprovalPolicy, Budget, Id, KnowledgeScope, ModelRef } from "../../contracts/src/index.ts";

interface AgentSnapshot {
  version: 1;
  agents: Agent[];
}

export interface AgentCreateInput {
  id?: Id;
  name: string;
  description?: string;
  instructions: string;
  skillIds?: Id[];
  connectorIds: Id[];
  knowledgeScope?: KnowledgeScope;
  model?: ModelRef;
  runtimeId?: Id;
  budget?: Budget;
  approvalPolicy: ApprovalPolicy;
  access: Agent["access"];
}

export interface AgentUpdateInput {
  name?: string;
  description?: string;
  instructions?: string;
  skillIds?: Id[];
  connectorIds?: Id[];
  knowledgeScope?: KnowledgeScope;
  model?: ModelRef;
  runtimeId?: Id;
  budget?: Budget;
  approvalPolicy?: ApprovalPolicy;
  access?: Agent["access"];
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

  create(input: AgentCreateInput): Agent {
    const id = input.id?.trim() || `agent-${randomUUID()}`;
    if (this.agents.has(id)) throw new Error(`Agent already exists: ${id}`);
    const now = new Date().toISOString();
    const agent = normalizeAgent({
      id,
      name: input.name,
      description: input.description,
      instructions: input.instructions,
      skillIds: input.skillIds ?? [],
      connectorIds: input.connectorIds,
      knowledgeScope: input.knowledgeScope ?? { allowDynamicReferences: false },
      model: input.model,
      runtimeId: input.runtimeId,
      budget: input.budget,
      approvalPolicy: input.approvalPolicy,
      access: input.access,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    validateAgent(agent);
    this.agents.set(agent.id, agent);
    this.persist();
    return cloneAgent(agent);
  }

  update(id: Id, patch: AgentUpdateInput): Agent {
    const current = this.agents.get(id);
    if (!current) throw new Error(`Agent not found: ${id}`);
    const updated = normalizeAgent({
      ...current,
      ...patch,
      id,
      version: current.version + 1,
      updatedAt: new Date().toISOString(),
    });
    validateAgent(updated);
    this.agents.set(id, updated);
    this.persist();
    return cloneAgent(updated);
  }

  private persist(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.${process.pid}.tmp`;
    writeFileSync(temporaryPath, JSON.stringify({ version: 1, agents: [...this.agents.values()] }, null, 2), "utf8");
    renameSync(temporaryPath, this.filePath);
  }
}

function normalizeAgent(agent: Agent): Agent {
  const knowledgeScope = agent.knowledgeScope ?? ({ allowDynamicReferences: undefined } as unknown as KnowledgeScope);
  const approvalPolicy = agent.approvalPolicy ?? ({ default: undefined, highRiskActions: [], allowAgentToCreateIssues: undefined } as unknown as ApprovalPolicy);
  return {
    ...agent,
    name: typeof agent.name === "string" ? agent.name.trim() : "",
    description: typeof agent.description === "string" ? agent.description.trim() || undefined : undefined,
    instructions: typeof agent.instructions === "string" ? agent.instructions.trim() : "",
    skillIds: Array.isArray(agent.skillIds) ? agent.skillIds.map((id) => typeof id === "string" ? id.trim() : "") : [],
    connectorIds: Array.isArray(agent.connectorIds) ? agent.connectorIds.map((id) => typeof id === "string" ? id.trim() : "") : [],
    knowledgeScope: {
      ...knowledgeScope,
      workspaceIds: knowledgeScope.workspaceIds ? [...knowledgeScope.workspaceIds] : undefined,
      engagementIds: knowledgeScope.engagementIds ? [...knowledgeScope.engagementIds] : undefined,
      projectIds: knowledgeScope.projectIds ? [...knowledgeScope.projectIds] : undefined,
      issueIds: knowledgeScope.issueIds ? [...knowledgeScope.issueIds] : undefined,
      sourceIds: knowledgeScope.sourceIds ? [...knowledgeScope.sourceIds] : undefined,
    },
    approvalPolicy: {
      ...approvalPolicy,
      highRiskActions: Array.isArray(approvalPolicy.highRiskActions) ? approvalPolicy.highRiskActions.map((action) => typeof action === "string" ? action.trim() : "") : [],
    },
    model: agent.model ? { ...agent.model, extra: agent.model.extra ? { ...agent.model.extra } : undefined } : undefined,
    budget: agent.budget ? { ...agent.budget } : undefined,
  };
}

function validateAgent(agent: Agent): void {
  if (typeof agent.id !== "string" || !agent.id.trim()) throw new Error("Agent ID is required");
  if (!agent.name) throw new Error("Agent name is required");
  if (!agent.instructions) throw new Error("Agent instructions are required");
  if (!Array.isArray(agent.connectorIds) || agent.connectorIds.length === 0 || agent.connectorIds.some((id) => !id) || new Set(agent.connectorIds).size !== agent.connectorIds.length) {
    throw new Error("At least one connector is required");
  }
  if (!agent.knowledgeScope || typeof agent.knowledgeScope.allowDynamicReferences !== "boolean") {
    throw new Error("Agent knowledge scope is invalid");
  }
  if (!agent.approvalPolicy || !["none", "human", "rule"].includes(agent.approvalPolicy.default)) {
    throw new Error("Agent approval policy is invalid");
  }
  if (!Array.isArray(agent.approvalPolicy.highRiskActions) || agent.approvalPolicy.highRiskActions.some((action) => typeof action !== "string" || !action) || typeof agent.approvalPolicy.allowAgentToCreateIssues !== "boolean") {
    throw new Error("Agent approval policy is invalid");
  }
  if (!["owner_only", "workspace", "selected_members"].includes(agent.access)) {
    throw new Error("Agent access scope is invalid");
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
      engagementIds: agent.knowledgeScope.engagementIds ? [...agent.knowledgeScope.engagementIds] : undefined,
      projectIds: agent.knowledgeScope.projectIds ? [...agent.knowledgeScope.projectIds] : undefined,
      issueIds: agent.knowledgeScope.issueIds ? [...agent.knowledgeScope.issueIds] : undefined,
      sourceIds: agent.knowledgeScope.sourceIds ? [...agent.knowledgeScope.sourceIds] : undefined,
    },
    approvalPolicy: { ...agent.approvalPolicy, highRiskActions: [...agent.approvalPolicy.highRiskActions] },
    model: agent.model ? { ...agent.model, extra: agent.model.extra ? { ...agent.model.extra } : undefined } : undefined,
    budget: agent.budget ? { ...agent.budget } : undefined,
  };
}
