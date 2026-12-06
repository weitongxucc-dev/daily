import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { safeStorage } from "electron";
import { GitHubReadOnlyConnector, LocalFilesConnector, MockReaTransport, ReaCliTransport, ReaConnector } from "../../../../../packages/connectors/src/index.ts";
import type { ConnectorContext, GitHubFetch, GitHubHttpClient, GitHubReadInput, GitHubTokenProvider, GitHubTokenResolver, ReaCliTransportOptions, ReaTransport } from "../../../../../packages/connectors/src/index.ts";
import type { ConnectorCallResponse, ConnectorClient, EvidenceDraft } from "../../../../../packages/connectors/src/contracts.ts";
import { PlaneHttpClient, type PlaneProject } from "../../../../../packages/plane-adapter/src/http.ts";
import type { PlaneComment } from "../../../../../packages/plane-adapter/src/types.ts";
import type { PlaneCurrentUser } from "../../../../../packages/plane-adapter/src/http.ts";
import type { Agent, ConflictReviewStatus, ConflictView, ContextPackage, Contradiction, Deliverable, Evidence, EvidenceStatus, Issue, SquadExecutionStrategy, SquadRun } from "../../../../../packages/contracts/src/index.ts";
import { JsonFileAuditStore, type AuditRecord } from "../../../../../packages/runtime/src/audit.ts";
import { PlaneResourceStore } from "../../../../../packages/plane-reuse/src/resources.ts";
import { JsonFileIssueStore } from "../../../../../packages/runtime/src/issue-store.ts";
import { JsonFileWorkspaceStore, type WorkspaceSnapshot } from "../../../../../packages/runtime/src/workspace-store.ts";
import { JsonFileAgentStore, type AgentCreateInput, type AgentUpdateInput } from "../../../../../packages/runtime/src/agent-store.ts";
import { JsonFileDeliverableStore } from "../../../../../packages/runtime/src/deliverable-store.ts";
import { JsonFileRunStore } from "../../../../../packages/runtime/src/file-store.ts";
import { SingleAgentRunCoordinator, evidenceFromDraft } from "../../../../../packages/runtime/src/coordinator.ts";
import { systemClock } from "../../../../../packages/runtime/src/index.ts";
import { ContextPackageBuilder } from "../../../../../packages/runtime/src/context.ts";
import { JsonFileContextPackageStore, JsonFileEvidenceStore } from "../../../../../packages/runtime/src/domain-store.ts";
import { createQueuedRun, createQueuedSquadRun } from "../../../../../packages/runtime/src/index.ts";
import { JsonFileSquadRunStore, JsonFileSquadStore } from "../../../../../packages/runtime/src/squad-store.ts";
import { SquadRunCoordinator, type SquadAgentTask } from "../../../../../packages/runtime/src/squad-coordinator.ts";

export interface PlaneConnectionInput {
  baseUrl: string;
  workspaceSlug: string;
  apiKey: string;
  projectId?: string;
}

export interface PlaneConnectionStatus {
  configured: boolean;
  baseUrl?: string;
  workspaceSlug?: string;
  projectId?: string;
  user?: PlaneCurrentUser;
  projects?: PlaneProject[];
  error?: string;
}

export interface DesktopRunInput {
  issueId: string;
  question: string;
  targetPath: string;
  planeIssueId?: string;
}

export interface LocalIssueCreateInput {
  title: string;
  description: string;
  typeId: string;
  stageId?: string;
  agentId?: string;
  agentIds?: string[];
  squadId?: string;
  squadStrategy?: SquadExecutionStrategy;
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

interface StoredConfig {
  baseUrl: string;
  workspaceSlug: string;
  projectId?: string;
  encryptedApiKey?: string;
  workspaceRoot?: string;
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
  private readonly configPath: string;
  private readonly githubConfigPath: string;
  private readonly reaConfigPath: string;
  private readonly workspaceConfigPath: string;
  private readonly runs: JsonFileRunStore;
  private readonly squadRuns: JsonFileSquadRunStore;
  private readonly squads: JsonFileSquadStore;
  private readonly issues: JsonFileIssueStore;
  private readonly workspace: JsonFileWorkspaceStore;
  private readonly agents: JsonFileAgentStore;
  private readonly deliverables: JsonFileDeliverableStore;
  private readonly evidence: JsonFileEvidenceStore;
  private readonly contextPackages: JsonFileContextPackageStore;
  private readonly audit: JsonFileAuditStore;
  private readonly contextBuilder: ContextPackageBuilder;
  private rea: ReaConnector;
  private github: GitHubReadOnlyConnector;
  private readonly localFiles = new LocalFilesConnector();
  private readonly connectors: Map<string, ConnectorClient>;
  private readonly coordinator: SingleAgentRunCoordinator;
  private readonly squadCoordinator: SquadRunCoordinator;
  private plane?: PlaneHttpClient;
  private status: PlaneConnectionStatus = { configured: false };
  private workspaceRoot?: string;
  private reaCliConfig?: ReaCliTransportOptions;
  private readonly githubHttpClient: GitHubHttpClient | GitHubFetch;
  private githubInjectedTokenProvider?: GitHubTokenProvider | GitHubTokenResolver;
  private githubConfig?: StoredGitHubConfig;

  constructor(dataDirectory: string, options: DailyRuntimeOptions = {}) {
    mkdirSync(dataDirectory, { recursive: true });
    this.configPath = path.join(dataDirectory, "plane-config.json");
    this.githubConfigPath = path.join(dataDirectory, "github-config.json");
    this.reaConfigPath = path.join(dataDirectory, "rea-config.json");
    this.workspaceConfigPath = path.join(dataDirectory, "workspace-config.json");
    this.runs = new JsonFileRunStore(path.join(dataDirectory, "runs.json"));
    this.squadRuns = new JsonFileSquadRunStore(path.join(dataDirectory, "squad-runs.json"));
    this.squads = new JsonFileSquadStore(path.join(dataDirectory, "squads.json"));
    this.workspace = new JsonFileWorkspaceStore(path.join(dataDirectory, "workspace.json"), defaultWorkspace());
    this.issues = new JsonFileIssueStore(path.join(dataDirectory, "issues.json"), defaultIssues());
    this.agents = new JsonFileAgentStore(path.join(dataDirectory, "agents.json"), defaultAgents());
    this.deliverables = new JsonFileDeliverableStore(path.join(dataDirectory, "deliverables.json"));
    this.evidence = new JsonFileEvidenceStore(path.join(dataDirectory, "evidence.json"));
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
    this.connectors = new Map([["local-files", this.localFiles], ["rea", this.rea], ["github-readonly", this.github], ["github", this.github]]);
    this.coordinator = new SingleAgentRunCoordinator(this.runs, this.evidence, this.connectors);
    this.squadCoordinator = new SquadRunCoordinator(this.runs, this.squadRuns, this.coordinator);
    this.restorePlaneConfig();
    this.restoreGitHubConfig();
    this.restoreWorkspaceConfig();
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

  getConnectionStatus(): PlaneConnectionStatus {
    return { ...this.status, projects: this.status.projects ? [...this.status.projects] : undefined };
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
    this.connectors.set("github-readonly", this.github);
    this.connectors.set("github", this.github);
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
    const contextPackage = this.contextBuilder.build({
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

  getWorkspace() {
    return { ...this.workspace.get(), workspaceRoot: this.workspaceRoot };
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

  createIssueType(name: string) {
    const project = this.workspace.get().projects[0];
    const trimmedName = name.trim();
    if (!project) throw new Error("A Daily project is required before creating an Issue Type");
    if (!trimmedName) throw new Error("Issue Type name is required");
    return this.workspace.createIssueType({ projectId: project.id, name: trimmedName });
  }

  setWorkspaceRoot(root: string): string {
    const resolved = path.resolve(root);
    if (!existsSync(resolved) || !lstatSync(resolved).isDirectory()) throw new Error("Workspace path must be a folder");
    this.workspaceRoot = resolved;
    writeFileSync(this.workspaceConfigPath, JSON.stringify({ version: 1, workspaceRoot: resolved }, null, 2), "utf8");
    return resolved;
  }

  async connectPlane(input: PlaneConnectionInput): Promise<PlaneConnectionStatus> {
    validatePlaneUrl(input.baseUrl);
    if (!input.workspaceSlug.trim()) throw new Error("Plane workspace slug is required");
    if (!input.apiKey.trim()) throw new Error("Plane API key is required");
    const client = new PlaneHttpClient({
      baseUrl: input.baseUrl,
      workspaceSlug: input.workspaceSlug,
      apiKey: input.apiKey,
    });
    const user = await client.getCurrentUser();
    const resources = await new PlaneResourceStore(client).load();
    this.plane = client;
    this.status = {
      configured: true,
      baseUrl: input.baseUrl.replace(/\/$/, ""),
      workspaceSlug: input.workspaceSlug,
      projectId: input.projectId ?? resources.projects[0]?.id,
      user,
      projects: resources.projects,
    };
    this.persistPlaneConfig({ ...input, projectId: this.status.projectId });
    return this.getConnectionStatus();
  }

  async startRun(input: DesktopRunInput) {
    const targetPath = resolveAuthorizedTargetPath(input.targetPath, this.workspaceRoot);
    const issue = this.issues.get(input.issueId);
    const agentId = issue?.agentId ?? "agent-investigator";
    const agent = this.agents.get(agentId);
    if (!agent) throw new Error(`Agent not found: ${agentId}`);
    const connectorId = agent.connectorIds.find((id) => this.connectors.has(id)) ?? "local-files";
    const capability = connectorId === "rea" ? "analyze" : "inspect";
    const run = createQueuedRun({
      id: randomUUID(),
      issueId: input.issueId,
      agentId,
      idempotencyKey: `${input.issueId}:rea:${Date.now()}`,
      trigger: { kind: "manual", actorId: "desktop-user" },
    });
    const result = await this.coordinator.execute({
      run,
      connectorId,
      capability,
      input: { targetPath, question: input.question },
      context: {
        workspaceId: this.workspace.get().workspace.id,
        issueId: input.issueId,
        actorId: "desktop-user",
        idempotencyKey: run.idempotencyKey,
      },
      agentId,
    });
    const contextPackage = this.contextBuilder.build({
      id: `context-${result.run.id}`,
      issueId: input.issueId,
      objective: input.question,
      evidence: result.evidence,
      createdBy: agentId,
      createdAt: new Date().toISOString(),
    });
    const localIssue = this.issues.get(input.issueId);
    if (localIssue) {
      this.issues.update(input.issueId, {
        runIds: [...localIssue.runIds, result.run.id],
        outputContextPackageIds: [...localIssue.outputContextPackageIds, contextPackage.id],
      });
    }
    if (this.plane && this.status.projectId && input.planeIssueId) {
      const workItem = await this.plane.getIssue(this.status.projectId, input.planeIssueId);
      await this.plane.upsertComment({
        projectId: this.status.projectId,
        workItemId: workItem.id,
        commentHtml: `<p><strong>Daily Agent completed</strong></p><p>Captured ${result.evidence.length} evidence item(s).</p><p>Context Package: ${contextPackage.id}</p>`,
        access: "INTERNAL",
        externalId: result.run.id,
        externalSource: "daily",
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
    return this.squadRuns.create(squadRun);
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
    const connectorId = agent.connectorIds.find((id) => this.connectors.has(id)) ?? "local-files";
    const capability = connectorId === "rea" ? "analyze" : "inspect";
    const inputContextDigest = issue.inputContextPackageIds
      .map((id) => this.contextPackages.get(id)?.digest)
      .find((digest): digest is string => Boolean(digest));
    const assignment: SquadAgentTask = {
      agentId: input.agentId,
      role,
      order,
      connectorId,
      capability,
      input: { targetPath, question: input.question },
      context: {
        workspaceId: this.workspace.get().workspace.id,
        issueId: issue.id,
        actorId: input.actorId ?? "desktop-user",
        idempotencyKey: `${squadRun.id}:${input.agentId}:${order}`,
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
    const expectedCount = configuredSquad?.members.length ?? issue.agentIds?.length ?? (issue.agentId ? 1 : 0);
    const result = this.squadCoordinator.summarize(squadRunId, expectedCount);
    const evidence = result.summaryOutputEvidenceIds
      .map((id) => this.evidence.get(id))
      .filter((item): item is Evidence => Boolean(item));
    const contextPackage = this.contextBuilder.build({
      id: `context-${squadRunId}`,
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
    if (agentIds.length === 0) throw new Error(`Issue has no Agent assignments: ${issue.id}`);
    return agentIds.map((agentId, order) => {
      const agent = this.agents.get(agentId);
      if (!agent) throw new Error(`Agent not found: ${agentId}`);
      const member = configuredSquad?.members.find((item) => item.agentId === agentId);
      const connectorId = agent.connectorIds.find((id) => this.connectors.has(id)) ?? "local-files";
      return {
        agentId,
        role: member?.role ?? agent.name,
        order: member?.order ?? order,
        connectorId,
        capability: connectorId === "rea" ? "analyze" : "inspect",
        input: { targetPath: resolveAuthorizedTargetPath(input.targetPath || "workspace://current-project", this.workspaceRoot), question: input.question },
        context: {
          workspaceId: this.workspace.get().workspace.id,
          issueId: issue.id,
          actorId: input.actorId ?? "desktop-user",
          idempotencyKey: `${squadRun.id}:${agentId}:${member?.order ?? order}`,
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

  getContextPackage(contextPackageId: string) {
    return this.contextPackages.get(contextPackageId);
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
            viewIds: views.map((view) => view.id),
          };
        return {
          contextPackageId: contextPackage.id,
          issueId,
          contextPackageVersion: contextPackage.version,
          conflict,
          views,
          reviews: (contextPackage.conflictReviews ?? [])
            .filter((review) => review.conflictId === conflict.id)
            .map((review) => ({ ...review })),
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
    const reviewed = this.contextPackages.update(contextPackageId, { status, reviewedBy: reviewerId, freshness: status === "approved" ? "current" : contextPackage.freshness });
    this.audit.append({
      id: `audit-context-${randomUUID()}`,
      action: "context.reviewed",
      entityType: "context_package",
      entityId: contextPackageId,
      issueId: contextPackage.sourceIssueIds[0],
      actorId: reviewerId,
      occurredAt: new Date().toISOString(),
      details: { status, ...(reason ? { reason } : {}) },
    });
    return reviewed;
  }

  createMarkdownDeliverable(issueId: string, contextPackageId: string, title: string): Deliverable {
    const contextPackage = this.contextPackages.get(contextPackageId);
    if (!contextPackage) throw new Error(`Context Package not found: ${contextPackageId}`);
    if (contextPackage.status !== "approved") throw new Error("Approve the Context Package before generating a Deliverable");
    const content = renderMarkdownDeliverable(title, contextPackage);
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
      details: { format: deliverable.format, contextPackageIds: deliverable.sourceContextPackageIds },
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

  listIssueRuns(issueId: string) {
    return this.runs.list().filter((run) => run.issueId === issueId);
  }

  listIssueEvidence(issueId: string) {
    const evidenceIds = new Set(this.listIssueRuns(issueId).flatMap((run) => run.outputEvidenceIds));
    return this.evidence.list().filter((item) => evidenceIds.has(item.id));
  }

  createLocalIssue(input: LocalIssueCreateInput) {
    const workspace = this.workspace.get();
    const project = workspace.projects[0];
    const issueType = workspace.issueTypes.find((item) => item.id === input.typeId);
    if (!project) throw new Error("A Daily project is required before creating an Issue");
    if (!issueType) throw new Error(`Issue Type not found: ${input.typeId}`);
    const agentIds = [...new Set([...(input.agentIds ?? []), ...(input.agentId ? [input.agentId] : [])])];
    for (const agentId of agentIds) {
      if (!this.agents.get(agentId)) throw new Error(`Agent not found: ${agentId}`);
    }
    const now = new Date().toISOString();
    const issue = createDefaultIssue(`AI-${randomUUID().slice(0, 8).toUpperCase()}`, issueType.id, input.title, "todo", input.description, input.agentId, now);
    return this.issues.save({
      ...issue,
      projectId: project.id,
      stageId: input.stageId ?? project.stageIds[0],
      agentId: input.agentId ?? agentIds[0],
      agentIds: agentIds.length > 0 ? agentIds : undefined,
      squadId: input.squadId,
      customFields: input.squadStrategy ? { squadStrategy: input.squadStrategy } : issue.customFields,
    });
  }

  async listPlaneIssues(projectId?: string) {
    if (!this.plane) throw new Error("Connect Plane before listing Work Items");
    const resolvedProjectId = projectId ?? this.status.projectId;
    if (!resolvedProjectId) throw new Error("A Plane project ID is required to list Work Items");
    return new PlaneResourceStore(this.plane).listWorkItems(resolvedProjectId);
  }

  async getPlaneIssue(issueId: string, projectId?: string) {
    if (!this.plane) throw new Error("Connect Plane before opening a Work Item");
    const resolvedProjectId = projectId ?? this.status.projectId;
    if (!resolvedProjectId) throw new Error("A Plane project ID is required to open a Work Item");
    return new PlaneResourceStore(this.plane).getWorkItem(resolvedProjectId, issueId);
  }

  async listPlaneComments(issueId: string, projectId?: string): Promise<PlaneComment[]> {
    if (!this.plane) throw new Error("Connect Plane before reading Work Item comments");
    const resolvedProjectId = projectId ?? this.status.projectId;
    if (!resolvedProjectId) throw new Error("A Plane project ID is required to read comments");
    const workItem = await this.plane.getIssue(resolvedProjectId, issueId);
    return this.plane.listComments(resolvedProjectId, workItem.id);
  }

  async addPlaneComment(issueId: string, text: string, projectId?: string): Promise<PlaneComment> {
    if (!this.plane) throw new Error("Connect Plane before adding a Work Item comment");
    const resolvedProjectId = projectId ?? this.status.projectId;
    if (!resolvedProjectId) throw new Error("A Plane project ID is required to add a comment");
    const trimmedText = text.trim();
    if (!trimmedText) throw new Error("Comment text is required");
    const workItem = await this.plane.getIssue(resolvedProjectId, issueId);
    return this.plane.upsertComment({
      projectId: resolvedProjectId,
      workItemId: workItem.id,
      commentHtml: `<p>${escapeHtml(trimmedText).replaceAll("\n", "<br>")}</p>`,
      access: "INTERNAL",
      externalId: randomUUID(),
      externalSource: "daily-user",
    });
  }

  async createSolutionIssue(input: SolutionIssueInput) {
    const contextPackage = this.contextPackages.get(input.contextPackageId);
    if (!contextPackage) throw new Error(`Context Package not found: ${input.contextPackageId}`);
    if (contextPackage.status !== "approved") throw new Error("Approve the Context Package before creating a solution Issue");
    const now = new Date().toISOString();
    const issue = createDefaultIssue(`AI-${randomUUID().slice(0, 8).toUpperCase()}`, "solution", input.title, "todo", `Generated from Daily research Issue ${input.sourceIssueId}.\n\nContext Package: ${contextPackage.id}\nDigest: ${contextPackage.digest}`, undefined, now);
    this.issues.save({
      ...issue,
      inputContextPackageIds: [contextPackage.id],
      parentIssueId: input.sourceIssueId,
    });
    return { id: issue.id, identifier: issue.id, name: issue.title };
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
      this.connectors.set("github-readonly", this.github);
      this.connectors.set("github", this.github);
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

  private restorePlaneConfig(): void {
    if (!existsSync(this.configPath)) return;
    const stored = JSON.parse(readFileSync(this.configPath, "utf8")) as StoredConfig;
    const apiKey = stored.encryptedApiKey && safeStorage.isEncryptionAvailable()
      ? safeStorage.decryptString(Buffer.from(stored.encryptedApiKey, "base64"))
      : undefined;
    this.status = {
      configured: Boolean(apiKey),
      baseUrl: stored.baseUrl,
      workspaceSlug: stored.workspaceSlug,
      projectId: stored.projectId,
    };
    this.workspaceRoot = stored.workspaceRoot;
    if (apiKey) {
      this.plane = new PlaneHttpClient({ baseUrl: stored.baseUrl, workspaceSlug: stored.workspaceSlug, apiKey });
    }
  }

  private persistPlaneConfig(input: PlaneConnectionInput & { workspaceRoot?: string }): void {
    const stored: StoredConfig = {
      baseUrl: input.baseUrl.replace(/\/$/, ""),
      workspaceSlug: input.workspaceSlug,
      projectId: input.projectId,
      encryptedApiKey: safeStorage.isEncryptionAvailable()
        ? input.apiKey ? safeStorage.encryptString(input.apiKey).toString("base64") : undefined
        : undefined,
    };
    writeFileSync(this.configPath, JSON.stringify(stored, null, 2), "utf8");
  }

  private restoreWorkspaceConfig(): void {
    if (this.workspaceRoot || !existsSync(this.workspaceConfigPath)) return;
    const stored = JSON.parse(readFileSync(this.workspaceConfigPath, "utf8")) as { version?: number; workspaceRoot?: string };
    if (stored.version === 1) this.workspaceRoot = stored.workspaceRoot;
  }
}

function validatePlaneUrl(value: string): void {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Plane URL is invalid");
  }
  const localDevelopmentHost = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && localDevelopmentHost)) {
    throw new Error("Plane URL must use HTTPS, except for local development");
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

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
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

function renderMarkdownDeliverable(title: string, contextPackage: { objective?: string; digest: string; findings: Array<{ statement: string; evidenceIds: string[]; observationType: string; confidence?: number }>; unresolvedQuestions: string[]; recommendations: string[] }): string {
  const findings = contextPackage.findings.length > 0
    ? contextPackage.findings.map((finding) => `- ${finding.statement} _(Evidence: ${finding.evidenceIds.join(", ")}; ${finding.observationType}${finding.confidence === undefined ? "" : `; confidence ${Math.round(finding.confidence * 100)}%`})`).join("\n")
    : "- No reviewed findings yet.";
  const questions = contextPackage.unresolvedQuestions.length > 0 ? contextPackage.unresolvedQuestions.map((question) => `- ${question}`).join("\n") : "- None recorded.";
  const recommendations = contextPackage.recommendations.length > 0 ? contextPackage.recommendations.map((recommendation) => `- ${recommendation}`).join("\n") : "- No recommendations recorded.";
  return `# ${title}\n\n## Objective\n\n${contextPackage.objective ?? "No objective recorded."}\n\n## Findings\n\n${findings}\n\n## Unresolved questions\n\n${questions}\n\n## Recommendations\n\n${recommendations}\n\n## Source\n\nContext Package: ${contextPackage.digest}\n`;
}
