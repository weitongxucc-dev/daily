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
    approvalPolicy: { default: "none" | "human" | "rule"; highRiskActions: string[]; allowAgentToCreateIssues: boolean };
    access: "owner_only" | "workspace" | "selected_members";
    version: number;
    createdAt: string;
    updatedAt: string;
  }

  interface PlaneConnectionStatus {
    configured: boolean;
    baseUrl?: string;
    workspaceSlug?: string;
    projectId?: string;
    user?: { id: string; email?: string; displayName?: string };
    projects?: Array<{ id: string; identifier: string; name: string; description?: string }>;
    error?: string;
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

  interface Window {
    dailyDesktop?: {
      getRuntime: () => Promise<{
        platform: string;
        version: string;
        mode: string;
      }>;
      getPlaneConnection: () => Promise<PlaneConnectionStatus>;
      listPlaneIssues: (projectId?: string) => Promise<Array<{ id: string; projectId: string; identifier: string; name: string; description?: string; status: string; priority?: string; updatedAt: string }>>;
      getPlaneIssue: (input: { issueId: string; projectId?: string }) => Promise<{ id: string; projectId: string; identifier: string; name: string; description?: string; status: string; priority?: string; updatedAt: string }>;
      listPlaneComments: (input: { issueId: string; projectId?: string }) => Promise<Array<{ id: string; workItemId: string; commentHtml: string; commentText?: string; actorId?: string; createdAt: string; externalId?: string; externalSource?: string }>>;
      addPlaneComment: (input: { issueId: string; text: string; projectId?: string }) => Promise<{ id: string; workItemId: string; commentHtml: string; commentText?: string; createdAt: string; externalId?: string; externalSource?: string }>;
      connectPlane: (input: { baseUrl: string; workspaceSlug: string; apiKey: string; projectId?: string }) => Promise<PlaneConnectionStatus>;
      getReaCliConfig: () => Promise<ReaCliSettings>;
      configureReaCli: (input: { command: string; args?: string[]; cwd?: string; timeoutMs?: number; maxOutputBytes?: number; env?: Record<string, string> }) => Promise<ReaCliSettings>;
      checkReaHealth: () => Promise<ReaHealthStatus>;
      startRun: (input: { issueId: string; question: string; targetPath: string; planeIssueId?: string }) => Promise<{
        run: { id: string; issueId: string; agentId?: string; status: string; outputEvidenceIds: string[]; startedAt?: string; finishedAt?: string };
        connectorCall: { status: string };
        evidence: Array<{ id: string; status: string }>;
        contextPackage: { id: string; digest: string; evidenceRefs: string[]; status: string };
      }>;
      getRun: (runId: string) => Promise<{ id: string; status: string } | undefined>;
      createSquadRun: (input: { issueId: string; strategy?: "sequential" | "parallel"; squadRunId?: string; parentRunId?: string; idempotencyKey?: string }) => Promise<SquadRunRecord>;
      executeSquadAgent: (input: { squadRunId: string; agentId: string; question: string; targetPath: string; actorId?: string }) => Promise<{ run: SquadChildRunRecord; evidence: Array<{ id: string; status: string }>; squadRun: SquadRunRecord }>;
      summarizeSquadRun: (squadRunId: string) => Promise<{ squadRun: SquadRunRecord; childRuns: SquadChildRunRecord[]; summaryOutputEvidenceIds: string[]; errors: Array<{ agentId: string; runId: string; error: { code: string; message: string; retryable: boolean } }>; contextPackage: { id: string; digest: string; evidenceRefs: string[]; status: string } }>;
      getSquadStatus: (squadRunId: string) => Promise<{ squadRun: SquadRunRecord; childRuns: SquadChildRunRecord[]; summaryOutputEvidenceIds: string[] } | undefined>;
      getContextPackage: (contextPackageId: string) => Promise<{ id: string; digest: string; evidenceRefs: string[]; status: string } | undefined>;
      listLocalIssues: () => Promise<Array<{ id: string; projectId: string; typeId: string; title: string; description?: string; status: string; agentId?: string; agentIds?: string[]; squadId?: string; customFields: Record<string, unknown>; outputContextPackageIds: string[]; runIds: string[]; updatedAt: string }>>;
      getWorkspace: () => Promise<{ workspace: { id: string; name: string }; projects: Array<{ id: string; name: string; stageIds: string[]; issueTypeIds: string[] }>; stages: Array<{ id: string; name: string; position: number }>; issueTypes: Array<{ id: string; name: string; fieldDefinitions: Array<{ id: string; name: string; label: string; type: string; required: boolean }> }>; workspaceRoot?: string }>;
      chooseWorkspace: () => Promise<{ workspaceRoot?: string }>;
      listIssueTypes: (projectId?: string) => Promise<Array<{ id: string; projectId: string; name: string; description?: string; fieldDefinitions: Array<{ id: string; name: string; label: string; type: string; required: boolean }> }>>;
      createIssueType: (name: string) => Promise<{ id: string; projectId: string; name: string; fieldDefinitions: Array<{ id: string; name: string; label: string; type: string; required: boolean }> }>;
      listAgents: () => Promise<DailyAgent[]>;
      createAgent: (input: { name: string; description?: string; instructions: string; skillIds?: string[]; connectorIds: string[]; knowledgeScope?: DailyAgent["knowledgeScope"]; approvalPolicy: DailyAgent["approvalPolicy"]; access: DailyAgent["access"] }) => Promise<DailyAgent>;
      updateAgent: (input: { id: string; patch: { name?: string; description?: string; instructions?: string; skillIds?: string[]; connectorIds?: string[]; knowledgeScope?: DailyAgent["knowledgeScope"]; approvalPolicy?: DailyAgent["approvalPolicy"]; access?: DailyAgent["access"] } }) => Promise<DailyAgent>;
      assignIssueAgents: (input: { issueId: string; agentIds: string[]; strategy?: "sequential" | "parallel" }) => Promise<{ id: string; agentId?: string; agentIds?: string[]; customFields: Record<string, unknown> }>;
      reviewContextPackage: (input: { contextPackageId: string; status: "in_review" | "approved" | "superseded" }) => Promise<{ id: string; status: string; freshness: string }>;
      reviewEvidence: (input: { evidenceId: string; status: "reviewed" | "approved" | "superseded" | "archived"; reason?: string }) => Promise<{ id: string; status: string; reviewedBy?: string }>;
      createMarkdownDeliverable: (input: { issueId: string; contextPackageId: string; title: string }) => Promise<{ id: string; issueId: string; title: string; format: string; content: string; sourceContextPackageIds: string[]; status: string; createdAt: string; updatedAt: string }>;
      listDeliverables: (issueId?: string) => Promise<Array<{ id: string; issueId: string; title: string; format: string; content: string; sourceContextPackageIds: string[]; status: string; createdAt: string; updatedAt: string }>>;
      exportMarkdownDeliverable: (input: { deliverableId: string; title: string }) => Promise<{ canceled: boolean; deliverableId?: string; path?: string }>;
      listAuditRecords: (entityId?: string) => Promise<Array<{ id: string; action: string; entityType: string; entityId: string; issueId?: string; actorId: string; occurredAt: string; details?: Record<string, unknown> }>>;
      createLocalIssue: (input: { title: string; description: string; typeId: string; stageId?: string; agentId?: string }) => Promise<{ id: string; title: string; description?: string; typeId: string; status: string; projectId: string; agentId?: string; outputContextPackageIds: string[]; runIds: string[] }>;
      listIssueRuns: (issueId: string) => Promise<Array<{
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
      createSolutionIssue: (input: { sourceIssueId: string; contextPackageId: string; title: string; projectId?: string }) => Promise<{ id: string; identifier: string; name: string }>;
    };
  }
}
