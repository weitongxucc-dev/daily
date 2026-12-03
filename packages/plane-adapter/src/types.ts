export type PlaneIssueStatus = "backlog" | "todo" | "in_progress" | "in_review" | "blocked" | "done" | "cancelled";

export interface PlaneIssue {
  id: string;
  projectId: string;
  identifier: string;
  name: string;
  description?: string;
  status: PlaneIssueStatus;
  updatedAt: string;
  customProperties?: Record<string, unknown>;
}

export interface PlaneIssueCreateInput {
  projectId: string;
  name: string;
  description?: string;
  status?: PlaneIssueStatus;
  customProperties?: Record<string, unknown>;
}

export interface PlaneIssueUpdateInput {
  name?: string;
  description?: string;
  status?: PlaneIssueStatus;
  customProperties?: Record<string, unknown>;
}

export interface PlaneWebhookEvent {
  version: "v2";
  deliveryId: string;
  eventId: string;
  entityId: string;
  entityType: string;
  event: string;
  workspaceId: string;
  data: Record<string, unknown>;
  previousAttributes: Record<string, unknown>;
}

export interface PlaneAdapterConfig {
  baseUrl: string;
  workspaceSlug: string;
  apiKey?: string;
}

export interface PlaneApiClient {
  listIssues(projectId: string): Promise<PlaneIssue[]>;
  createIssue(input: PlaneIssueCreateInput): Promise<PlaneIssue>;
  updateIssue(issueId: string, input: PlaneIssueUpdateInput): Promise<PlaneIssue>;
}
