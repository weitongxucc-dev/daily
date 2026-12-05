import type {
  PlaneAdapterConfig,
  PlaneApiClient,
  PlaneIssue,
  PlaneIssueCreateInput,
  PlaneIssueUpdateInput,
  PlaneStateGroup,
  PlaneComment,
  PlaneCommentCreateInput,
} from "./types.ts";

export interface PlaneProject {
  id: string;
  identifier: string;
  name: string;
  description?: string;
}

export interface PlaneCurrentUser {
  id: string;
  email?: string;
  displayName?: string;
}

interface PlanePage<T> {
  results?: T[];
  next?: string | null;
}

interface PlaneWorkItemResponse {
  id: string;
  project_id: string;
  identifier: string;
  name: string;
  description_html?: string;
  description_stripped?: string;
  state_id?: string;
  state_group?: PlaneStateGroup;
  priority?: string;
  assignee_ids?: string[];
  label_ids?: string[];
  type_id?: string;
  parent_id?: string;
  external_id?: string;
  external_source?: string;
  custom_fields?: Record<string, unknown>;
  updated_at: string;
}

interface PlaneProjectResponse {
  id: string;
  identifier: string;
  name: string;
  description?: string;
}

interface PlaneCommentResponse {
  id: string;
  work_item_id: string;
  comment_html: string;
  comment_stripped?: string;
  actor_id?: string;
  created_at: string;
  updated_at?: string;
  parent_id?: string;
  external_id?: string;
  external_source?: string;
}

interface PlaneUserResponse {
  id: string;
  email?: string;
  display_name?: string;
  displayName?: string;
}

export interface PlaneFetch {
  (input: string, init?: RequestInit): Promise<Response>;
}

export class PlaneApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly type?: string;
  readonly retryAfterMs?: number;

  constructor(input: { status: number; code?: string; type?: string; detail?: string; retryAfterMs?: number }) {
    super(input.detail ?? `Plane API request failed with status ${input.status}`);
    this.name = "PlaneApiError";
    this.status = input.status;
    this.code = input.code;
    this.type = input.type;
    this.retryAfterMs = input.retryAfterMs;
  }
}

export interface PlaneHttpClientOptions extends PlaneAdapterConfig {
  fetchImpl?: PlaneFetch;
  maxRetries?: number;
}

const stateGroupToStatus: Record<PlaneStateGroup, PlaneIssue["status"]> = {
  backlog: "backlog",
  unstarted: "todo",
  started: "in_progress",
  completed: "done",
  cancelled: "cancelled",
  triage: "todo",
};

function encodePath(value: string): string {
  return encodeURIComponent(value);
}

function toPlaneIssue(item: PlaneWorkItemResponse): PlaneIssue {
  const stateGroup = item.state_group;
  return {
    id: item.id,
    projectId: item.project_id,
    identifier: item.identifier,
    name: item.name,
    description: item.description_stripped,
    descriptionHtml: item.description_html,
    status: stateGroup ? stateGroupToStatus[stateGroup] : "todo",
    stateId: item.state_id,
    stateGroup,
    priority: item.priority,
    assigneeIds: item.assignee_ids,
    labelIds: item.label_ids,
    typeId: item.type_id,
    parentId: item.parent_id,
    externalId: item.external_id,
    externalSource: item.external_source,
    customFields: item.custom_fields,
    updatedAt: item.updated_at,
  };
}

function toDescriptionHtml(description: string | undefined): string | undefined {
  if (description === undefined) return undefined;
  return `<p>${description.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\n", "<br>")}</p>`;
}

export class PlaneHttpClient implements PlaneApiClient {
  private readonly baseUrl: string;
  private readonly workspaceSlug: string;
  private readonly apiKey: string;
  private readonly fetchImpl: PlaneFetch;
  private readonly maxRetries: number;

  constructor(options: PlaneHttpClientOptions) {
    if (!options.apiKey) throw new Error("Plane API key is required");
    this.baseUrl = options.baseUrl.replace(/\/$/, "");
    this.workspaceSlug = options.workspaceSlug;
    this.apiKey = options.apiKey;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.maxRetries = options.maxRetries ?? 2;
  }

  async getCurrentUser(): Promise<PlaneCurrentUser> {
    const response = await this.request<PlaneUserResponse>("/api/v2/users/me/");
    return { id: response.id, email: response.email, displayName: response.display_name ?? response.displayName };
  }

  async getWorkspace(): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>(`/api/v2/workspaces/${encodePath(this.workspaceSlug)}/`);
  }

  async listProjects(): Promise<PlaneProject[]> {
    const page = await this.request<PlanePage<PlaneProjectResponse>>(
      `/api/v2/workspaces/${encodePath(this.workspaceSlug)}/projects/`,
    );
    return (page.results ?? []).map((project) => ({
      id: project.id,
      identifier: project.identifier,
      name: project.name,
      description: project.description,
    }));
  }

  async listIssues(projectId: string): Promise<PlaneIssue[]> {
    const page = await this.request<PlanePage<PlaneWorkItemResponse>>(
      `/api/v2/workspaces/${encodePath(this.workspaceSlug)}/projects/${encodePath(projectId)}/work-items/?fields=all`,
    );
    return (page.results ?? []).map(toPlaneIssue);
  }

  async getIssue(projectId: string, issueId: string): Promise<PlaneIssue> {
    const item = await this.request<PlaneWorkItemResponse>(
      `/api/v2/workspaces/${encodePath(this.workspaceSlug)}/projects/${encodePath(projectId)}/work-items/${encodePath(issueId)}/?fields=all`,
    );
    return toPlaneIssue(item);
  }

  async listComments(projectId: string, issueId: string): Promise<PlaneComment[]> {
    const page = await this.request<PlanePage<PlaneCommentResponse>>(
      `/api/v2/workspaces/${encodePath(this.workspaceSlug)}/projects/${encodePath(projectId)}/work-items/${encodePath(issueId)}/comments/?fields=all`,
    );
    return (page.results ?? []).map(toPlaneComment);
  }

  async upsertComment(input: PlaneCommentCreateInput): Promise<PlaneComment> {
    const comment = await this.request<PlaneCommentResponse>(
      `/api/v2/workspaces/${encodePath(this.workspaceSlug)}/projects/${encodePath(input.projectId)}/work-items/${encodePath(input.workItemId)}/comments/upsert/`,
      {
        method: "POST",
        body: JSON.stringify({
          comment_html: input.commentHtml,
          access: input.access,
          parent_id: input.parentId,
          external_id: input.externalId,
          external_source: input.externalSource,
        }),
      },
    );
    return toPlaneComment(comment);
  }

  async createIssue(input: PlaneIssueCreateInput): Promise<PlaneIssue> {
    const body: Record<string, unknown> = {
      name: input.name,
      description_html: toDescriptionHtml(input.description),
      state_id: input.stateId,
      state: input.state,
      priority: input.priority,
      assignee_ids: input.assigneeIds,
      label_ids: input.labelIds,
      type_id: input.typeId,
      parent_id: input.parentId,
      external_id: input.externalId,
      external_source: input.externalSource,
      custom_fields: input.customFields,
    };
    return toPlaneIssue(await this.request<PlaneWorkItemResponse>(
      `/api/v2/workspaces/${encodePath(this.workspaceSlug)}/projects/${encodePath(input.projectId)}/work-items/`,
      { method: "POST", body: JSON.stringify(removeUndefined(body)) },
    ));
  }

  async updateIssue(issueId: string, input: PlaneIssueUpdateInput): Promise<PlaneIssue> {
    if (!input.projectId) throw new Error("Plane projectId is required when updating an issue");
    const body: Record<string, unknown> = {
      name: input.name,
      description_html: toDescriptionHtml(input.description),
      state_id: input.stateId,
      state: input.state,
      priority: input.priority,
      assignee_ids: input.assigneeIds,
      label_ids: input.labelIds,
      type_id: input.typeId,
      parent_id: input.parentId,
      external_id: input.externalId,
      external_source: input.externalSource,
      custom_fields: input.customFields,
    };
    const current = await this.request<PlaneWorkItemResponse>(
      `/api/v2/workspaces/${encodePath(this.workspaceSlug)}/projects/${encodePath(input.projectId ?? "")}/work-items/${encodePath(issueId)}/`,
      { method: "PATCH", body: JSON.stringify(removeUndefined(body)) },
    );
    return toPlaneIssue(current);
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    let attempt = 0;
    while (true) {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "X-Api-Key": this.apiKey,
          ...init.headers,
        },
      });
      if (response.ok) {
        if (response.status === 204) return undefined as T;
        return (await response.json()) as T;
      }

      const payload = await response.json().catch(() => ({})) as { code?: string; type?: string; detail?: string };
      const retryAfter = Number(response.headers.get("retry-after"));
      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt >= this.maxRetries) {
        throw new PlaneApiError({
          status: response.status,
          code: payload.code,
          type: payload.type,
          detail: payload.detail,
          retryAfterMs: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined,
        });
      }
      const delay = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 250 * (attempt + 1);
      await new Promise((resolve) => setTimeout(resolve, delay));
      attempt += 1;
    }
  }
}

function removeUndefined(input: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
}

function toPlaneComment(comment: PlaneCommentResponse): PlaneComment {
  return {
    id: comment.id,
    workItemId: comment.work_item_id,
    commentHtml: comment.comment_html,
    commentText: comment.comment_stripped,
    actorId: comment.actor_id,
    createdAt: comment.created_at,
    updatedAt: comment.updated_at,
    parentId: comment.parent_id,
    externalId: comment.external_id,
    externalSource: comment.external_source,
  };
}
