export type Desktop = NonNullable<Window["dailyDesktop"]>;
export type IssueStatus = Parameters<Desktop["transitionIssue"]>[0]["status"];
export type IssuePatch = Parameters<Desktop["updateLocalIssue"]>[0]["patch"];
export type ConnectorStatus = Awaited<ReturnType<Desktop["listConnectors"]>>[number];
export type Workspace = Awaited<ReturnType<Desktop["getWorkspace"]>>;
type WorkspaceIssueType = Workspace["issueTypes"][number];
export type IssueType = Omit<WorkspaceIssueType, "fieldDefinitions"> & {
  fieldDefinitions: Array<WorkspaceIssueType["fieldDefinitions"][number] & { options?: string[] }>;
  completionCriteria?: IssuePatch["completionCriteria"];
};

export type View = "overview" | "issue" | "evidence" | "deliverable";

export type Issue = {
  id: string;
  typeId?: string;
  projectId?: string;
  parentIssueId?: string;
  outputContextPackageIds?: string[];
  inputContextPackageIds?: string[];
  artifactIds?: string[];
  customFields?: Record<string, unknown>;
  completionCriteria?: Array<{ id: string; description: string; kind: string; required: boolean }>;
  stageId?: string;
  rawStatus?: string;
  agentId?: string;
  agentIds?: string[];
  squadId?: string;
  squadStrategy?: "sequential" | "parallel";
  title: string;
  type: string;
  owner: string;
  description: string;
};

export type SquadState = {
  squadRun: SquadRunRecord;
  childRuns: SquadChildRunRecord[];
  summaryOutputEvidenceIds: string[];
};

export type EvidenceItem = {
  id: string;
  title: string;
  source: string;
  kind: string;
  status: string;
  producedAt?: string;
};

export type RunRecord = Awaited<ReturnType<Desktop["listIssueRuns"]>>[number] & { squadRunId?: string };

export type GitHubDeliveryInput = {
  capability: "create_branch" | "create_pull_request" | "get_checks";
  repository: string;
  branch?: string;
  baseRef?: string;
  title?: string;
  body?: string;
  head?: string;
  base?: string;
  ref?: string;
};

export type DeliveryArtifact = { id: string; kind: string; name: string; uri?: string };
export type DeliveryVerification = { id: string; kind: string; status: string; summary: string };

export type DeliverableRecord = {
  id: string;
  issueId: string;
  title: string;
  format: string;
  content: string;
  sourceContextPackageIds: string[];
  status: string;
  createdAt: string;
  updatedAt: string;
};

export type AgentFormInput = {
  name: string;
  description?: string;
  instructions: string;
  connectorIds: string[];
  model?: { provider: string; model: string; temperature?: number };
  budget?: { maxTokens?: number };
  access: DailyAgent["access"];
  approvalPolicy: DailyAgent["approvalPolicy"];
};
