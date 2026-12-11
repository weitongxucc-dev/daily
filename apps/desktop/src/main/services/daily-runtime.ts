import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { safeStorage } from "electron";
import { GitHubConnector, GitHubHttpTransport, GitHubReadOnlyConnector, LocalFilesConnector, MockReaTransport, ReaCliTransport, ReaConnector } from "../../../../../packages/connectors/src/index.ts";
import type { ConnectorContext, GitHubFetch, GitHubHttpClient, GitHubReadInput, GitHubTokenProvider, GitHubTokenResolver, ReaCliTransportOptions, ReaTransport } from "../../../../../packages/connectors/src/index.ts";
import type { AgentExecutionContext, ConnectorCallResponse, ConnectorClient, EvidenceDraft } from "../../../../../packages/connectors/src/contracts.ts";
import type { Agent, Artifact, CompletionCriterion, ConflictReviewStatus, ConflictView, ContextPackage, Contradiction, Deliverable, Evidence, EvidenceStatus, Issue, IssueFieldDefinition, IssueStatus, JsonValue, Run, SquadExecutionStrategy, SquadRun, Verification } from "../../../../../packages/contracts/src/index.ts";
import { JsonFileAuditStore, type AuditRecord } from "../../../../../packages/runtime/src/audit.ts";
import { JsonFileIssueStore } from "../../../../../packages/runtime/src/issue-store.ts";
import { JsonFileWorkspaceStore, type WorkspaceSnapshot } from "../../../../../packages/runtime/src/workspace-store.ts";
import { JsonFileAgentStore, type AgentCreateInput, type AgentUpdateInput } from "../../../../../packages/runtime/src/agent-store.ts";
import { JsonFileDeliverableStore } from "../../../../../packages/runtime/src/deliverable-store.ts";
import { JsonFileRunStore } from "../../../../../packages/runtime/src/file-store.ts";
import { SingleAgentRunCoordinator, evidenceFromDraft } from "../../../../../packages/runtime/src/coordinator.ts";
import { JsonFilePendingExecutionStore } from "../../../../../packages/runtime/src/pending-execution-store.ts";
import { systemClock } from "../../../../../packages/runtime/src/index.ts";
import { ContextPackageBuilder, recordContextConflict, unresolvedContextConflicts, type ContextPackageInput } from "../../../../../packages/runtime/src/context.ts";
import { JsonFileContextPackageStore, JsonFileEvidenceStore } from "../../../../../packages/runtime/src/domain-store.ts";
import { JsonFileArtifactStore, JsonFileVerificationStore } from "../../../../../packages/runtime/src/delivery-store.ts";
import { McpConnectorRegistry } from "../../../../../packages/connectors/src/mcp.ts";
import { checkTool, registerTool, toolBinding, type McpToolBinding } from "../../../../../packages/connectors/src/registered-tool.ts";
import { createQueuedRun, createQueuedSquadRun } from "../../../../../packages/runtime/src/index.ts";
import { JsonFileSquadRunStore, JsonFileSquadStore } from "../../../../../packages/runtime/src/squad-store.ts";
import { SquadRunCoordinator, type SquadAgentTask } from "../../../../../packages/runtime/src/squad-coordinator.ts";

export interface DesktopRunInput {
  issueId: string;
  question: string;
  targetPath: string;
}

export interface RunApprovalInput {
  runId: string;
  approverId?: string;
  reason?: string;
}

export interface LocalIssueCreateInput {
  projectId?: string;
  title: string;
  description: string;
  typeId: string;
  stageId?: string;
  agentId?: string;
  agentIds?: string[];
  squadId?: string;
  squadStrategy?: SquadExecutionStrategy;
  customFields?: Record<string, JsonValue>;
  parentIssueId?: string;
}

export interface LocalIssueUpdateInput {
  stageId?: string;
  title?: string;
  description?: string;
  customFields?: Record<string, JsonValue>;
  parentIssueId?: string | null;
  completionCriteria?: CompletionCriterion[];
}

export interface SquadRunCreateInput {
  issueId: string;
  strategy?: SquadExecutionStrategy;
  squadRunId?: string;
  parentRunId?: string;
  idempotencyKey?: string;
}

export interface SquadAgentRunInput {
  squadRunId: string;
  agentId: string;
  question: string;
  targetPath: string;
  actorId?: string;
}

export interface SolutionIssueInput {
  sourceIssueId: string;
  contextPackageId: string;
  title: string;
  projectId?: string;
}

/** A conflict exposed to the desktop boundary with its traceability intact. */
export interface IssueContextConflict {
  contextPackageId: string;
  issueId: string;
  contextPackageVersion: number;
  conflict: Contradiction;
  views: ConflictView[];
  reviews: NonNullable<ContextPackage["conflictReviews"]>;
  sourceContextPackageIds: string[];
  sourceIssueIds: string[];
  evidenceIds: string[];
}

/** Sources that can be opened from a conflict review entry. */
export interface ContextConflictSources {
  contextPackageId: string;
  conflictId: string;
  evidence: Evidence[];
  views: ConflictView[];
  sourceContextPackages: ContextPackage[];
}

export interface ContextConflictReviewInput {
  contextPackageId: string;
  conflictId: string;
  status: ConflictReviewStatus;
  reviewerId?: string;
  reviewedAt?: string;
  resolution?: string;
  selectedViewId?: string;
  confidenceAfter?: number;
  reason?: string;
  reviewId?: string;
}

export interface DailyRuntimeOptions {
  /** Supply a transport from the local Runtime or test harness. */
  reaTransport?: ReaTransport;
  /** Configure the controlled local REA CLI without changing the renderer. */
  reaCli?: ReaCliTransportOptions;
  /** Supply a fetch-compatible client for GitHub reads. */
  githubHttpClient?: GitHubHttpClient | GitHubFetch;
  /** Resolve a GitHub token at request time without persisting it. */
  githubTokenProvider?: GitHubTokenProvider | GitHubTokenResolver;
  githubBaseUrl?: string;
  githubMaxPages?: number;
}

export type GitHubTokenProviderKind = "safe-storage" | "injected" | "none";

export interface GitHubTokenProviderConfig {
  type?: GitHubTokenProviderKind;
  kind?: GitHubTokenProviderKind;
  id?: string;
}

export interface GitHubConnectionInput {
  repository: string;
  branch?: string;
  baseUrl?: string;
  /** A token is accepted by the main process and immediately encrypted. */
  token?: string;
  /** Use an injected provider when the caller already owns credential resolution. */
  tokenProvider?: GitHubTokenProviderConfig | GitHubTokenProvider | GitHubTokenResolver | GitHubTokenProviderKind;
}

export interface GitHubConnectionStatus {
  configured: boolean;
  repository?: string;
  branch?: string;
  baseUrl?: string;
  tokenProvider: {
    kind: GitHubTokenProviderKind;
    configured: boolean;
    id?: string;
  };
}

export interface GitHubReadRequest extends GitHubReadInput {
  repository?: string;
  issueId?: string;
  idempotencyKey?: string;
  actorId?: string;
  persistEvidence?: boolean;
}

export interface GitHubReadResult<TOutput = unknown> extends ConnectorCallResponse<TOutput> {
  evidenceDrafts: EvidenceDraft[];
  /** Evidence saved in the local Runtime when persistEvidence is enabled. */
  savedEvidence: Evidence[];
}

export interface GitHubResearchInput {
  issueId: string;
  question: string;
  repository: string;
  ref?: string;
}

export interface GitHubDeliveryInput {
  issueId: string;
  capability: "create_branch" | "create_pull_request" | "get_checks";
  repository: string;
  branch?: string;
  baseRef?: string;
  title?: string;
  body?: string;
  head?: string;
  base?: string;
  ref?: string;
  draft?: boolean;
  actorId?: string;
}

export interface SquadControlInput {
  squadRunId: string;
  question: string;
  targetPath: string;
  actorId?: string;
}

/** Settings accepted by the desktop REA CLI configuration screen. */
export interface ReaCliSettingsInput {
  command: string;
  args?: readonly string[];
  cwd?: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  env?: NodeJS.ProcessEnv;
}

/** Safe-to-render REA settings. Environment values are deliberately omitted. */
export interface ReaCliSettings {
  configured: boolean;
  command?: string;
  args: string[];
  cwd?: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  envKeys: string[];
}

export interface ReaHealthStatus {
  configured: boolean;
  ok: boolean;
  message?: string;
  checkedAt: string;
}

interface StoredGitHubConfig {
  version: 1;
  repository: string;
  branch?: string;
  baseUrl: string;
  tokenProvider: GitHubTokenProviderKind;
  providerId?: string;
  encryptedToken?: string;
}

interface StoredReaConfig {
  version: 1;
  command: string;
  args: string[];
  cwd?: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  encryptedEnv?: string;
}

export class DailyRuntimeService {
  private readonly githubConfigPath: string;
  private readonly reaConfigPath: string;
  private readonly workspaceConfigPath: string;
  private readonly runs: JsonFileRunStore;
  private readonly pendingExecutions: JsonFilePendingExecutionStore;
  private readonly squadRuns: JsonFileSquadRunStore;
  private readonly squads: JsonFileSquadStore;
  private readonly issues: JsonFileIssueStore;
  private readonly workspace: JsonFileWorkspaceStore;
  private readonly agents: JsonFileAgentStore;
  private readonly deliverables: JsonFileDeliverableStore;
  private readonly evidence: JsonFileEvidenceStore;
  private readonly artifacts: JsonFileArtifactStore;
  private readonly verifications: JsonFileVerificationStore;
  private readonly contextPackages: JsonFileContextPackageStore;
  private readonly audit: JsonFileAuditStore;
  private readonly contextBuilder: ContextPackageBuilder;
  private rea: ReaConnector;
  private github: GitHubReadOnlyConnector;
  private githubWrite: GitHubConnector;
  private readonly localFiles = new LocalFilesConnector();
  private readonly connectors: Map<string, ConnectorClient>;
  private readonly mcpRegistry = new McpConnectorRegistry();
  private readonly mcpPath: string;
  private mcpBindings: McpToolBinding[] = [];
  private readonly coordinator: SingleAgentRunCoordinator;
  private readonly squadCoordinator: SquadRunCoordinator;
  private workspaceRoot?: string;
  private selectedProjectId?: string;
  private reaCliConfig?: ReaCliTransportOptions;
  private readonly githubHttpClient: GitHubHttpClient | GitHubFetch;
  private githubInjectedTokenProvider?: GitHubTokenProvider | GitHubTokenResolver;
  private githubConfig?: StoredGitHubConfig;

  constructor(dataDirectory: string, options: DailyRuntimeOptions = {}) {
    mkdirSync(dataDirectory, { recursive: true });
    this.githubConfigPath = path.join(dataDirectory, "github-config.json");
    this.reaConfigPath = path.join(dataDirectory, "rea-config.json");
    this.workspaceConfigPath = path.join(dataDirectory, "workspace-config.json");
    this.runs = new JsonFileRunStore(path.join(dataDirectory, "runs.json"));
    this.pendingExecutions = new JsonFilePendingExecutionStore(path.join(dataDirectory, "pending-runs.json"));
    this.squadRuns = new JsonFileSquadRunStore(path.join(dataDirectory, "squad-runs.json"));
    this.squads = new JsonFileSquadStore(path.join(dataDirectory, "squads.json"));
    this.workspace = new JsonFileWorkspaceStore(path.join(dataDirectory, "workspace.json"), defaultWorkspace());
    this.issues = new JsonFileIssueStore(path.join(dataDirectory, "issues.json"), defaultIssues());
    this.agents = new JsonFileAgentStore(path.join(dataDirectory, "agents.json"), defaultAgents());
    this.deliverables = new JsonFileDeliverableStore(path.join(dataDirectory, "deliverables.json"));
    this.evidence = new JsonFileEvidenceStore(path.join(dataDirectory, "evidence.json"));
    this.artifacts = new JsonFileArtifactStore(path.join(dataDirectory, "artifacts.json"));
    this.verifications = new JsonFileVerificationStore(path.join(dataDirectory, "verifications.json"));
    this.contextPackages = new JsonFileContextPackageStore(path.join(dataDirectory, "context-packages.json"));
    this.audit = new JsonFileAuditStore(path.join(dataDirectory, "audit.json"));
    this.contextBuilder = new ContextPackageBuilder(this.contextPackages);
    this.githubHttpClient = options.githubHttpClient ?? ((input, init) => fetch(input, init));
    this.githubInjectedTokenProvider = options.githubTokenProvider;
    const storedReaCli = options.reaTransport ? undefined : options.reaCli ?? this.restoreReaCliConfig();
    this.reaCliConfig = storedReaCli;
    const reaTransport = options.reaTransport ?? (storedReaCli ? new ReaCliTransport(storedReaCli) : new MockReaTransport());
    this.rea = new ReaConnector(reaTransport);
    this.github = this.createGitHubConnector(options.githubBaseUrl, options.githubMaxPages);
    this.githubWrite = this.createGitHubWriteConnector(options.githubBaseUrl);
    this.connectors = new Map([["local-files", this.localFiles], ["rea", this.rea], ["github-readonly", this.github], ["github", this.githubWrite]]);
    this.mcpPath = path.join(dataDirectory, "mcp-tools.json");
    if (existsSync(this.mcpPath)) {
      const rows: McpToolBinding[] = JSON.parse(readFileSync(this.mcpPath, "utf8"));
      this.installMcpTools(rows.map(toolBinding));
    }
    this.coordinator = new SingleAgentRunCoordinator(this.runs, this.evidence, this.connectors, systemClock, this.pendingExecutions);
    this.squadCoordinator = new SquadRunCoordinator(this.runs, this.squadRuns, this.coordinator);
    this.restoreGitHubConfig();
    this.restoreWorkspaceConfig();
    for (const squad of this.squadRuns.list()) {
      if (squad.status === "cancelled" && squad.childRunIds.some(id => {
        const run = this.runs.get(id);
        return run && ["queued", "dispatched", "running", "awaiting_approval"].includes(run.status);
      }) && squad.childRunIds.every(id => this.coordinator.canCancel(id))) this.squadCoordinator.cancel(squad.id);
    }
    for (const run of this.runs.list()) {
      if (run.status === "completed" && run.approval.status === "approved" &&
          this.issues.get(run.issueId) && run.connectorCallIds.length) {
        this.finishDesktopRun(this.coordinator.result(run.id));
      }
    }
  }

  getReaCliSettings(): ReaCliSettings {
    const config = this.reaCliConfig;
    return {
      configured: Boolean(config),
      command: config?.command,
      args: [...(config?.args ?? [])],
      cwd: config?.cwd,
      timeoutMs: config?.timeoutMs,
      maxOutputBytes: config?.maxOutputBytes,
      envKeys: Object.keys(config?.env ?? {}).sort(),
    };
  }

  async configureReaCli(input: ReaCliSettingsInput): Promise<ReaCliSettings> {
    const normalized = normalizeReaCliSettings({ ...input, env: input.env ?? this.reaCliConfig?.env });
    // Construct before mutating the service so invalid transport options leave
    // the active connector and persisted configuration untouched.
    const transport = new ReaCliTransport(normalized);
    this.rea = new ReaConnector(transport);
    this.connectors.set("rea", this.rea);
    this.reaCliConfig = normalized;
    this.persistReaCliConfig(normalized);
    return this.getReaCliSettings();
  }

  async checkReaHealth(): Promise<ReaHealthStatus> {
    try {
      const result = await this.rea.health();
      return { configured: Boolean(this.reaCliConfig), ok: result.ok, message: result.message, checkedAt: new Date().toISOString() };
    } catch (error) {
      return { configured: Boolean(this.reaCliConfig), ok: false, message: sanitizeHealthError(error), checkedAt: new Date().toISOString() };
    }
  }

  getGitHubConnection(): GitHubConnectionStatus {
    const config = this.githubConfig;
    const provider = config?.tokenProvider ?? "none";
    return {
      configured: Boolean(config?.repository),
      repository: config?.repository,
      branch: config?.branch,
      baseUrl: config?.baseUrl,
      tokenProvider: {
        kind: provider,
        configured: provider === "none"
          ? true
          : provider === "safe-storage"
            ? Boolean(config?.encryptedToken && isGitHubSafeStorageAvailable())
            : Boolean(this.githubInjectedTokenProvider),
        id: config?.providerId,
      },
    };
  }

  getGitHubConnectionStatus(): GitHubConnectionStatus {
    return this.getGitHubConnection();
  }

  /** Save non-secret GitHub research settings and configure the read-only connector. */
  configureGitHub(input: GitHubConnectionInput): GitHubConnectionStatus {
    const repository = normalizeGitHubRepository(input.repository);
    const branch = normalizeGitHubBranch(input.branch);
    const baseUrl = normalizeGitHubBaseUrl(input.baseUrl ?? this.githubConfig?.baseUrl ?? "https://api.github.com");
    const provider = input.token !== undefined
      ? { kind: "safe-storage" as const }
      : normalizeGitHubProvider(input.tokenProvider, this.githubInjectedTokenProvider);
    const encryptedToken = input.token === undefined
      ? this.githubConfig?.encryptedToken
      : encryptGitHubToken(input.token);
    if (provider.kind === "safe-storage" && !isGitHubSafeStorageAvailable()) {
      throw new Error("GitHub token requires Electron safe storage or an injected token provider");
    }
    if (provider.kind === "safe-storage" && !encryptedToken) {
      throw new Error("GitHub safe-storage token is required");
    }
    if (provider.kind === "injected" && !this.githubInjectedTokenProvider && !isInjectedTokenProvider(input.tokenProvider)) {
      throw new Error("GitHub injected token provider is not configured");
    }
    if (isInjectedTokenProvider(input.tokenProvider)) this.githubInjectedTokenProvider = input.tokenProvider;
    const stored: StoredGitHubConfig = {
      version: 1,
      repository,
      branch,
      baseUrl,
      tokenProvider: provider.kind,
      providerId: provider.id,
      encryptedToken: provider.kind === "safe-storage" ? encryptedToken : undefined,
    };
    this.githubConfig = stored;
    this.github = this.createGitHubConnector(baseUrl);
    this.githubWrite = this.createGitHubWriteConnector(baseUrl);
    this.connectors.set("github-readonly", this.github);
    this.connectors.set("github", this.githubWrite);
    this.persistGitHubConfig(stored);
    return this.getGitHubConnection();
  }

  /** Alias retained for callers that use the connector terminology. */
  configureGitHubConnection(input: GitHubConnectionInput): GitHubConnectionStatus {
    return this.configureGitHub(input);
  }

  connectGitHub(input: GitHubConnectionInput): GitHubConnectionStatus {
    return this.configureGitHub(input);
  }

  async readGitHub<TOutput = unknown>(capability: string, input: GitHubReadRequest): Promise<GitHubReadResult<TOutput>>;
  async readGitHub<TOutput = unknown>(input: GitHubReadRequest & { capability: string }): Promise<GitHubReadResult<TOutput>>;
  async readGitHub<TOutput = unknown>(capabilityOrInput: string | (GitHubReadRequest & { capability: string }), requestInput?: GitHubReadRequest): Promise<GitHubReadResult<TOutput>> {
    const capability = typeof capabilityOrInput === "string" ? capabilityOrInput : capabilityOrInput.capability;
    const input = typeof capabilityOrInput === "string" ? requestInput ?? {} : capabilityOrInput;
    const config = this.githubConfig;
    const repository = input.repository ?? config?.repository;
    if (!repository) throw new Error("Configure a GitHub repository before reading research data");
    const normalizedRepository = normalizeGitHubRepository(repository);
    const ref = input.ref ?? config?.branch;
    const connectorInput: GitHubReadInput = { ...input, repository: normalizedRepository, ...(ref ? { ref } : {}) };
    const context = {
      workspaceId: this.workspace.get().workspace.id,
      issueId: input.issueId,
      actorId: input.actorId ?? "desktop-user",
      idempotencyKey: input.idempotencyKey ?? `github:${capability}:${randomUUID()}`,
    };
    const response = await this.github.call<GitHubReadInput, TOutput>({ capability, input: connectorInput, context });
    const evidenceDrafts = [...(response.evidence ?? [])];
    const evidence = input.persistEvidence === false
      ? []
      : evidenceDrafts.map((draft) => this.evidence.save(evidenceFromDraft(draft, context.idempotencyKey, context.actorId, systemClock)));
    return { ...response, evidenceDrafts, savedEvidence: evidence };
  }

  readGitHubFile(input: GitHubReadRequest): Promise<GitHubReadResult<Record<string, unknown>>> {
    return this.readGitHub<Record<string, unknown>>("read_file", input);
  }

  listGitHubIssues(input: GitHubReadRequest = {}): Promise<GitHubReadResult<{ repository: string; items: unknown[]; pages: number; truncated: boolean }>> {
    return this.readGitHub("list_issues", input);
  }

  listGitHubPullRequests(input: GitHubReadRequest = {}): Promise<GitHubReadResult<{ repository: string; items: unknown[]; pages: number; truncated: boolean }>> {
    return this.readGitHub("list_pull_requests", input);
  }

  listGitHubCommits(input: GitHubReadRequest = {}): Promise<GitHubReadResult<{ repository: string; items: unknown[]; pages: number; truncated: boolean }>> {
    return this.readGitHub("list_commits", input);
  }

  async startGitHubResearch(input: GitHubResearchInput) {
    const run = createQueuedRun({
      id: randomUUID(),
      issueId: input.issueId,
      agentId: "agent-investigator",
      idempotencyKey: `github-research:${input.issueId}:${Date.now()}`,
      trigger: { kind: "manual", actorId: "desktop-user" },
    });
    const result = await this.coordinator.execute({
      run,
      connectorId: "github-readonly",
      capability: "list_issues",
      input: { repository: input.repository, ref: input.ref, state: "all", question: input.question },
      context: {
        workspaceId: this.workspace.get().workspace.id,
        issueId: input.issueId,
        actorId: "desktop-user",
        idempotencyKey: run.idempotencyKey,
      },
      agentId: "agent-investigator",
    });
    const contextPackage = this.buildContextPackage({
      id: `context-${result.run.id}`,
      issueId: input.issueId,
      objective: input.question,
      evidence: result.evidence,
      createdBy: "agent-investigator",
      createdAt: new Date().toISOString(),
      runId: result.run.id,
    });
    const issue = this.issues.get(input.issueId);
    if (issue) {
      this.issues.update(input.issueId, {
        runIds: [...issue.runIds, result.run.id],
        outputContextPackageIds: [...issue.outputContextPackageIds, contextPackage.id],
      });
    }
    return { ...result, contextPackage };
  }

  async startGitHubDelivery(input: GitHubDeliveryInput) {
    const issue = this.issues.get(input.issueId);
    if (!issue) throw new Error(`Issue not found: ${input.issueId}`);
    const agentId = issue.agentId ?? "agent-investigator";
    const agent = this.agents.get(agentId);
    if (!agent) throw new Error(`Agent not found: ${agentId}`);
    const connectorInput = githubDeliveryInput(input);
    const run = createQueuedRun({
      id: randomUUID(),
      issueId: issue.id,
      agentId,
      idempotencyKey: `github-delivery:${issue.id}:${input.capability}:${Date.now()}`,
      inputContextDigest: this.inputContextDigest(issue),
      trigger: { kind: "manual", actorId: input.actorId ?? "desktop-user" },
    });
    const result = await this.coordinator.execute({
      run,
      connectorId: "github",
      capability: input.capability,
      input: connectorInput,
      context: {
        workspaceId: this.workspace.get().workspace.id,
        issueId: issue.id,
        actorId: input.actorId ?? "desktop-user",
        idempotencyKey: run.idempotencyKey,
        agent: toAgentExecutionContext(agent),
      },
      agentId,
    });
    this.issues.update(issue.id, { runIds: [...new Set([...issue.runIds, result.run.id])] });
    if (result.run.status !== "completed") return result;
    return { ...result, ...this.recordGitHubDelivery(result.run, input.capability, result.connectorCall.output, input.actorId ?? "desktop-user") };
  }

  listArtifacts(issueId?: string): readonly Artifact[] {
    return this.artifacts.list(issueId);
  }

  listVerifications(issueId?: string): readonly Verification[] {
    return this.verifications.list(issueId);
  }

  private recordGitHubDelivery(run: Run, capability: GitHubDeliveryInput["capability"], output: JsonValue | undefined, actorId: string) {
    const issue = this.issues.get(run.issueId);
    if (!issue) throw new Error(`Issue not found: ${run.issueId}`);
    const outputRecord = output && typeof output === "object" && !Array.isArray(output) ? output as Record<string, JsonValue> : {};
    const artifact: Artifact = {
      id: `artifact-${run.id}`,
      kind: capability === "create_branch" ? "branch" : capability === "create_pull_request" ? "pull_request" : "report",
      name: capability === "create_branch" ? String(outputRecord.name ?? "GitHub branch") : capability === "create_pull_request" ? `Pull Request #${String(outputRecord.number ?? "")}`.trim() : "GitHub Checks",
      uri: typeof outputRecord.url === "string" ? outputRecord.url : undefined,
      sourceRunId: run.id,
      sourceIssueId: issue.id,
      metadata: outputRecord,
      createdAt: new Date().toISOString(),
    };
    const savedArtifact = this.artifacts.create(artifact);
    this.issues.update(issue.id, { artifactIds: [...new Set([...issue.artifactIds, savedArtifact.id])] });
    this.audit.append({ id: `audit-artifact-created-${savedArtifact.id}`, action: "artifact.created", entityType: "artifact", entityId: savedArtifact.id, issueId: issue.id, actorId: actorId, occurredAt: savedArtifact.createdAt, details: { capability, runId: run.id, ...(run.inputContextDigest && { contextDigest: run.inputContextDigest }) } });
    let verification: Verification | undefined;
    if (capability === "get_checks") {
      const status = outputRecord.conclusion === "success" || outputRecord.status === "completed" ? "passed" : outputRecord.conclusion === "failure" ? "failed" : "inconclusive";
      verification = this.verifications.create({ id: `verification-${run.id}`, artifactId: savedArtifact.id, issueId: issue.id, kind: "test", status, summary: `GitHub Checks result is ${status}.`, evidenceIds: run.outputEvidenceIds, createdAt: savedArtifact.createdAt, completedAt: status === "inconclusive" ? undefined : savedArtifact.createdAt });
      this.audit.append({ id: `audit-verification-created-${verification.id}`, action: "verification.created", entityType: "verification", entityId: verification.id, issueId: issue.id, actorId, occurredAt: verification.createdAt, details: { artifactId: savedArtifact.id, runId: run.id, status } });
    }
    return { artifact: savedArtifact, verification };
  }

  getWorkspace() {
    return { ...this.workspace.get(), workspaceRoot: this.workspaceRoot, selectedProjectId: this.selectedProjectId };
  }

  listMcpTools() { return structuredClone(this.mcpBindings); }

  async addMcpTool(input: Pick<McpToolBinding, "name" | "url" | "tool" | "args">) {
    const binding = toolBinding({ ...input, id: "mcp:" + randomUUID(), enabled: true });
    await checkTool(binding);
    if (this.mcpBindings.length >= 64) throw Error("最多配置 64 项 MCP 工具");
    this.saveMcpTools([...this.mcpBindings, binding]);
    return this.listMcpTools();
  }

  toggleMcpTool(id: string, enabled: boolean) {
    if (typeof enabled !== "boolean" || !this.mcpBindings.some((b) => b.id === id)) throw Error("MCP 工具配置无效");
    this.saveMcpTools(this.mcpBindings.map((b) => b.id === id ? { ...b, enabled } : b));
    return this.listMcpTools();
  }

  private saveMcpTools(rows: McpToolBinding[]) {
    writeFileSync(this.mcpPath + ".tmp", JSON.stringify(rows), { mode: 0o600 });
    renameSync(this.mcpPath + ".tmp", this.mcpPath);
    this.installMcpTools(rows);
  }

  private installMcpTools(rows: McpToolBinding[]) {
    for (const old of this.mcpBindings) {
      this.connectors.delete(old.id);
      this.mcpRegistry.unregister(old.id);
    }
    this.mcpBindings = rows;
    for (const binding of rows.filter((b) => b.enabled)) {
      registerTool(this.mcpRegistry, binding, () => this.mcpBindings.find((b) => b.id === binding.id));
      this.connectors.set(binding.id, this.mcpRegistry.get(binding.id)!);
    }
  }

  private agentRoute(agent: Agent) {
    const bindingId = agent.connectorIds.find((id) => id.startsWith("mcp:"));
    if (bindingId) {
      const binding = this.mcpBindings.find((b) => b.id === bindingId);
      if (!binding?.enabled) throw Error("MCP 工具已停用或移除");
      return { connectorId: bindingId, capability: binding.tool, args: binding.args };
    }
    const connectorId = agent.connectorIds.find((id) => this.connectors.has(id)) ?? "local-files";
    return { connectorId, capability: connectorId === "rea" ? "analyze" : "inspect" };
  }

  async listConnectorStatuses() {
    const entries = await Promise.all([...this.connectors.entries()].map(async ([id, connector]) => {
      const definition = connector.describe();
      const health = await connector.health();
      return { id, name: definition.name, kind: definition.kind, capabilities: definition.capabilities.map((capability) => ({ name: capability.name, access: capability.access, requiresApproval: capability.requiresApproval })), ok: health.ok, message: health.message };
    }));
    return entries;
  }

  listIssueTypes(projectId?: string) {
    return this.workspace.listIssueTypes(projectId ?? this.workspace.get().projects[0]?.id);
  }

  listAgents(): readonly Agent[] {
    return this.agents.list();
  }

  createAgent(input: AgentCreateInput): Agent {
    return this.agents.create(input);
  }

  updateAgent(id: string, patch: AgentUpdateInput): Agent {
    return this.agents.update(id, patch);
  }

  assignIssueAgents(issueId: string, agentIds: string[], strategy?: "sequential" | "parallel") {
    const issue = this.issues.get(issueId);
    if (!issue) throw new Error(`Issue not found: ${issueId}`);
    const normalizedAgentIds = [...new Set(agentIds.map((agentId) => agentId.trim()).filter(Boolean))];
    if (normalizedAgentIds.length === 0) throw new Error("Issue must have at least one Agent assignment");
    for (const agentId of normalizedAgentIds) {
      if (!this.agents.get(agentId)) throw new Error(`Agent not found: ${agentId}`);
    }
    return this.issues.update(issueId, {
      agentId: normalizedAgentIds[0],
      agentIds: normalizedAgentIds,
      customFields: {
        ...issue.customFields,
        ...(strategy ? { squadStrategy: strategy } : {}),
      },
    });
  }

  createIssueType(input: string | { name: string; projectId?: string; description?: string; fieldDefinitions?: IssueFieldDefinition[]; completionCriteria?: CompletionCriterion[] }, projectId?: string) {
    const workspace = this.workspace.get();
    const definition = typeof input === "string" ? { name: input } : input;
    const trimmedName = definition.name.trim();
    const project = workspace.projects.find((item) => item.id === (projectId ?? (typeof input === "string" ? undefined : input.projectId))) ?? workspace.projects[0];
    if (!project) throw new Error("A Daily project is required before creating an Issue Type");
    if (!trimmedName) throw new Error("Issue Type name is required");
    return this.workspace.createIssueType({ projectId: project.id, name: trimmedName, description: definition.description, fieldDefinitions: definition.fieldDefinitions, completionCriteria: definition.completionCriteria });
  }

  setWorkspaceRoot(root: string): string {
    const resolved = path.resolve(root);
    if (!existsSync(resolved) || !lstatSync(resolved).isDirectory()) throw new Error("Workspace path must be a folder");
    this.workspaceRoot = resolved;
    this.persistWorkspaceConfig();
    return resolved;
  }

  setProject(projectId: string) {
    const project = this.workspace.get().projects.find((item) => item.id === projectId);
    if (!project) throw new Error(`Project not found: ${projectId}`);
    this.selectedProjectId = project.id;
    this.persistWorkspaceConfig();
    return this.getWorkspace();
  }

  private inputContextDigest(issue: Issue | undefined): string | undefined {
    return issue?.inputContextPackageIds.map((id) => this.contextPackages.get(id)?.digest)
      .find((digest): digest is string => Boolean(digest));
  }

  async startRun(input: DesktopRunInput) {
    const targetPath = resolveAuthorizedTargetPath(input.targetPath, this.workspaceRoot);
    const issue = this.issues.get(input.issueId);
    const agentId = issue?.agentId ?? "agent-investigator";
    const agent = this.agents.get(agentId);
    if (!agent) throw new Error(`Agent not found: ${agentId}`);
    const agentContext = toAgentExecutionContext(agent);
    const { connectorId, capability, args } = this.agentRoute(agent);
    const run = createQueuedRun({
      id: randomUUID(),
      issueId: input.issueId,
      agentId,
      idempotencyKey: `${input.issueId}:${connectorId}:${randomUUID()}`,
      inputContextDigest: this.inputContextDigest(issue),
      trigger: { kind: "manual", actorId: "desktop-user" },
    });
    const result = await this.coordinator.execute({
      run,
      connectorId,
      capability,
      input: args ?? { targetPath, question: input.question, agent: agentContext },
      context: {
        workspaceId: this.workspace.get().workspace.id,
        issueId: input.issueId,
        actorId: "desktop-user",
        idempotencyKey: run.idempotencyKey,
        agent: agentContext,
      },
      agentId,
    });
    const localIssue = this.issues.get(input.issueId);
    if (result.run.status === "awaiting_approval") {
      if (localIssue && !localIssue.runIds.includes(result.run.id)) this.issues.update(input.issueId, { runIds: [...localIssue.runIds, result.run.id] });
      return { ...result, contextPackage: undefined };
    }
    const contextPackage = this.buildContextPackage({
      id: `context-${result.run.id}`,
      issueId: input.issueId,
      objective: input.question,
      evidence: result.evidence,
      createdBy: agentId,
      createdAt: new Date().toISOString(),
      runId: result.run.id,
    });
    if (localIssue) {
      this.issues.update(input.issueId, {
        runIds: [...localIssue.runIds, result.run.id],
        outputContextPackageIds: [...localIssue.outputContextPackageIds, contextPackage.id],
      });
    }
    return { ...result, contextPackage };
  }

  async approveRun(input: RunApprovalInput) {
    const run = this.runs.get(input.runId);
    if (!run) throw new Error(`Run not found: ${input.runId}`);
    if (run.status !== "completed") this.checkSquadActive(run);
    if (run.status === "completed" && run.approval.status === "approved") {
      return this.finishDesktopRun(this.coordinator.result(run.id));
    }
    try {
      const result = await this.coordinator.approveAndResume(run.id, {
        approverId: input.approverId?.trim() || "desktop-user", reason: input.reason,
      });
      return this.finishDesktopRun(result);
    } finally {
      if (run.squadRunId) this.summarizeSquadRun(run.squadRunId);
    }
  }

  private checkSquadActive(run: Run) {
    if (run.squadRunId && this.squadRuns.get(run.squadRunId)?.status === "cancelled") {
      throw new Error("Squad 已取消，子 Run is not awaiting approval");
    }
  }

  async resumeRun(runId: string) {
    const run = this.runs.get(runId);
    if (run && run.status !== "completed") this.checkSquadActive(run);
    const result = await this.coordinator.resume(runId);
    return this.finishDesktopRun(result);
  }

  getRunAudit(runId: string) {
    return {
      calls: this.runs.listConnectorCalls(runId),
      events: this.runs.events().filter(event => event.entityId === runId)
        .map(({ type, eventId }) => ({ type, eventId })),
      canCancel: this.coordinator.canCancel(runId),
    };
  }

  private finishDesktopRun(result: Awaited<ReturnType<SingleAgentRunCoordinator["resume"]>>) {
    const { run, connectorCall } = result;
    if (run.squadRunId) {
      const squad = this.squadRuns.get(run.squadRunId);
      if (squad?.status === "failed" && run.status !== "failed" && run.status !== "cancelled") {
        this.squadRuns.transition(squad.id, "queued");
        this.squadRuns.transition(squad.id, "running");
      }
      const summary = this.summarizeSquadRun(run.squadRunId);
      return { ...summary, ...result };
    }
    if (run.status !== "completed") return { ...result, contextPackage: undefined };
    if (connectorCall.connectorId === "github") {
      return { ...result, ...this.recordGitHubDelivery(run, connectorCall.capability as GitHubDeliveryInput["capability"],
        connectorCall.output, run.approval.approverId || "desktop-user") };
    }
    const issue = this.issues.get(run.issueId);
    if (!issue) throw new Error(`Issue not found: ${run.issueId}`);
    const id = `context-${run.id}`;
    const contextPackage = this.contextPackages.get(id) ?? this.buildContextPackage({
      id, issueId: issue.id, objective: issue.description ?? issue.title, evidence: result.evidence,
      createdBy: run.agentId ?? issue.agentId ?? "agent-investigator", createdAt: new Date().toISOString(), runId: run.id,
    });
    if (!issue.runIds.includes(run.id) || !issue.outputContextPackageIds.includes(contextPackage.id)) {
      this.issues.update(issue.id, {
        runIds: [...new Set([...issue.runIds, run.id])],
        outputContextPackageIds: [...new Set([...issue.outputContextPackageIds, contextPackage.id])],
      });
    }
    return { ...result, contextPackage };
  }

  /** Create a local Squad Run from the Issue's multi-agent assignment. */
  createSquadRun(input: SquadRunCreateInput): SquadRun {
    const issue = this.issues.get(input.issueId);
    if (!issue) throw new Error(`Issue not found: ${input.issueId}`);
    const configuredSquad = issue.squadId ? this.squads.get(issue.squadId) : undefined;
    const agentIds = configuredSquad?.members.map((member) => member.agentId)
      ?? (issue.agentIds?.length ? [...issue.agentIds] : issue.agentId ? [issue.agentId] : []);
    if (agentIds.length === 0) throw new Error(`Issue has no Agent assignments: ${input.issueId}`);
    for (const agentId of agentIds) {
      if (!this.agents.get(agentId)) throw new Error(`Agent not found: ${agentId}`);
    }
    const configuredStrategy = issue.customFields.squadStrategy;
    const strategy = input.strategy ?? configuredSquad?.strategy
      ?? (configuredStrategy === "sequential" || configuredStrategy === "parallel" ? configuredStrategy : "parallel");
    const id = input.squadRunId?.trim() || `squad-run-${randomUUID()}`;
    const squadRun = createQueuedSquadRun({
      id,
      issueId: issue.id,
      squadId: issue.squadId,
      parentRunId: input.parentRunId,
      strategy,
      idempotencyKey: input.idempotencyKey?.trim() || id,
    });
    return this.squadRuns.create({ ...squadRun, inputAgentIds: agentIds });
  }

  /** Execute one child Agent Run from an existing local Squad Run. */
  async executeSquadAgent(input: SquadAgentRunInput) {
    const squadRun = this.squadRuns.get(input.squadRunId);
    if (!squadRun) throw new Error(`Squad Run not found: ${input.squadRunId}`);
    const issue = this.issues.get(squadRun.issueId);
    if (!issue) throw new Error(`Issue not found: ${squadRun.issueId}`);
    const configuredSquad = squadRun.squadId ? this.squads.get(squadRun.squadId) : undefined;
    const agentIds = configuredSquad?.members.map((member) => member.agentId)
      ?? (issue.agentIds?.length ? issue.agentIds : issue.agentId ? [issue.agentId] : []);
    const configuredOrder = configuredSquad?.members.find((member) => member.agentId === input.agentId)?.order;
    const order = configuredOrder ?? agentIds.indexOf(input.agentId);
    if (order < 0) throw new Error(`Agent ${input.agentId} is not assigned to Issue ${issue.id}`);
    const agent = this.agents.get(input.agentId);
    if (!agent) throw new Error(`Agent not found: ${input.agentId}`);
    const role = configuredSquad?.members.find((member) => member.agentId === input.agentId)?.role ?? agent.name;
    const targetPath = resolveAuthorizedTargetPath(input.targetPath || "workspace://current-project", this.workspaceRoot);
    const { connectorId, capability, args } = this.agentRoute(agent);
    const agentContext = toAgentExecutionContext(agent);
    const inputContextDigest = this.inputContextDigest(issue);
    const assignment: SquadAgentTask = {
      agentId: input.agentId,
      role,
      order,
      connectorId,
      capability,
      input: args ?? { targetPath, question: input.question, agent: agentContext },
      context: {
        workspaceId: this.workspace.get().workspace.id,
        issueId: issue.id,
        actorId: input.actorId ?? "desktop-user",
        idempotencyKey: `${squadRun.id}:${input.agentId}:${order}`,
        agent: agentContext,
      },
      inputContextDigest,
    };
    const result = await this.squadCoordinator.executeAgent({ squadRun, assignment });
    const localIssue = this.issues.get(issue.id);
    if (localIssue && !localIssue.runIds.includes(result.run.id)) {
      this.issues.update(issue.id, { runIds: [...localIssue.runIds, result.run.id] });
    }
    return { ...result, squadRun: this.squadRuns.get(squadRun.id)! };
  }

  /** Gather child evidence, close the Squad Run when all assigned Agents finish, and create a Context Package. */
  summarizeSquadRun(squadRunId: string) {
    const squadRun = this.squadRuns.get(squadRunId);
    if (!squadRun) throw new Error(`Squad Run not found: ${squadRunId}`);
    const issue = this.issues.get(squadRun.issueId);
    if (!issue) throw new Error(`Issue not found: ${squadRun.issueId}`);
    const configuredSquad = squadRun.squadId ? this.squads.get(squadRun.squadId) : undefined;
    const expectedCount = squadRun.inputAgentIds?.length ?? configuredSquad?.members.length ?? issue.agentIds?.length ?? (issue.agentId ? 1 : 0);
    const result = this.squadCoordinator.summarize(squadRunId, expectedCount);
    if (result.squadRun.status !== "completed") return { ...result, contextPackage: undefined };
    const evidence = result.summaryOutputEvidenceIds
      .map((id) => this.evidence.get(id))
      .filter((item): item is Evidence => Boolean(item));
    const contextId = `context-${squadRunId}`;
    const contextPackage = this.contextPackages.get(contextId) ?? this.buildContextPackage({
      id: contextId,
      evidenceRuns: result.childRuns,
      issueId: issue.id,
      objective: issue.description ?? issue.title,
      evidence,
      createdBy: issue.agentIds?.[0] ?? issue.agentId ?? "daily-runtime",
      createdAt: new Date().toISOString(),
    });
    const currentIssue = this.issues.get(issue.id);
    if (currentIssue && !currentIssue.outputContextPackageIds.includes(contextPackage.id)) {
      this.issues.update(issue.id, { outputContextPackageIds: [...currentIssue.outputContextPackageIds, contextPackage.id] });
    }
    return { ...result, contextPackage };
  }

  getSquadRun(squadRunId: string) {
    return this.squadRuns.get(squadRunId);
  }

  getLatestSquadStatus(issueId: string) {
    const latest = this.squadRuns.list().filter(run => run.issueId === issueId).at(-1);
    return latest ? this.getSquadStatus(latest.id) : undefined;
  }

  getSquadStatus(squadRunId: string) {
    const squadRun = this.squadRuns.get(squadRunId);
    if (!squadRun) return undefined;
    return {
      squadRun,
      childRuns: squadRun.childRunIds.map((id) => this.runs.get(id)).filter((run): run is NonNullable<typeof run> => Boolean(run)),
      summaryOutputEvidenceIds: [...squadRun.summaryOutputEvidenceIds],
    };
  }

  async resumeSquadRun(input: SquadControlInput) {
    const squadRun = this.squadRuns.get(input.squadRunId);
    if (!squadRun) throw new Error(`Squad Run not found: ${input.squadRunId}`);
    const result = await this.squadCoordinator.resume({ squadRun, assignments: this.buildSquadAssignments(squadRun, input) });
    return this.withSquadContext(result);
  }

  async retrySquadRun(input: SquadControlInput) {
    const squadRun = this.squadRuns.get(input.squadRunId);
    if (!squadRun) throw new Error(`Squad Run not found: ${input.squadRunId}`);
    const result = await this.squadCoordinator.retry({ squadRun, assignments: this.buildSquadAssignments(squadRun, input) });
    return this.withSquadContext(result);
  }

  cancelSquadRun(squadRunId: string, reason?: string) {
    return this.squadCoordinator.cancel(squadRunId, reason);
  }

  private buildSquadAssignments(squadRun: SquadRun, input: SquadControlInput): SquadAgentTask[] {
    const issue = this.issues.get(squadRun.issueId);
    if (!issue) throw new Error(`Issue not found: ${squadRun.issueId}`);
    const configuredSquad = squadRun.squadId ? this.squads.get(squadRun.squadId) : undefined;
    const agentIds = configuredSquad?.members.map((member) => member.agentId)
      ?? (issue.agentIds?.length ? issue.agentIds : issue.agentId ? [issue.agentId] : []);
    const children = squadRun.childRunIds.map(id => this.runs.get(id)).filter((run): run is Run => Boolean(run));
    const fixed = new Map(children.filter(run => run.agentId).map(run => [run.agentId!, run]));
    const plannedAgents = squadRun.inputAgentIds ?? agentIds;
    if (plannedAgents.length === 0) throw new Error(`Issue has no Agent assignments: ${issue.id}`);
    return plannedAgents.map((agentId, order) => {
      const child = fixed.get(agentId);
      const staged = child && this.pendingExecutions.get(child.id);
      if (child && staged) {
        return { ...staged, agentId, runId: child.id, role: child.role ?? agentId,
          order: child.sequence ?? order, inputContextDigest: child.inputContextDigest };
      }
      if (child?.status === "completed") {
        // Completed children carry their own lineage and are never dispatched again.
        const call = this.runs.listConnectorCalls(child.id).at(-1);
        if (call) return { agentId, runId: child.id, role: child.role ?? agentId, order: child.sequence ?? order,
          connectorId: call.connectorId, capability: call.capability, input: null, inputContextDigest: child.inputContextDigest,
          context: { workspaceId: this.workspace.get().workspace.id, issueId: issue.id, actorId: "desktop-user",
            idempotencyKey: child.idempotencyKey } };
      }
      const agent = this.agents.get(agentId);
      if (!agent) throw new Error(`Agent not found: ${agentId}`);
      const member = configuredSquad?.members.find((item) => item.agentId === agentId);
      const { connectorId, capability, args } = this.agentRoute(agent);
      const agentContext = toAgentExecutionContext(agent);
      return {
        agentId,
        runId: child?.id,
        role: child?.role ?? member?.role ?? agent.name,
        order: child?.sequence ?? member?.order ?? order,
        inputContextDigest: child ? child.inputContextDigest : this.inputContextDigest(issue),
        connectorId,
        capability,
        input: args ?? { targetPath: resolveAuthorizedTargetPath(input.targetPath || "workspace://current-project", this.workspaceRoot), question: input.question, agent: agentContext },
        context: {
          workspaceId: this.workspace.get().workspace.id,
          issueId: issue.id,
          actorId: input.actorId ?? "desktop-user",
          idempotencyKey: `${squadRun.id}:${agentId}:${member?.order ?? order}`,
          agent: agentContext,
        },
      };
    });
  }

  private withSquadContext(result: Awaited<ReturnType<SquadRunCoordinator["resume"]>>) {
    const current = this.squadRuns.get(result.squadRun.id);
    if (!current || !["completed", "failed"].includes(current.status)) return result;
    const summary = this.summarizeSquadRun(current.id);
    return { ...result, ...summary };
  }

  getRun(runId: string) {
    return this.runs.get(runId);
  }

  cancelRun(runId: string, reason?: string) {
    const run = this.coordinator.cancel(runId, reason);
    if (run.squadRunId) this.summarizeSquadRun(run.squadRunId);
    return run;
  }

  async retryRun(runId: string, reason?: string) {
    const pending = this.pendingExecutions.get(runId);
    if (!pending) throw new Error(`Pending execution not found for Run: ${runId}`);
    const current = this.runs.get(runId);
    if (!current || current.error?.retryable === false || current.approval.status === "rejected") {
      throw new Error("此 Run 不能重试，请查看审批记录或核对写入结果。");
    }
    this.checkSquadActive(current);
    const run = this.runs.retry(runId, reason);
    return this.finishDesktopRun(await this.coordinator.execute(this.coordinator.staged({
      run, connectorId: pending.connectorId, capability: pending.capability,
      input: pending.input, context: pending.context, agentId: pending.agentId,
    })));
  }

  private buildContextPackage(input: ContextPackageInput) {
    const saved = this.contextBuilder.build(input);
    this.audit.append({
      id: `audit-context-created-${saved.id}`, action: "context.created", entityType: "context_package",
      entityId: saved.id, issueId: input.issueId, actorId: input.createdBy, occurredAt: input.createdAt,
      details: { contextVersion: saved.version, contextDigest: saved.digest, evidenceIds: saved.evidenceRefs,
        workspaceId: this.workspace.get().workspace.id,
        runIds: [...new Set((saved.conclusionSources ?? []).flatMap((source) => source.runId ? [source.runId] : []))] },
    });
    return saved;
  }

  getContextPackage(contextPackageId: string) {
    const context = this.contextPackages.get(contextPackageId);
    return context && { ...context, blockingConflictIds: unresolvedContextConflicts(context) };
  }

  recordContextConflict(input: { contextPackageId: string; statement: string; findingIds: string[] }) {
    const context = this.contextPackages.get(input.contextPackageId);
    if (!context) throw new Error("上下文不存在");
    const conflictId = `conflict-${randomUUID()}`;
    const saved = this.contextPackages.save(recordContextConflict(context, { ...input, id: conflictId }));
    this.audit.append({
      id: `audit-${conflictId}`, action: "context.conflict.recorded", entityType: "context_package",
      entityId: context.id, issueId: context.sourceIssueIds[0], actorId: "desktop-user",
      occurredAt: new Date().toISOString(), details: { conflictId, findingIds: input.findingIds },
    });
    return saved;
  }

  /** Lists every open or previously reviewed conflict linked to an Issue. */
  listIssueConflicts(issueId: string): readonly IssueContextConflict[] {
    const issue = this.issues.get(issueId);
    const linkedPackageIds = new Set<string>([
      ...(issue?.inputContextPackageIds ?? []),
      ...(issue?.outputContextPackageIds ?? []),
    ]);
    return this.contextPackages.list()
      .filter((contextPackage) => linkedPackageIds.has(contextPackage.id) || contextPackage.sourceIssueIds?.includes(issueId))
      .flatMap((contextPackage) => {
        const contradictions = contextPackage.contradictions ?? [];
        const allViews = contextPackage.conflictingViews ?? [];
        const conflictIds = [...new Set([
          ...contradictions.map((conflict) => conflict.id),
          ...allViews.map((view) => view.conflictId),
        ])];
        return conflictIds.map((conflictId) => {
          const contradiction = contradictions.find((item) => item.id === conflictId);
          const views = allViews
          .filter((view) => view.conflictId === conflictId)
          .map((view) => ({ ...view, evidenceIds: [...view.evidenceIds] }));
        const evidenceIds = [...new Set([
          ...(contradiction?.evidenceIds ?? []),
          ...views.flatMap((view) => view.evidenceIds),
        ])];
        const reviews = (contextPackage.conflictReviews ?? []).filter((review) => review.conflictId === conflictId);
        const conflict: Contradiction = contradiction
          ? {
            ...contradiction,
            evidenceIds: [...contradiction.evidenceIds],
            viewIds: contradiction.viewIds ? [...contradiction.viewIds] : undefined,
          }
          : {
            id: conflictId,
            statement: views[0]?.statement ?? "",
            evidenceIds,
            status: "open",
            reviewStatus: reviews.at(-1)?.status,
            resolution: reviews.at(-1)?.resolution,
            viewIds: views.map((view) => view.id),
          };
        return {
          contextPackageId: contextPackage.id,
          issueId,
          contextPackageVersion: contextPackage.version,
          conflict,
          views,
          reviews,
          sourceContextPackageIds: [...(contextPackage.sourceContextPackageIds ?? [])],
          sourceIssueIds: [...(contextPackage.sourceIssueIds ?? [])],
          evidenceIds,
        };
        });
      });
  }

  /** Returns the evidence and source packages behind one conflict. */
  getContextConflictSources(contextPackageId: string, conflictId: string): ContextConflictSources {
    const contextPackage = this.contextPackages.get(contextPackageId);
    if (!contextPackage) throw new Error(`Context Package not found: ${contextPackageId}`);
    const conflict = (contextPackage.contradictions ?? []).find((item) => item.id === conflictId);
    const views = (contextPackage.conflictingViews ?? []).filter((view) => view.conflictId === conflictId);
    if (!conflict && views.length === 0) throw new Error(`Context conflict not found: ${conflictId}`);
    const evidenceIds = new Set([
      ...(conflict?.evidenceIds ?? []),
      ...views.flatMap((view) => view.evidenceIds),
    ]);
    const sourceContextPackageIds = new Set(contextPackage.sourceContextPackageIds ?? []);
    return {
      contextPackageId,
      conflictId,
      evidence: this.evidence.list().filter((item) => evidenceIds.has(item.id)),
      views: views.map((view) => ({ ...view, evidenceIds: [...view.evidenceIds] })),
      sourceContextPackages: this.contextPackages.list()
        .filter((item) => sourceContextPackageIds.has(item.id))
        .map((item) => ({ ...item, sourceIssueIds: [...(item.sourceIssueIds ?? [])] })),
    };
  }

  /** Applies a human conflict decision through the durable runtime review path. */
  reviewContextConflict(input: ContextConflictReviewInput) {
    return this.contextPackages.reviewConflict({
      contextPackageId: input.contextPackageId,
      conflictId: input.conflictId,
      status: input.status,
      reviewerId: input.reviewerId ?? "desktop-user",
      reviewedAt: input.reviewedAt ?? new Date().toISOString(),
      resolution: input.resolution,
      selectedViewId: input.selectedViewId,
      confidenceAfter: input.confidenceAfter,
      reason: input.reason,
      reviewId: input.reviewId,
    }, this.audit);
  }

  // Keep concise aliases for integrations that expose conflicts as a first-class resource.
  listContextConflicts(issueId: string): readonly IssueContextConflict[] {
    return this.listIssueConflicts(issueId);
  }

  listIssueContextConflicts(issueId: string): readonly IssueContextConflict[] {
    return this.listIssueConflicts(issueId);
  }

  getConflictSources(contextPackageId: string, conflictId: string): ContextConflictSources {
    return this.getContextConflictSources(contextPackageId, conflictId);
  }

  reviewConflict(input: ContextConflictReviewInput) {
    return this.reviewContextConflict(input);
  }

  listAuditRecords(entityId?: string): readonly AuditRecord[] {
    return this.audit.list(entityId);
  }

  reviewEvidence(evidenceId: string, status: Extract<EvidenceStatus, "reviewed" | "approved" | "superseded" | "archived">, reviewerId = "desktop-user", reason?: string): Evidence {
    const evidence = this.evidence.review(evidenceId, status, reviewerId);
    this.audit.append({
      id: `audit-evidence-${randomUUID()}`,
      action: "evidence.reviewed",
      entityType: "evidence",
      entityId: evidence.id,
      actorId: reviewerId,
      occurredAt: new Date().toISOString(),
      details: { status, ...(reason ? { reason } : {}) },
    });
    return evidence;
  }

  reviewContextPackage(contextPackageId: string, status: "in_review" | "approved" | "superseded", reviewerId = "desktop-user", reason?: string) {
    const contextPackage = this.contextPackages.get(contextPackageId);
    if (!contextPackage) throw new Error(`Context Package not found: ${contextPackageId}`);
    if (!["in_review", "approved", "superseded"].includes(status)) throw new Error("无效的上下文审核状态");
    const blockingConflicts = unresolvedContextConflicts(contextPackage);
    if (status === "approved" && blockingConflicts.length) throw new Error("请先处理全部上下文冲突");
    if (contextPackage.status === "superseded" || contextPackage.status === "archived" ||
        (contextPackage.status === "approved" && status === "in_review" && !blockingConflicts.length))
      throw new Error("此上下文的审核已锁定");
    if (contextPackage.status === status) return contextPackage;
    const reviewed = this.contextPackages.update(contextPackageId, { status, reviewedBy: reviewerId, freshness: status === "approved" ? "current" : contextPackage.freshness });
    this.audit.append({
      id: `audit-context-${randomUUID()}`,
      action: "context.reviewed",
      entityType: "context_package",
      entityId: contextPackageId,
      issueId: contextPackage.sourceIssueIds[0],
      actorId: reviewerId,
      occurredAt: new Date().toISOString(),
      details: { status, contextVersion: reviewed.version, contextDigest: reviewed.digest,
        evidenceIds: reviewed.evidenceRefs, ...(reason ? { reason } : {}) },
    });
    return reviewed;
  }

  createMarkdownDeliverable(issueId: string, contextPackageId: string, title: string): Deliverable {
    const contextPackage = this.contextPackages.get(contextPackageId);
    if (!contextPackage) throw new Error(`Context Package not found: ${contextPackageId}`);
    if (contextPackage.status !== "approved") throw new Error("Approve the Context Package before generating a Deliverable");
    if (unresolvedContextConflicts(contextPackage).length) throw new Error("请先处理全部上下文冲突");
    const issue = this.issues.get(issueId);
    if (!issue) throw new Error(`Issue not found: ${issueId}`);
    if (!issue.inputContextPackageIds.includes(contextPackage.id) && !contextPackage.sourceIssueIds.includes(issueId))
      throw new Error("此上下文与目标 Issue 无关");
    const content = renderMarkdownDeliverable(title, contextPackage, issue);
    const now = new Date().toISOString();
    const deliverable = this.deliverables.save({
      id: `deliverable-${randomUUID()}`,
      issueId,
      title,
      format: "markdown",
      content,
      sourceContextPackageIds: [contextPackage.id],
      status: "draft",
      createdAt: now,
      updatedAt: now,
    });
    this.audit.append({
      id: `audit-deliverable-${deliverable.id}`,
      action: "deliverable.created",
      entityType: "deliverable",
      entityId: deliverable.id,
      issueId,
      actorId: "desktop-user",
      occurredAt: now,
      details: { format: deliverable.format, contextPackageIds: deliverable.sourceContextPackageIds,
        sourceIssueIds: contextPackage.sourceIssueIds, contextVersion: contextPackage.version,
        contextDigest: contextPackage.digest, evidenceIds: contextPackage.evidenceRefs },
    });
    return deliverable;
  }

  exportDeliverable(deliverableId: string, targetPath: string): { deliverableId: string; path: string } {
    const deliverable = this.deliverables.get(deliverableId);
    if (!deliverable) throw new Error(`Deliverable not found: ${deliverableId}`);
    const resolvedPath = path.resolve(targetPath);
    if (!path.isAbsolute(targetPath)) throw new Error("Export path must be absolute");
    if (path.extname(resolvedPath).toLowerCase() !== ".md") throw new Error("Markdown export path must end with .md");
    try {
      writeFileSync(resolvedPath, deliverable.content, { encoding: "utf8", flag: "wx" });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error("Export refused because the selected file already exists");
      throw error;
    }
    this.audit.append({
      id: `audit-export-${randomUUID()}`,
      action: "deliverable.exported",
      entityType: "deliverable",
      entityId: deliverable.id,
      issueId: deliverable.issueId,
      actorId: "desktop-user",
      occurredAt: new Date().toISOString(),
      details: { path: resolvedPath },
    });
    return { deliverableId, path: resolvedPath };
  }

  listDeliverables(issueId?: string): readonly Deliverable[] {
    const deliverables = this.deliverables.list();
    return issueId ? deliverables.filter((deliverable) => deliverable.issueId === issueId) : deliverables;
  }

  listLocalIssues(): readonly Issue[] {
    return this.issues.list();
  }

  transitionIssue(issueId: string, status: IssueStatus): Issue {
    const issue = this.issues.get(issueId);
    if (!issue) throw new Error(`Issue not found: ${issueId}`);
    if (!isIssueStatus(status)) throw new Error(`Unsupported Issue status: ${status}`);
    if (!allowedIssueTransitions[issue.status].includes(status)) throw new Error(`Invalid Issue transition from ${issue.status} to ${status}`);
    return this.issues.update(issueId, { status });
  }

  updateLocalIssue(issueId: string, input: LocalIssueUpdateInput): Issue {
    const issue = this.issues.get(issueId);
    if (!issue) throw new Error(`Issue not found: ${issueId}`);
    const workspace = this.workspace.get();
    if (input.stageId !== undefined) {
      const stage = workspace.stages.find((item) => item.id === input.stageId);
      if (!stage || stage.projectId !== issue.projectId) throw new Error(`Stage not found in Issue project: ${input.stageId}`);
    }
    if (issue.inputContextPackageIds.length && input.parentIssueId !== undefined &&
        (input.parentIssueId ?? undefined) !== issue.parentIssueId) {
      throw new Error("方案任务已绑定审核来源，无法更换上游 Issue");
    }
    if (input.parentIssueId !== undefined && input.parentIssueId !== null) {
      if (input.parentIssueId === issue.id) throw new Error("An Issue cannot be its own parent");
      const parent = this.issues.get(input.parentIssueId);
      if (!parent || parent.projectId !== issue.projectId) throw new Error("Parent Issue must belong to the same project");
    }
    const issueType = workspace.issueTypes.find((item) => item.id === issue.typeId);
    const customFields = input.customFields ?? issue.customFields;
    validateIssueFields(issueType?.fieldDefinitions ?? [], customFields);
    return this.issues.update(issueId, {
      ...(input.stageId === undefined ? {} : { stageId: input.stageId }),
      ...(input.title === undefined ? {} : { title: input.title.trim() }),
      ...(input.description === undefined ? {} : { description: input.description.trim() }),
      ...(input.customFields === undefined ? {} : { customFields }),
      ...(input.parentIssueId === undefined ? {} : { parentIssueId: input.parentIssueId ?? undefined }),
      ...(input.completionCriteria === undefined ? {} : { completionCriteria: input.completionCriteria.map((criterion) => ({ ...criterion })) }),
    });
  }

  listIssueRuns(issueId: string) {
    return this.runs.list().filter((run) => run.issueId === issueId);
  }

  listIssueEvidence(issueId: string) {
    const issue = this.issues.get(issueId);
    const evidenceIds = new Set([
      ...this.listIssueRuns(issueId).flatMap((run) => run.outputEvidenceIds),
      ...[...(issue?.inputContextPackageIds ?? []), ...(issue?.outputContextPackageIds ?? [])]
        .flatMap((id) => this.contextPackages.get(id)?.evidenceRefs ?? []),
    ]);
    return this.evidence.list().filter((item) => evidenceIds.has(item.id));
  }

  createLocalIssue(input: LocalIssueCreateInput) {
    const workspace = this.workspace.get();
    const project = workspace.projects.find((item) => item.id === input.projectId) ?? workspace.projects[0];
    const issueType = workspace.issueTypes.find((item) => item.id === input.typeId && (!input.projectId || item.projectId === input.projectId));
    if (!project) throw new Error("A Daily project is required before creating an Issue");
    if (!issueType) throw new Error(`Issue Type not found: ${input.typeId}`);
    const agentIds = [...new Set([...(input.agentIds ?? []), ...(input.agentId ? [input.agentId] : [])])];
    for (const agentId of agentIds) {
      if (!this.agents.get(agentId)) throw new Error(`Agent not found: ${agentId}`);
    }
    const now = new Date().toISOString();
    const customFields = input.customFields ?? {};
    validateIssueFields(issueType.fieldDefinitions, customFields);
    const parentIssueId = input.parentIssueId;
    if (parentIssueId) {
      const parent = this.issues.get(parentIssueId);
      if (!parent || parent.projectId !== project.id) throw new Error("Parent Issue must belong to the same project");
    }
    const issue = createDefaultIssue(`AI-${randomUUID().slice(0, 8).toUpperCase()}`, issueType.id, input.title, "todo", input.description, input.agentId, now);
    return this.issues.save({
      ...issue,
      projectId: project.id,
      stageId: input.stageId ?? project.stageIds[0],
      agentId: input.agentId ?? agentIds[0],
      agentIds: agentIds.length > 0 ? agentIds : undefined,
      squadId: input.squadId,
      parentIssueId,
      completionCriteria: issueType.completionCriteria.map((criterion) => ({ ...criterion })),
      customFields: { ...customFields, ...(input.squadStrategy ? { squadStrategy: input.squadStrategy } : {}) },
    });
  }

  async createSolutionIssue(input: SolutionIssueInput) {
    const sourceIssue = this.issues.get(input.sourceIssueId);
    if (!sourceIssue) throw new Error(`Source Issue not found: ${input.sourceIssueId}`);
    const contextPackage = this.contextPackages.get(input.contextPackageId);
    if (!contextPackage) throw new Error(`Context Package not found: ${input.contextPackageId}`);
    if (contextPackage.status !== "approved") throw new Error("Approve the Context Package before creating a solution Issue");
    if (unresolvedContextConflicts(contextPackage).length) throw new Error("请先处理全部上下文冲突");
    if (!contextPackage.sourceIssueIds.includes(sourceIssue.id)) throw new Error("Context Package is not linked to the source Issue");
    const workspace = this.workspace.get();
    const projectId = input.projectId ?? sourceIssue.projectId;
    const project = workspace.projects.find((item) => item.id === projectId);
    if (!project) throw new Error(`Project not found: ${projectId}`);
    const solutionType = workspace.issueTypes.find((item) => item.id === "solution" && item.projectId === project.id)
      ?? workspace.issueTypes.find((item) => item.name.toLowerCase().includes("solution") && item.projectId === project.id);
    if (!solutionType) throw new Error(`Solution Issue Type not found in project: ${project.id}`);
    const now = new Date().toISOString();
    const issue = createDefaultIssue(`AI-${randomUUID().slice(0, 8).toUpperCase()}`, solutionType.id, input.title, "todo", `Generated from Daily research Issue ${input.sourceIssueId}.\n\nContext Package: ${contextPackage.id}\nDigest: ${contextPackage.digest}`, undefined, now);
    const saved = this.issues.save({
      ...issue,
      projectId: project.id,
      stageId: project.stageIds.at(-1) ?? project.stageIds[0],
      inputContextPackageIds: [contextPackage.id],
      parentIssueId: input.sourceIssueId,
    });
    this.audit.append({
      id: `audit-issue-created-${saved.id}`,
      action: "issue.created",
      entityType: "issue",
      entityId: saved.id,
      issueId: saved.id,
      actorId: "desktop-user",
      occurredAt: now,
      details: { sourceIssueId: input.sourceIssueId, contextPackageId: contextPackage.id, projectId: saved.projectId,
        contextVersion: contextPackage.version, contextDigest: contextPackage.digest, evidenceIds: contextPackage.evidenceRefs },
    });
    return { id: saved.id, identifier: saved.id, name: saved.title, sourceIssueId: input.sourceIssueId, contextPackageId: contextPackage.id };
  }

  private restoreReaCliConfig(): ReaCliTransportOptions | undefined {
    if (!existsSync(this.reaConfigPath)) return undefined;
    try {
      const stored = JSON.parse(readFileSync(this.reaConfigPath, "utf8")) as StoredReaConfig;
      if (stored.version !== 1 || typeof stored.command !== "string") return undefined;
      const env = stored.encryptedEnv ? JSON.parse(decryptReaSecret(stored.encryptedEnv)) as NodeJS.ProcessEnv : undefined;
      return normalizeReaCliSettings({
        command: stored.command,
        args: stored.args,
        cwd: stored.cwd,
        timeoutMs: stored.timeoutMs,
        maxOutputBytes: stored.maxOutputBytes,
        env,
      });
    } catch {
      // A malformed optional configuration must not prevent the local-files
      // connector and existing workspace from starting.
      return undefined;
    }
  }

  private createGitHubConnector(baseUrl?: string, maxPages?: number): GitHubReadOnlyConnector {
    return new GitHubReadOnlyConnector({
      httpClient: this.githubHttpClient,
      baseUrl: baseUrl ?? this.githubConfig?.baseUrl,
      maxPages,
      tokenProvider: this.resolveGitHubToken,
    });
  }

  private createGitHubWriteConnector(baseUrl?: string): GitHubConnector {
    return new GitHubConnector(new GitHubHttpTransport({
      httpClient: this.githubHttpClient,
      baseUrl: baseUrl ?? this.githubConfig?.baseUrl,
      tokenProvider: this.resolveGitHubToken,
    }));
  }

  private readonly resolveGitHubToken: GitHubTokenResolver = async (context: ConnectorContext) => {
    const config = this.githubConfig;
    if (config?.tokenProvider === "safe-storage" && config.encryptedToken) {
      return decryptGitHubToken(config.encryptedToken);
    }
    if (this.githubInjectedTokenProvider) {
      return typeof this.githubInjectedTokenProvider === "function"
        ? this.githubInjectedTokenProvider(context)
        : this.githubInjectedTokenProvider.getToken(context);
    }
    return undefined;
  };

  private restoreGitHubConfig(): void {
    if (!existsSync(this.githubConfigPath)) return;
    try {
      const stored = JSON.parse(readFileSync(this.githubConfigPath, "utf8")) as StoredGitHubConfig;
      if (stored.version !== 1 || typeof stored.repository !== "string" || typeof stored.baseUrl !== "string") return;
      const provider = stored.tokenProvider === "safe-storage" || stored.tokenProvider === "injected" || stored.tokenProvider === "none"
        ? stored.tokenProvider
        : "none";
      this.githubConfig = {
        version: 1,
        repository: normalizeGitHubRepository(stored.repository),
        branch: normalizeGitHubBranch(stored.branch),
        baseUrl: normalizeGitHubBaseUrl(stored.baseUrl),
        tokenProvider: provider,
        providerId: typeof stored.providerId === "string" ? stored.providerId : undefined,
        encryptedToken: typeof stored.encryptedToken === "string" ? stored.encryptedToken : undefined,
      };
      this.github = this.createGitHubConnector(this.githubConfig.baseUrl);
      this.githubWrite = this.createGitHubWriteConnector(this.githubConfig.baseUrl);
      this.connectors.set("github-readonly", this.github);
      this.connectors.set("github", this.githubWrite);
    } catch {
      // A malformed optional configuration must not prevent Daily from starting.
      this.githubConfig = undefined;
    }
  }

  private persistGitHubConfig(config: StoredGitHubConfig): void {
    const stored: StoredGitHubConfig = {
      version: 1,
      repository: config.repository,
      branch: config.branch,
      baseUrl: config.baseUrl,
      tokenProvider: config.tokenProvider,
      providerId: config.providerId,
      encryptedToken: config.encryptedToken,
    };
    writeFileSync(this.githubConfigPath, JSON.stringify(stored, null, 2), "utf8");
  }

  private persistReaCliConfig(config: ReaCliTransportOptions): void {
    const stored: StoredReaConfig = {
      version: 1,
      command: config.command,
      args: [...(config.args ?? [])],
      cwd: config.cwd,
      timeoutMs: config.timeoutMs,
      maxOutputBytes: config.maxOutputBytes,
      encryptedEnv: config.env ? encryptReaSecret(JSON.stringify(config.env)) : undefined,
    };
    writeFileSync(this.reaConfigPath, JSON.stringify(stored, null, 2), "utf8");
  }

  private restoreWorkspaceConfig(): void {
    if (this.workspaceRoot || !existsSync(this.workspaceConfigPath)) return;
    const stored = JSON.parse(readFileSync(this.workspaceConfigPath, "utf8")) as { version?: number; workspaceRoot?: string; selectedProjectId?: string };
    if (stored.version === 1) {
      this.workspaceRoot = stored.workspaceRoot;
      if (stored.selectedProjectId && this.workspace.get().projects.some((project) => project.id === stored.selectedProjectId)) this.selectedProjectId = stored.selectedProjectId;
    }
  }

  private persistWorkspaceConfig(): void {
    writeFileSync(this.workspaceConfigPath, JSON.stringify({ version: 1, workspaceRoot: this.workspaceRoot, selectedProjectId: this.selectedProjectId }, null, 2), "utf8");
  }
}

function normalizeGitHubRepository(value: string): string {
  const repository = value.trim();
  if (!/^[^/\s]+\/[^/\s]+$/.test(repository)) throw new Error("GitHub repository must use the owner/name format");
  return repository;
}

function normalizeGitHubBranch(value: string | undefined): string | undefined {
  const branch = value?.trim();
  if (!branch) return undefined;
  if (branch.includes("\0") || branch.includes("\n") || branch.includes("\r")) throw new Error("GitHub branch contains invalid characters");
  return branch;
}

function normalizeGitHubBaseUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error("GitHub API URL is invalid");
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "::1"].includes(url.hostname))) {
    throw new Error("GitHub API URL must use HTTPS, except for local development");
  }
  return value.trim().replace(/\/$/, "");
}

function isInjectedTokenProvider(value: GitHubConnectionInput["tokenProvider"]): value is GitHubTokenProvider | GitHubTokenResolver {
  return typeof value === "function" || (typeof value === "object" && value !== null && "getToken" in value);
}

function normalizeGitHubProvider(
  value: GitHubConnectionInput["tokenProvider"],
  injectedProvider: GitHubTokenProvider | GitHubTokenResolver | undefined,
): { kind: GitHubTokenProviderKind; id?: string } {
  if (isInjectedTokenProvider(value)) return { kind: "injected" };
  if (typeof value === "string") return { kind: normalizeGitHubProviderKind(value) };
  if (value) return { kind: normalizeGitHubProviderKind(value.type ?? value.kind), id: value.id };
  if (injectedProvider) return { kind: "injected" };
  return { kind: "none" };
}

function normalizeGitHubProviderKind(value: string | undefined): GitHubTokenProviderKind {
  if (value === "safe-storage" || value === "injected" || value === "none") return value;
  throw new Error("GitHub token provider is invalid");
}

function encryptGitHubToken(token: string): string | undefined {
  if (!token) return undefined;
  if (!isGitHubSafeStorageAvailable()) return undefined;
  try {
    return `safe:${safeStorage.encryptString(token).toString("base64")}`;
  } catch {
    throw new Error("GitHub token could not be stored securely");
  }
}

function decryptGitHubToken(value: string): string | undefined {
  try {
    if (value.startsWith("safe:") && safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(Buffer.from(value.slice(5), "base64"));
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function isGitHubSafeStorageAvailable(): boolean {
  try {
    return safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

const MAX_REA_TIMEOUT_MS = 24 * 60 * 60 * 1000;
const MAX_REA_OUTPUT_BYTES = 64 * 1024 * 1024;

function normalizeReaCliSettings(input: ReaCliSettingsInput): ReaCliTransportOptions {
  const command = input.command.trim();
  if (!command) throw new Error("REA CLI command is required");
  if (command.includes("\0") || command.includes("\n") || command.includes("\r")) throw new Error("REA CLI command contains invalid characters");
  const args = [...(input.args ?? [])];
  if (args.some((arg) => typeof arg !== "string" || arg.includes("\0") || arg.includes("\n") || arg.includes("\r"))) {
    throw new Error("REA CLI arguments must be single-line strings");
  }
  const cwd = input.cwd?.trim() || undefined;
  if (cwd) {
    if (!path.isAbsolute(cwd)) throw new Error("REA CLI working directory must be an absolute path");
    if (!existsSync(cwd) || !lstatSync(cwd).isDirectory()) throw new Error("REA CLI working directory must be an existing folder");
  }
  const timeoutMs = input.timeoutMs ?? 120_000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_REA_TIMEOUT_MS) {
    throw new Error(`REA CLI timeout must be an integer between 1 and ${MAX_REA_TIMEOUT_MS} ms`);
  }
  const maxOutputBytes = input.maxOutputBytes ?? 8 * 1024 * 1024;
  if (!Number.isInteger(maxOutputBytes) || maxOutputBytes < 1 || maxOutputBytes > MAX_REA_OUTPUT_BYTES) {
    throw new Error(`REA CLI output limit must be an integer between 1 and ${MAX_REA_OUTPUT_BYTES} bytes`);
  }
  const env = input.env ? { ...input.env } : undefined;
  if (env) {
    for (const [key, value] of Object.entries(env)) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) throw new Error(`Invalid REA CLI environment variable name: ${key}`);
      if (typeof value !== "string" || value.includes("\0") || value.includes("\n") || value.includes("\r")) {
        throw new Error(`Invalid value for REA CLI environment variable: ${key}`);
      }
    }
  }
  return { command, args, cwd, timeoutMs, maxOutputBytes, env };
}

function sanitizeHealthError(error: unknown): string {
  // Do not surface child-process diagnostics because they may echo command
  // arguments or environment values supplied by the user.
  void error;
  return "REA health check failed";
}

function encryptReaSecret(value: string): string {
  if (safeStorage.isEncryptionAvailable()) return `safe:${safeStorage.encryptString(value).toString("base64")}`;
  return `base64:${Buffer.from(value, "utf8").toString("base64")}`;
}

function decryptReaSecret(value: string): string {
  if (value.startsWith("safe:") && safeStorage.isEncryptionAvailable()) return safeStorage.decryptString(Buffer.from(value.slice(5), "base64"));
  if (value.startsWith("base64:")) return Buffer.from(value.slice(7), "base64").toString("utf8");
  return value;
}

function resolveAuthorizedTargetPath(requestedPath: string, workspaceRoot: string | undefined): string {
  if (!workspaceRoot) throw new Error("Select a local workspace folder before starting an Agent Run");
  const resolved = requestedPath === "workspace://current-project" ? workspaceRoot : path.resolve(requestedPath);
  const root = path.resolve(workspaceRoot);
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) throw new Error("Agent target must stay inside the selected workspace");
  return resolved;
}

function defaultIssues(): Issue[] {
  const createdAt = new Date().toISOString();
  return [
    createDefaultIssue("AI-014", "research", "分析客服搜索行为与现有实现", "in_progress", "追踪搜索请求从界面到本地服务的路径，并记录可验证的行为证据。", "agent-investigator", createdAt),
    createDefaultIssue("AI-015", "diagnosis", "形成客服自动化机会清单", "in_review", "基于访谈和流程资料，整理问题树、假设和需要客户确认的约束。", undefined, createdAt),
    createDefaultIssue("AI-016", "solution", "生成首版实施路线图", "todo", "将已确认的问题转化为技术、流程和组织三个层面的实施路线图。", undefined, createdAt),
  ];
}

const allowedIssueTransitions: Record<IssueStatus, IssueStatus[]> = {
  backlog: ["todo", "cancelled"],
  todo: ["in_progress", "cancelled"],
  in_progress: ["in_review", "awaiting_client", "blocked", "failed", "cancelled"],
  in_review: ["in_progress", "awaiting_approval", "done", "blocked"],
  awaiting_approval: ["in_progress", "done", "blocked"],
  awaiting_client: ["in_progress", "done", "blocked"],
  blocked: ["todo", "in_progress", "cancelled"],
  failed: ["todo", "in_progress", "cancelled"],
  done: ["superseded"],
  cancelled: ["todo"],
  superseded: [],
};

function isIssueStatus(value: string): value is IssueStatus {
  return Object.prototype.hasOwnProperty.call(allowedIssueTransitions, value);
}

function githubDeliveryInput(input: GitHubDeliveryInput): Record<string, JsonValue> {
  const base: Record<string, JsonValue> = { repository: input.repository };
  if (input.capability === "create_branch") {
    if (!input.branch?.trim() || !input.baseRef?.trim()) throw new Error("GitHub branch delivery requires branch and baseRef");
    return { ...base, branch: input.branch.trim(), baseRef: input.baseRef.trim() };
  }
  if (input.capability === "create_pull_request") {
    if (!input.title?.trim() || !input.head?.trim() || !input.base?.trim()) throw new Error("GitHub Pull Request delivery requires title, head and base");
    return { ...base, title: input.title.trim(), body: input.body ?? "", head: input.head.trim(), base: input.base.trim(), draft: input.draft ?? false };
  }
  if (!input.ref?.trim()) throw new Error("GitHub Checks delivery requires ref");
  return { ...base, ref: input.ref.trim() };
}

function validateIssueFields(definitions: IssueFieldDefinition[], values: Record<string, unknown>): void {
  for (const definition of definitions) {
    const value = values[definition.name];
    if (definition.required && (value === undefined || value === null || value === "")) {
      throw new Error(`Issue field is required: ${definition.label}`);
    }
    if (value === undefined || value === null || value === "") continue;
    const valid = definition.type === "number"
      ? typeof value === "number" && Number.isFinite(value)
      : definition.type === "boolean"
        ? typeof value === "boolean"
        : definition.type === "date"
          ? typeof value === "string" && !Number.isNaN(Date.parse(value))
          : definition.type === "multi_select"
            ? Array.isArray(value)
            : definition.type === "select"
              ? typeof value === "string" && (!definition.options || definition.options.includes(value))
              : typeof value === "string" || typeof value === "number" || typeof value === "boolean";
    if (!valid) throw new Error(`Issue field has an invalid value: ${definition.label}`);
  }
}

function defaultWorkspace(): WorkspaceSnapshot {
  const createdAt = new Date().toISOString();
  return {
    version: 1,
    workspace: { id: "daily-workspace", name: "Daily workspace", description: "Local-first problem-to-delivery workspace.", createdAt, updatedAt: createdAt },
    projects: [{ id: "daily-project", workspaceId: "daily-workspace", name: "AI adoption diagnosis", description: "Default local project", stageIds: ["stage-discovery", "stage-research", "stage-diagnosis", "stage-solution"], issueTypeIds: ["research", "diagnosis", "solution"], createdAt, updatedAt: createdAt }],
    stages: ["Discovery", "Research", "Diagnosis", "Solution"].map((name, position) => ({ id: `stage-${name.toLowerCase()}`, projectId: "daily-project", name, position, createdAt, updatedAt: createdAt })),
    issueTypes: [
      ["research", "Research"],
      ["diagnosis", "Problem Diagnosis"],
      ["solution", "Solution Design"],
    ].map(([id, name]) => ({ id, projectId: "daily-project", name, fieldDefinitions: [], completionCriteria: [], createdAt, updatedAt: createdAt })),
  };
}

function defaultAgents(): Agent[] {
  const createdAt = new Date().toISOString();
  return [{
    id: "agent-investigator",
    name: "Investigator Agent",
    description: "Inspects approved local workspace context and produces traceable Evidence.",
    instructions: "Read the selected workspace, answer the Issue objective, and report limitations and unknowns.",
    skillIds: [],
    connectorIds: ["local-files"],
    knowledgeScope: { allowDynamicReferences: false },
    approvalPolicy: { default: "none", highRiskActions: [], allowAgentToCreateIssues: false },
    access: "workspace",
    version: 1,
    createdAt,
    updatedAt: createdAt,
  }];
}

function toAgentExecutionContext(agent: Agent): AgentExecutionContext {
  return {
    id: agent.id,
    name: agent.name,
    instructions: agent.instructions,
    model: agent.model
      ? {
        provider: agent.model.provider,
        model: agent.model.model,
        temperature: agent.model.temperature,
        extra: agent.model.extra ? { ...agent.model.extra } : undefined,
      }
      : undefined,
    budget: agent.budget ? { ...agent.budget } : undefined,
    approvalPolicy: {
      default: agent.approvalPolicy.default,
      highRiskActions: [...agent.approvalPolicy.highRiskActions],
      allowAgentToCreateIssues: agent.approvalPolicy.allowAgentToCreateIssues,
    },
  };
}

function createDefaultIssue(id: string, typeId: string, title: string, status: Issue["status"], description: string, agentId: string | undefined, createdAt: string): Issue {
  return {
    id,
    projectId: "daily-project",
    typeId,
    title,
    description,
    status,
    agentId,
    inputContextPackageIds: [],
    outputContextPackageIds: [],
    runIds: [],
    artifactIds: [],
    relationIds: [],
    completionCriteria: [],
    customFields: {},
    sync: { status: "local", version: 1 },
    createdAt,
    updatedAt: createdAt,
  };
}

function renderMarkdownDeliverable(title: string, contextPackage: ContextPackage, issue: Issue): string {
  const findings = contextPackage.findings.length > 0
    ? contextPackage.findings.map((finding) => `- ${finding.statement.replaceAll("\n", "\n  ")} _(Evidence: ${finding.evidenceIds.join(", ")}; ${finding.observationType}${finding.confidence === undefined ? "" : `; confidence ${Math.round(finding.confidence * 100)}%`})`).join("\n")
    : "- No reviewed findings yet.";
  const questions = contextPackage.unresolvedQuestions.length > 0 ? contextPackage.unresolvedQuestions.map((question) => `- ${question}`).join("\n") : "- None recorded.";
  const recommendations = contextPackage.recommendations.length > 0 ? contextPackage.recommendations.map((recommendation) => `- ${recommendation}`).join("\n") : "- No recommendations recorded.";
  const decisions = new Map((contextPackage.conflictReviews ?? []).map((review) => [review.conflictId, review]));
  const conflicts = contextPackage.contradictions.map((conflict) => {
    const review = decisions.get(conflict.id);
    const selected = contextPackage.conflictingViews?.find((view) => view.id === review?.selectedViewId && view.conflictId === conflict.id);
    return `- ${conflict.statement} · ${review?.status ?? conflict.status}` +
      (review?.resolution || conflict.resolution ? `\n  ${review?.resolution ?? conflict.resolution}` : "") +
      (selected ? `\n  采纳观点：${selected.statement.replaceAll("\n", "\n  ")}` : "");
  });
  const runIds = [...new Set((contextPackage.conclusionSources ?? []).flatMap(source => source.runId ? [source.runId] : []))];
  const sources = [
    `Issue: ${issue.id}`, `Source Issues: ${contextPackage.sourceIssueIds.join(", ")}`,
    `Context Package: ${contextPackage.id} v${contextPackage.version}`, `Digest: ${contextPackage.digest}`,
    `Evidence: ${contextPackage.evidenceRefs.join(", ")}`,
    ...(runIds.length ? [`Runs: ${runIds.join(", ")}`] : []),
  ];
  return [
    `# ${title}`, "## Objective", contextPackage.objective ?? "No objective recorded.",
    "## Source", sources.join("\n"), ...(conflicts.length ? ["## Conflict decisions", conflicts.join("\n")] : []),
    "## Evidence observations", findings, "## Unresolved questions", questions, "## Recommendations", recommendations,
  ].join("\n\n") + "\n";
}
