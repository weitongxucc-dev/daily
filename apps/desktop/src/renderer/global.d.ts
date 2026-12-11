export {};

declare module "*.css" {
  const css: string;
  export default css;
}

declare global {
  interface SquadRunRecord {
    id: string;
    issueId: string;
    squadId?: string;
    parentRunId?: string;
    strategy: "sequential" | "parallel";
    status: string;
    childRunIds: string[];
    summaryOutputEvidenceIds: string[];
    idempotencyKey: string;
    createdAt: string;
    updatedAt: string;
  }

  interface SquadChildRunRecord {
    id: string;
    issueId: string;
    agentId?: string;
    squadRunId?: string;
    role?: string;
    status: string;
    outputEvidenceIds: string[];
    createdAt: string;
    updatedAt: string;
    startedAt?: string;
    finishedAt?: string;
    error?: { code: string; message: string; retryable: boolean; details?: unknown };
  }

  interface DailyAgent {
    id: string;
    name: string;
    description?: string;
    instructions: string;
    skillIds: string[];
    connectorIds: string[];
    knowledgeScope: { workspaceIds?: string[]; engagementIds?: string[]; projectIds?: string[]; issueIds?: string[]; sourceIds?: string[]; allowDynamicReferences: boolean };
    model?: { provider: string; model: string; temperature?: number; extra?: Record<string, unknown> };
    budget?: { maxTokens?: number; maxCostCents?: number; maxDurationMs?: number; maxTurns?: number };
    approvalPolicy: { default: "none" | "human" | "rule"; highRiskActions: string[]; allowAgentToCreateIssues: boolean };
    access: "owner_only" | "workspace" | "selected_members";
    version: number;
    createdAt: string;
    updatedAt: string;
  }

  interface ReaCliSettings {
    configured: boolean;
    command?: string;
    args: string[];
    cwd?: string;
    timeoutMs?: number;
    maxOutputBytes?: number;
    envKeys: string[];
  }

  interface ReaHealthStatus {
    configured: boolean;
    ok: boolean;
    message?: string;
    checkedAt: string;
  }

  interface GitHubSourceConfig {
    configured: boolean;
    repository?: string;
    ref?: string;
    baseUrl?: string;
    error?: string;
  }

  interface GitHubConnectionStatus {
    configured: boolean;
    repository?: string;
    branch?: string;
    baseUrl?: string;
    tokenProvider?: { kind: string; configured: boolean; id?: string };
    error?: string;
  }

  interface GitHubReadRequest {
    repository?: string;
    owner?: string;
    repo?: string;
    path?: string;
    filePath?: string;
    ref?: string;
    state?: "open" | "closed" | "all";
    page?: number;
    perPage?: number;
    maxPages?: number;
    issueId?: string;
    idempotencyKey?: string;
    persistEvidence?: boolean;
  }

  interface GitHubReadResult {
    evidenceDrafts?: Array<{ sourceRef?: string; sourceType?: string }>;
    savedEvidence?: Array<{ id: string; status: string }>;
    output?: unknown;
    evidence?: Array<{ id: string; status: string }>;
  }

  interface IssueContextConflictRecord {
    contextPackageId: string;
    issueId: string;
    contextPackageVersion: number;
    conflict: ContextConflict;
    views: ContextConflictView[];
    reviews: ContextConflictReview[];
    sourceContextPackageIds: string[];
    sourceIssueIds: string[];
    evidenceIds: string[];
  }

  interface ContextConflictSourcesRecord {
    contextPackageId: string;
    conflictId: string;
    evidence: Array<{ id: string; status: string; content?: string }>;
    views: ContextConflictView[];
    sourceContextPackages: ContextPackageRecord[];
  }

  interface ContextConflictView {
    id: string;
    conflictId: string;
    statement: string;
    evidenceIds: string[];
    agentId?: string;
    runId?: string;
    confidence?: number;
  }

  interface ContextConflict {
    id: string;
    statement: string;
    evidenceIds: string[];
    resolution?: string;
    status: string;
    viewIds?: string[];
    confidenceBefore?: number;
    confidenceAfter?: number;
    reviewStatus?: string;
    reviewedBy?: string;
    reviewedAt?: string;
  }

  interface ContextConflictReview {
    id: string;
    conflictId: string;
    status: string;
    reviewerId?: string;
    reviewedAt?: string;
    resolution?: string;
    selectedViewId?: string;
    confidenceBefore?: number;
    confidenceAfter?: number;
  }

  interface ContextPackageRecord {
    id: string;
    digest: string;
    status: string;
    version?: number;
    sourceIssueIds?: string[];
    evidenceRefs?: string[];
    blockingConflictIds?: string[];
    findings?: Array<{ id: string; statement: string; evidenceIds: string[] }>;
    freshness?: string;
    objective?: string;
    contradictions?: ContextConflict[];
    conflictingViews?: ContextConflictView[];
    conflictReviews?: ContextConflictReview[];
  }

  interface Window {
    dailyDesktop?: {
      getRuntime: () => Promise<{
        platform: string;
        version: string;
        mode: string;
      }>;
      getReaCliConfig: () => Promise<ReaCliSettings>;
      configureReaCli: (input: { command: string; args?: string[]; cwd?: string; timeoutMs?: number; maxOutputBytes?: number; env?: Record<string, string> }) => Promise<ReaCliSettings>;
      checkReaHealth: () => Promise<ReaHealthStatus>;
      listMcpTools: () => Promise<Array<{ id: string; name: string; url: string; tool: string; args: Record<string, unknown>; enabled: boolean }>>;
      addMcpTool: (input: {name: string; url: string; tool: string; args: Record<string, unknown>}) => ReturnType<NonNullable<Window["dailyDesktop"]>["listMcpTools"]>;
      toggleMcpTool: (id: string, enabled: boolean) => ReturnType<NonNullable<Window["dailyDesktop"]>["listMcpTools"]>;
      listConnectors: () => Promise<Array<{ id: string; name: string; kind: string; capabilities: Array<{ name: string; access: string; requiresApproval: boolean }>; ok: boolean; message?: string }>>;
      getGitHubConnection?: () => Promise<GitHubConnectionStatus>;
      getGitHubConfig?: () => Promise<GitHubConnectionStatus>;
      configureGitHub?: (input: { repository: string; branch?: string; baseUrl?: string; token?: string }) => Promise<GitHubConnectionStatus>;
      connectGitHub?: (input: { repository: string; branch?: string; baseUrl?: string; token?: string }) => Promise<GitHubConnectionStatus>;
      readGitHub?: (input: { capability: string } & GitHubReadRequest) => Promise<GitHubReadResult>;
      readGitHubFile?: (input: GitHubReadRequest) => Promise<GitHubReadResult>;
      listGitHubIssues?: (input?: GitHubReadRequest) => Promise<GitHubReadResult>;
      listGitHubPullRequests?: (input?: GitHubReadRequest) => Promise<GitHubReadResult>;
      listGitHubCommits?: (input?: GitHubReadRequest) => Promise<GitHubReadResult>;
      startGitHubDelivery?: (input: { issueId: string; capability: "create_branch" | "create_pull_request" | "get_checks"; repository: string; branch?: string; baseRef?: string; title?: string; body?: string; head?: string; base?: string; ref?: string; draft?: boolean; actorId?: string }) => Promise<{ run: { id: string; issueId: string; agentId?: string; status: string; outputEvidenceIds: string[]; startedAt?: string; finishedAt?: string }; connectorCall: { status: string; output?: unknown }; evidence: Array<{ id: string; status: string }>; artifact?: { id: string; kind: string; name: string; uri?: string }; verification?: { id: string; kind: string; status: string; summary: string } }>;
      startRun: (input: { issueId: string; question: string; targetPath: string }) => Promise<{
        run: { id: string; issueId: string; agentId?: string; squadRunId?: string; status: string; outputEvidenceIds: string[]; startedAt?: string; finishedAt?: string };
        connectorCall: { status: string };
        evidence: Array<{ id: string; status: string }>;
        contextPackage?: { id: string; digest: string; evidenceRefs: string[]; status: string };
      }>;
      approveRun: (input: { runId: string; approverId?: string; reason?: string }) => Promise<{
        run: { id: string; issueId: string; agentId?: string; squadRunId?: string; status: string; outputEvidenceIds: string[]; startedAt?: string; finishedAt?: string };
        connectorCall: { status: string };
        evidence: Array<{ id: string; status: string }>;
        contextPackage?: { id: string; digest: string; evidenceRefs: string[]; status: string };
      }>;
      resumeRun: (runId: string) => ReturnType<NonNullable<Window["dailyDesktop"]>["approveRun"]>;
      getRunAudit: (runId: string) => Promise<{ canCancel: boolean; events: Array<{ type: string; eventId: string }>;
        calls: Array<{ id: string; status: string; connectorId: string; capability: string; input?: unknown; startedAt?: string; finishedAt?: string;
          approval: { status: string; approverId?: string; decidedAt?: string; reason?: string };
          error?: { code: string; message: string; retryable: boolean } }> }>;
      getRun: (runId: string) => Promise<{ id: string; status: string } | undefined>;
      cancelRun?: (input: { runId: string; reason?: string }) => Promise<{ id: string; status: string; outputEvidenceIds: string[]; startedAt?: string; finishedAt?: string; error?: { code: string; message: string; retryable: boolean } }>;
      retryRun?: (input: { runId: string; reason?: string }) => Promise<{ run: { id: string; issueId: string; agentId?: string; status: string; outputEvidenceIds: string[]; startedAt?: string; finishedAt?: string }; connectorCall: { status: string; output?: unknown }; evidence: Array<{ id: string; status: string }>; artifact?: { id: string; kind: string; name: string; uri?: string }; verification?: { id: string; kind: string; status: string; summary: string } }>;
      createSquadRun: (input: { issueId: string; strategy?: "sequential" | "parallel"; squadRunId?: string; parentRunId?: string; idempotencyKey?: string }) => Promise<SquadRunRecord>;
      executeSquadAgent: (input: { squadRunId: string; agentId: string; question: string; targetPath: string; actorId?: string }) => Promise<{ run: SquadChildRunRecord; evidence: Array<{ id: string; status: string }>; squadRun: SquadRunRecord }>;
      summarizeSquadRun: (squadRunId: string) => Promise<{ squadRun: SquadRunRecord; childRuns: SquadChildRunRecord[]; summaryOutputEvidenceIds: string[]; errors: Array<{ agentId: string; runId: string; error: { code: string; message: string; retryable: boolean } }>; contextPackage?: { id: string; digest: string; evidenceRefs: string[]; status: string } }>;
      getLatestSquadStatus: (issueId: string) => ReturnType<NonNullable<Window["dailyDesktop"]>["getSquadStatus"]>;
      getSquadStatus: (squadRunId: string) => Promise<{ squadRun: SquadRunRecord; childRuns: SquadChildRunRecord[]; summaryOutputEvidenceIds: string[] } | undefined>;
      resumeSquadRun?: (input: { squadRunId: string; question: string; targetPath: string; actorId?: string }) => Promise<{ squadRun: SquadRunRecord; childRuns: SquadChildRunRecord[]; summaryOutputEvidenceIds: string[]; contextPackage?: ContextPackageRecord }>;
      retrySquadRun?: (input: { squadRunId: string; question: string; targetPath: string; actorId?: string }) => Promise<{ squadRun: SquadRunRecord; childRuns: SquadChildRunRecord[]; summaryOutputEvidenceIds: string[]; contextPackage?: ContextPackageRecord }>;
      cancelSquadRun?: (input: { squadRunId: string; reason?: string }) => Promise<{ squadRun: SquadRunRecord; childRuns: SquadChildRunRecord[]; summaryOutputEvidenceIds: string[] }>;
      getContextPackage: (contextPackageId: string) => Promise<ContextPackageRecord | undefined>;
      listIssueConflicts?: (issueId: string) => Promise<IssueContextConflictRecord[]>;
      getContextConflictSources?: (input: { contextPackageId: string; conflictId: string }) => Promise<ContextConflictSourcesRecord>;
      recordContextConflict?: (input: { contextPackageId: string; statement: string; findingIds: string[] }) => Promise<ContextPackageRecord>;
      reviewContextConflict?: (input: { contextPackageId: string; conflictId: string; status: "open" | "pending" | "in_review" | "resolved" | "accepted_uncertainty"; resolution?: string; selectedViewId?: string; confidenceAfter?: number }) => Promise<ContextPackageRecord>;
      listLocalIssues: () => Promise<Array<{ id: string; projectId: string; stageId?: string; typeId: string; title: string; description?: string; status: string; agentId?: string; agentIds?: string[]; squadId?: string; customFields: Record<string, unknown>; outputContextPackageIds: string[]; runIds: string[]; updatedAt: string }>>;
      getWorkspace: () => Promise<{ workspace: { id: string; name: string }; projects: Array<{ id: string; name: string; stageIds: string[]; issueTypeIds: string[] }>; stages: Array<{ id: string; name: string; position: number }>; issueTypes: Array<{ id: string; name: string; fieldDefinitions: Array<{ id: string; name: string; label: string; type: string; required: boolean }> }>; workspaceRoot?: string; selectedProjectId?: string }>;
      selectProject: (projectId: string) => Promise<{ workspace: { id: string; name: string }; projects: Array<{ id: string; name: string; stageIds: string[]; issueTypeIds: string[] }>; stages: Array<{ id: string; name: string; position: number }>; issueTypes: Array<{ id: string; name: string; fieldDefinitions: Array<{ id: string; name: string; label: string; type: string; required: boolean }> }>; workspaceRoot?: string; selectedProjectId?: string }>;
      chooseWorkspace: () => Promise<{ workspace: { id: string; name: string }; projects: Array<{ id: string; name: string; stageIds: string[]; issueTypeIds: string[] }>; stages: Array<{ id: string; name: string; position: number }>; issueTypes: Array<{ id: string; name: string; fieldDefinitions: Array<{ id: string; name: string; label: string; type: string; required: boolean }> }>; workspaceRoot?: string; selectedProjectId?: string }>;
      listIssueTypes: (projectId?: string) => Promise<Array<{ id: string; projectId: string; name: string; description?: string; fieldDefinitions: Array<{ id: string; name: string; label: string; type: string; required: boolean }> }>>;
      createIssueType: (input: string | { name: string; projectId?: string }) => Promise<{ id: string; projectId: string; name: string; fieldDefinitions: Array<{ id: string; name: string; label: string; type: string; required: boolean }> }>;
      transitionIssue: (input: { issueId: string; status: "backlog" | "todo" | "in_progress" | "in_review" | "awaiting_approval" | "awaiting_client" | "blocked" | "failed" | "done" | "cancelled" | "superseded" }) => Promise<{ id: string; status: string; updatedAt: string }>;
      updateLocalIssue: (input: { issueId: string; patch: { stageId?: string; title?: string; description?: string; customFields?: Record<string, unknown>; parentIssueId?: string | null; completionCriteria?: Array<{ id: string; description: string; kind: string; required: boolean }> } }) => Promise<Record<string, unknown>>;
      listAgents: () => Promise<DailyAgent[]>;
      createAgent: (input: { name: string; description?: string; instructions: string; skillIds?: string[]; connectorIds: string[]; knowledgeScope?: DailyAgent["knowledgeScope"]; model?: DailyAgent["model"]; budget?: DailyAgent["budget"]; approvalPolicy: DailyAgent["approvalPolicy"]; access: DailyAgent["access"] }) => Promise<DailyAgent>;
      updateAgent: (input: { id: string; patch: { name?: string; description?: string; instructions?: string; skillIds?: string[]; connectorIds?: string[]; knowledgeScope?: DailyAgent["knowledgeScope"]; model?: DailyAgent["model"]; budget?: DailyAgent["budget"]; approvalPolicy?: DailyAgent["approvalPolicy"]; access?: DailyAgent["access"] } }) => Promise<DailyAgent>;
      assignIssueAgents: (input: { issueId: string; agentIds: string[]; strategy?: "sequential" | "parallel" }) => Promise<{ id: string; agentId?: string; agentIds?: string[]; customFields: Record<string, unknown> }>;
      reviewContextPackage: (input: { contextPackageId: string; status: "in_review" | "approved" | "superseded" }) => Promise<{ id: string; status: string; freshness: string }>;
      reviewEvidence: (input: { evidenceId: string; status: "reviewed" | "approved" | "superseded" | "archived"; reason?: string }) => Promise<{ id: string; status: string; reviewedBy?: string }>;
      createMarkdownDeliverable: (input: { issueId: string; contextPackageId: string; title: string }) => Promise<{ id: string; issueId: string; title: string; format: string; content: string; sourceContextPackageIds: string[]; status: string; createdAt: string; updatedAt: string }>;
      listDeliverables: (issueId?: string) => Promise<Array<{ id: string; issueId: string; title: string; format: string; content: string; sourceContextPackageIds: string[]; status: string; createdAt: string; updatedAt: string }>>;
      exportMarkdownDeliverable: (input: { deliverableId: string; title: string }) => Promise<{ canceled: boolean; deliverableId?: string; path?: string }>;
      listAuditRecords: (entityId?: string) => Promise<Array<{ id: string; action: string; entityType: string; entityId: string; issueId?: string; actorId: string; occurredAt: string; details?: Record<string, unknown> }>>;
      createLocalIssue: (input: { projectId?: string; title: string; description: string; typeId: string; stageId?: string; agentId?: string }) => Promise<{ id: string; title: string; description?: string; typeId: string; status: string; projectId: string; agentId?: string; outputContextPackageIds: string[]; runIds: string[] }>;
      listIssueRuns: (issueId: string) => Promise<Array<{
        approval?: { status: string };
        id: string;
        issueId: string;
        agentId?: string;
        runtimeId?: string;
        status: string;
        connectorCallIds: string[];
        outputEvidenceIds: string[];
        trigger: { kind: string; actorId?: string; sourceId?: string };
        createdAt: string;
        updatedAt: string;
        startedAt?: string;
        finishedAt?: string;
        error?: { code: string; message: string; retryable: boolean; details?: unknown };
      }>>;
      listIssueEvidence: (issueId: string) => Promise<Array<{ id: string; sourceRef: { id: string; type: string; uri?: string; location?: { path?: string } }; content?: string; normalizedResult?: unknown; observationType: string; coverage: { status: string; examined?: number; scope?: string }; limitations: string[]; unknowns: string[]; producedAt: string; digest: string; status: string; reviewedBy?: string }>>;
      listArtifacts?: (issueId?: string) => Promise<Array<Record<string, unknown>>>;
      listVerifications?: (issueId?: string) => Promise<Array<Record<string, unknown>>>;
      createSolutionIssue: (input: { sourceIssueId: string; contextPackageId: string; title: string; projectId?: string }) => Promise<{ id: string; identifier: string; name: string }>;
    };
  }
}
