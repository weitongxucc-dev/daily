import type { EvidenceItem, Issue, IssueStatus, RunRecord } from "./types";

export function displayStatus(status: string): string {
  const labels: Record<string, string> = {
    backlog: "待规划",
    todo: "待处理",
    in_progress: "进行中",
    in_review: "审核中",
    awaiting_approval: "待批准",
    awaiting_client: "待客户反馈",
    blocked: "受阻",
    failed: "失败",
    done: "已完成",
    completed: "已完成",
    cancelled: "已取消",
    superseded: "已替代",
    running: "执行中",
    queued: "排队中",
    deferred: "已暂缓",
    dispatched: "已派发",
    captured: "已采集",
    normalized: "已整理",
    inconclusive: "结果未定",
    approved: "已批准",
    draft: "草稿",
    reviewed: "已审核",
    archived: "已归档",
    pending: "待处理",
    resolved: "已解决",
    accepted_uncertainty: "已接受不确定性",
    open: "待解决",
    succeeded: "成功",
    success: "成功",
    passed: "通过",
  };
  return labels[status] ?? status;
}

export function mapLocalIssue(
  issue: {
    id: string;
    projectId?: string;
    parentIssueId?: string;
    inputContextPackageIds?: string[];
    artifactIds?: string[];
    stageId?: string;
    typeId: string;
    title: string;
    description?: string;
    status: string;
    agentId?: string;
    agentIds?: string[];
    squadId?: string;
    customFields?: Record<string, unknown>;
    completionCriteria?: Array<{ id: string; description: string; kind: string; required: boolean }>;
    outputContextPackageIds: string[];
  },
  agents: Array<{ id: string; name: string }> = [],
): Issue {
  const assignedAgent = issue.agentId ? agents.find((agent) => agent.id === issue.agentId) : undefined;
  return {
    id: issue.id,
    typeId: issue.typeId,
    projectId: issue.projectId,
    parentIssueId: issue.parentIssueId,
    inputContextPackageIds: issue.inputContextPackageIds,
    outputContextPackageIds: issue.outputContextPackageIds,
    artifactIds: issue.artifactIds,
    customFields: issue.customFields,
    completionCriteria: issue.completionCriteria,
    stageId: issue.stageId,
    rawStatus: issue.status,
    agentId: issue.agentId,
    agentIds: issue.agentIds,
    squadId: issue.squadId,
    squadStrategy:
      issue.customFields?.squadStrategy === "sequential" || issue.customFields?.squadStrategy === "parallel"
        ? issue.customFields.squadStrategy
        : undefined,
    title: issue.title,
    type: formatIssueType(issue.typeId),
    owner: assignedAgent?.name ?? issue.agentId ?? "未指派",
    description: issue.description ?? "",
  };
}

export function formatIssueType(typeId: string): string {
  const labels: Record<string, string> = {
    research: "调研",
    diagnosis: "问题诊断",
    solution: "方案设计",
  };
  return labels[typeId] ?? typeId;
}

export function mapEvidence(
  items: Array<{
    id: string;
    sourceRef: { id: string; uri?: string; location?: { path?: string } };
    content?: string;
    observationType: string;
    status: string;
    producedAt: string;
  }>,
): EvidenceItem[] {
  return items.map((item) => ({
    id: item.id,
    title: item.content ?? `证据来源 ${item.sourceRef.id}`,
    source: item.sourceRef.location?.path ?? item.sourceRef.uri ?? item.sourceRef.id,
    kind: item.observationType,
    status: item.status,
    producedAt: item.producedAt,
  }));
}

export function formatRunTime(value?: string): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN", { hour12: false });
}

export function runAgentName(run: RunRecord, agents: Array<{ id: string; name: string }>): string {
  return agentName(run.agentId, agents);
}

export function agentName(agentId: string | undefined, agents: Array<{ id: string; name: string }>): string {
  return (agentId && agents.find((agent) => agent.id === agentId)?.name) ?? agentId ?? "未记录";
}

export const issueStatuses = [
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "awaiting_approval",
  "awaiting_client",
  "blocked",
  "failed",
  "done",
  "cancelled",
  "superseded",
] as const satisfies readonly IssueStatus[];
