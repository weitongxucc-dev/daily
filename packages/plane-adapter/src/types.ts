export type {
  PlaneBaseIssue,
  PlaneIssue as PlaneSourceIssue,
  PlaneProject as PlaneSourceProject,
  PlaneWorkspace as PlaneSourceWorkspace,
} from "../../plane-reuse/src/index.ts";

export type PlaneIssueStatus = "backlog" | "todo" | "in_progress" | "in_review" | "blocked" | "done" | "cancelled";

export type PlaneStateGroup = "backlog" | "unstarted" | "started" | "completed" | "cancelled" | "triage";

export interface PlaneIssue {
  id: string;
  projectId: string;
  identifier: string;
  name: string;
  description?: string;
  status: PlaneIssueStatus;
  stateId?: string;
  stateGroup?: PlaneStateGroup;
  priority?: "urgent" | "high" | "medium" | "low" | "none" | string;
  assigneeIds?: string[];
  labelIds?: string[];
  typeId?: string;
  parentId?: string;
  externalId?: string;
  externalSource?: string;
  descriptionHtml?: string;
  customFields?: Record<string, unknown>;
  updatedAt: string;
  customProperties?: Record<string, unknown>;
}

export interface PlaneIssueCreateInput {
  projectId: string;
  name: string;
  description?: string;
  status?: PlaneIssueStatus;
  stateId?: string;
  state?: string;
  priority?: "urgent" | "high" | "medium" | "low" | "none" | string;
  assigneeIds?: string[];
  labelIds?: string[];
  typeId?: string;
  parentId?: string;
  externalId?: string;
  externalSource?: string;
  customFields?: Record<string, unknown>;
  customProperties?: Record<string, unknown>;
}

export interface PlaneIssueUpdateInput {
  projectId?: string;
  name?: string;
  description?: string;
  status?: PlaneIssueStatus;
  stateId?: string;
  state?: string;
  priority?: "urgent" | "high" | "medium" | "low" | "none" | string;
  assigneeIds?: string[];
  labelIds?: string[];
  typeId?: string;
  parentId?: string;
  externalId?: string;
  externalSource?: string;
  customFields?: Record<string, unknown>;
  customProperties?: Record<string, unknown>;
}

export interface PlaneComment {
  id: string;
  workItemId: string;
  commentHtml: string;
  commentText?: string;
  actorId?: string;
  createdAt: string;
  updatedAt?: string;
  parentId?: string;
  externalId?: string;
  externalSource?: string;
}

export interface PlaneCommentCreateInput {
  projectId: string;
  workItemId: string;
  commentHtml: string;
  access?: "INTERNAL" | "EXTERNAL";
  parentId?: string;
  externalId: string;
  externalSource: string;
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
  getIssue(projectId: string, issueId: string): Promise<PlaneIssue>;
  listComments(projectId: string, issueId: string): Promise<PlaneComment[]>;
  upsertComment(input: PlaneCommentCreateInput): Promise<PlaneComment>;
  createIssue(input: PlaneIssueCreateInput): Promise<PlaneIssue>;
  updateIssue(issueId: string, input: PlaneIssueUpdateInput): Promise<PlaneIssue>;
}
