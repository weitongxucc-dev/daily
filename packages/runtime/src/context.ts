import { createHash } from "node:crypto";
import type { AuditRecord, AuditStore } from "./audit.ts";
import type {
  ConfidenceChange,
  ConflictReview,
  ConflictReviewStatus,
  ConflictView,
  ConclusionSource,
  ContextPackage,
  Contradiction,
  Evidence,
  Finding,
  Id,
  ISODateTime,
  Run,
} from "../../contracts/src/index.ts";

export interface ContextPackageStore {
  save(contextPackage: ContextPackage): ContextPackage;
  get(id: Id): ContextPackage | undefined;
}

export interface ContextPackageInput {
  id: Id;
  issueId: Id;
  objective: string;
  evidence: readonly Evidence[];
  createdBy: Id;
  createdAt: ISODateTime;
  runId?: Id;
  evidenceRuns?: readonly Pick<Run, "id" | "agentId" | "outputEvidenceIds">[];
}

/** Input for combining the immutable outputs of multiple agent analyses. */
export interface ContextPackageMergeInput {
  id: Id;
  packages: readonly ContextPackage[];
  objective?: string;
  sourceIssueIds?: readonly Id[];
  createdBy: Id;
  createdAt: ISODateTime;
}

export interface ConflictReviewInput {
  contextPackageId: Id;
  conflictId: Id;
  status: ConflictReviewStatus;
  reviewerId: Id;
  reviewedAt: ISODateTime;
  resolution?: string;
  selectedViewId?: Id;
  confidenceAfter?: number;
  reason?: string;
  reviewId?: Id;
}

/** Creates a traceable draft context package from reviewed evidence. */
export class ContextPackageBuilder {
  private readonly store: ContextPackageStore;

  constructor(store: ContextPackageStore) {
    this.store = store;
  }

  build(input: ContextPackageInput): ContextPackage {
    const findings: Finding[] = [];
    const conclusionSources: ConclusionSource[] = [];
    for (const evidence of input.evidence) {
      const runs = input.evidenceRuns?.filter((run) => run.outputEvidenceIds.includes(evidence.id));
      const sources = runs?.length ? runs : [{ id: input.runId, agentId: input.createdBy }];
      const statements = evidenceStatements(evidence);
      for (const [index, statement] of statements.entries()) {
        const id = index === 0 ? `finding-${evidence.id}` : `finding-${evidence.id}-${index + 1}`;
        findings.push({ id, statement, evidenceIds: [evidence.id], observationType: evidence.observationType,
          confidence: evidence.confidence, agentId: sources[0].agentId, runId: sources[0].id });
        for (const [sourceIndex, source] of sources.entries()) {
          conclusionSources.push({
            id: `${input.id}:source:${id}:${sourceIndex}`, conclusionId: id, evidenceIds: [evidence.id],
            contextPackageId: input.id, agentId: source.agentId, runId: source.id,
          });
        }
      }
    }
    const digest = digestFor({ issueId: input.issueId, objective: input.objective, evidence: input.evidence.map((item) => item.digest) });
    const contextPackage: ContextPackage = {
      id: input.id,
      version: 1,
      sourceIssueIds: [input.issueId],
      sourceContextPackageIds: [],
      objective: input.objective,
      problemDefinition: input.objective,
      observations: input.evidence.map((item) => item.id),
      evidenceRefs: input.evidence.map((item) => item.id),
      hypotheses: [],
      findings,
      contradictions: [],
      conclusionSources,
      conflictingViews: [],
      conflictReviews: [],
      constraints: [],
      unresolvedQuestions: input.evidence.flatMap((item) => item.unknowns),
      recommendations: [],
      confidence: averageConfidence(input.evidence),
      confidenceHistory: [],
      freshness: "current",
      status: "draft",
      digest,
      createdBy: input.createdBy,
      createdAt: input.createdAt,
    };
    return this.store.save(contextPackage);
  }

  /** Combines agent-produced Context Packages while retaining each package as a source. */
  merge(input: ContextPackageMergeInput): ContextPackage {
    const sourceIssueIds = unique([
      ...(input.sourceIssueIds ?? []),
      ...input.packages.flatMap((item) => item.sourceIssueIds),
    ]);
    const sourceContextPackageIds = unique(input.packages.map((item) => item.id));
    const findings: Finding[] = [];
    const conclusionSources: ConclusionSource[] = [];
    const contradictions: Contradiction[] = [];
    const conflictingViews: ConflictView[] = [];
    const conflictReviews: ConflictReview[] = [];
    const confidenceHistory: ConfidenceChange[] = [];
    const evidenceRefs: Id[] = [];
    const observations: Id[] = [];
    const hypotheses: Id[] = [];
    const constraints: string[] = [];
    const unresolvedQuestions: string[] = [];
    const recommendations: string[] = [];
    const usedFindingIds = new Set<Id>();
    const usedConflictIds = new Set<Id>();

    for (const source of input.packages) {
      evidenceRefs.push(...source.evidenceRefs);
      observations.push(...source.observations);
      hypotheses.push(...source.hypotheses);
      constraints.push(...source.constraints);
      unresolvedQuestions.push(...source.unresolvedQuestions);
      recommendations.push(...source.recommendations);
      confidenceHistory.push(...(source.confidenceHistory ?? []));

      for (const originalFinding of source.findings) {
        const findingId = usedFindingIds.has(originalFinding.id) ? `${source.id}:${originalFinding.id}` : originalFinding.id;
        usedFindingIds.add(findingId);
        const finding = { ...originalFinding, id: findingId, evidenceIds: [...originalFinding.evidenceIds] };
        findings.push(finding);
        const sourceRecords = (source.conclusionSources ?? []).filter((item) => item.conclusionId === originalFinding.id);
        if (sourceRecords.length === 0) {
          conclusionSources.push({
            id: `${input.id}:source:${source.id}:${findingId}`,
            conclusionId: findingId,
            evidenceIds: [...finding.evidenceIds],
            contextPackageId: source.id,
            agentId: finding.agentId,
            runId: finding.runId,
          });
        } else {
          for (const record of sourceRecords) {
            conclusionSources.push({
              ...record,
              id: `${input.id}:source:${source.id}:${record.id}`,
              conclusionId: findingId,
              evidenceIds: [...record.evidenceIds],
              contextPackageId: record.contextPackageId ?? source.id,
            });
          }
        }
      }

      for (const originalContradiction of source.contradictions) {
        const conflictId = usedConflictIds.has(originalContradiction.id) ? `${source.id}:${originalContradiction.id}` : originalContradiction.id;
        usedConflictIds.add(conflictId);
        const sourceViews = (source.conflictingViews ?? []).filter((item) => item.conflictId === originalContradiction.id);
        const viewIds = sourceViews.map((view) => view.id);
        contradictions.push({ ...originalContradiction, id: conflictId, evidenceIds: [...originalContradiction.evidenceIds], viewIds: viewIds.length ? viewIds : (originalContradiction.viewIds ? [...originalContradiction.viewIds] : undefined) });
        for (const view of sourceViews) {
          conflictingViews.push({ ...view, conflictId, evidenceIds: [...view.evidenceIds] });
        }
        for (const review of (source.conflictReviews ?? []).filter((item) => item.conflictId === originalContradiction.id)) {
          conflictReviews.push({ ...review, conflictId });
        }
      }
    }

    const confidenceValues = input.packages.map((item) => item.confidence).filter((value): value is number => typeof value === "number");
    const contextPackage: ContextPackage = {
      id: input.id,
      version: 1,
      sourceIssueIds,
      sourceContextPackageIds,
      objective: input.objective ?? input.packages.find((item) => item.objective)?.objective,
      problemDefinition: input.objective ?? input.packages.find((item) => item.problemDefinition)?.problemDefinition,
      observations: unique(observations),
      evidenceRefs: unique(evidenceRefs),
      hypotheses: unique(hypotheses),
      findings,
      contradictions,
      conclusionSources,
      conflictingViews,
      conflictReviews,
      constraints: unique(constraints),
      unresolvedQuestions: unique(unresolvedQuestions),
      recommendations: unique(recommendations),
      confidence: confidenceValues.length ? confidenceValues.reduce((sum, value) => sum + value, 0) / confidenceValues.length : undefined,
      confidenceHistory,
      freshness: input.packages.some((item) => item.freshness === "invalidated") ? "review_recommended" : "current",
      status: "draft",
      digest: digestFor({ sourceContextPackageIds, findings, contradictions, conflictingViews, confidence: confidenceValues }),
      createdBy: input.createdBy,
      createdAt: input.createdAt,
    };
    return this.store.save(contextPackage);
  }

  /** Backwards-compatible descriptive alias for callers that name this operation explicitly. */
  buildMerged(input: ContextPackageMergeInput): ContextPackage {
    return this.merge(input);
  }
}

function evidenceStatements(evidence: Evidence): string[] {
  const result = evidence.normalizedResult;
  if (evidence.sourceRef.type === "local-files" && result && typeof result === "object" &&
      !Array.isArray(result) && Array.isArray(result.files)) {
    const excerpts = result.files.flatMap((file) => {
      if (file && typeof file === "object" && !Array.isArray(file) &&
          typeof file.path === "string" && typeof file.excerpt === "string" && file.excerpt.trim()) {
        return [file.path + "\n" + file.excerpt.trim()];
      }
      return [];
    });
    if (excerpts.length) return excerpts;
  }
  return [evidence.content ?? `Evidence captured from ${evidence.sourceRef.name ?? evidence.sourceRef.id}`];
}

export function unresolvedContextConflicts(context: ContextPackage): Id[] {
  const ids = unique([
    ...context.contradictions.map((item) => item.id),
    ...(context.conflictingViews ?? []).map((item) => item.conflictId),
  ]);
  const decisions = new Map((context.conflictReviews ?? []).map((item) => [item.conflictId, item.status]));
  return ids.filter((id) => {
    const contradiction = context.contradictions.find((item) => item.id === id);
    const status = decisions.get(id) ?? contradiction?.reviewStatus ?? contradiction?.status;
    return status !== "resolved" && status !== "accepted_uncertainty";
  });
}

export function recordContextConflict(
  context: ContextPackage,
  input: { id: Id; statement: string; findingIds: readonly Id[] },
): ContextPackage {
  if (context.status !== "draft" && context.status !== "in_review") throw new Error("只能在待审核的上下文中记录冲突");
  const statement = typeof input.statement === "string" ? input.statement.trim() : "";
  if (!statement || statement.length > 1000) throw new Error("请填写 1 至 1000 字的冲突说明");
  if (!Array.isArray(input.findingIds) || input.findingIds.length !== 2 || input.findingIds[0] === input.findingIds[1])
    throw new Error("请选择两条不同的证据发现");
  const views: ConflictView[] = input.findingIds.map((id, index) => {
    const finding = context.findings.find((item) => item.id === id);
    if (!finding?.evidenceIds.length) throw new Error("所选发现不在此上下文或缺少证据");
    return {
      id: `${input.id}:${index + 1}`, conflictId: input.id, statement: finding.statement,
      evidenceIds: [...finding.evidenceIds], agentId: finding.agentId, runId: finding.runId, confidence: finding.confidence,
    };
  });
  const conflict: Contradiction = {
    id: input.id, statement, evidenceIds: unique(views.flatMap((view) => view.evidenceIds)),
    status: "open", viewIds: views.map((view) => view.id),
  };
  return {
    ...context, version: context.version + 1,
    contradictions: [...context.contradictions, conflict],
    conflictingViews: [...(context.conflictingViews ?? []), ...views],
    digest: digestFor({ previousDigest: context.digest, conflict, views }),
  };
}

/** Applies one human conflict decision and records an append-only audit event. */
export function reviewContextConflict(
  store: ContextPackageStore,
  audit: AuditStore,
  input: ConflictReviewInput,
): ContextPackage {
  const current = store.get(input.contextPackageId);
  if (!current) throw new Error(`Context Package not found: ${input.contextPackageId}`);
  const contradiction = current.contradictions.find((item) => item.id === input.conflictId);
  const hasViews = (current.conflictingViews ?? []).some((item) => item.conflictId === input.conflictId);
  if (!contradiction && !hasViews) throw new Error(`Context conflict not found: ${input.conflictId}`);
  if (current.status === "approved" || current.status === "superseded" || current.status === "archived")
    throw new Error("此上下文的冲突决策已锁定");
  if (!["open", "pending", "in_review", "resolved", "accepted_uncertainty"].includes(input.status))
    throw new Error("无效的冲突审核状态");
  if (input.selectedViewId && !(current.conflictingViews ?? []).some((view) =>
    view.conflictId === input.conflictId && view.id === input.selectedViewId))
    throw new Error("所选观点不属于此冲突");
  if (input.status === "resolved" && !input.selectedViewId && !input.resolution?.trim())
    throw new Error("解决冲突须选择观点或记录理由");
  if (input.status === "accepted_uncertainty" && !input.resolution?.trim())
    throw new Error("接受不确定性须记录理由");

  const previousReview = [...(current.conflictReviews ?? [])].reverse().find((item) => item.conflictId === input.conflictId);
  const previousConfidence = current.confidence;
  const nextConfidence = input.confidenceAfter ?? previousConfidence;
  const review: ConflictReview = {
    id: input.reviewId ?? `${current.id}:conflict-review:${current.version + 1}:${input.conflictId}`,
    conflictId: input.conflictId,
    status: input.status,
    reviewerId: input.reviewerId,
    reviewedAt: input.reviewedAt,
    resolution: input.resolution,
    selectedViewId: input.selectedViewId,
    confidenceBefore: previousConfidence,
    confidenceAfter: nextConfidence,
  };
  const updatedContradictions = current.contradictions.map((item) => item.id === input.conflictId
    ? {
      ...item,
      status: contradictionStatus(input.status, item.status),
      resolution: input.resolution ?? item.resolution,
      confidenceBefore: previousConfidence,
      confidenceAfter: nextConfidence,
      reviewStatus: input.status,
      reviewedBy: input.reviewerId,
      reviewedAt: input.reviewedAt,
    }
    : { ...item, evidenceIds: [...item.evidenceIds], viewIds: item.viewIds ? [...item.viewIds] : undefined });
  const confidenceHistory = [...(current.confidenceHistory ?? [])];
  if (nextConfidence !== previousConfidence) {
    confidenceHistory.push({
      id: review.id,
      previous: previousConfidence,
      next: nextConfidence,
      reason: input.reason ?? input.resolution ?? "Conflict review",
      actorId: input.reviewerId,
      occurredAt: input.reviewedAt,
      conflictId: input.conflictId,
    });
  }
  const updated: ContextPackage = {
    ...current,
    version: current.version + 1,
    contradictions: updatedContradictions,
    conflictReviews: [...(current.conflictReviews ?? []).filter((item) => item.id !== review.id), review],
    confidence: nextConfidence,
    confidenceHistory,
    digest: digestFor({
      previousDigest: current.digest,
      version: current.version + 1,
      conflictReview: review,
      contradictions: updatedContradictions,
      confidence: nextConfidence,
    }),
  };
  const saved = store.save(updated);
  const record: AuditRecord = {
    id: `audit:${review.id}`,
    action: "context.conflict.reviewed",
    entityType: "context_package",
    entityId: current.id,
    issueId: current.sourceIssueIds[0],
    actorId: input.reviewerId,
    occurredAt: input.reviewedAt,
    details: {
      conflictId: input.conflictId,
      previousStatus: previousReview?.status ?? contradiction?.status ?? "open",
      status: input.status,
      previousConfidence: previousConfidence ?? null,
      confidence: nextConfidence ?? null,
      resolution: input.resolution ?? null,
      selectedViewId: input.selectedViewId ?? null,
      reason: input.reason ?? null,
    },
  };
  audit.append(record);
  return saved;
}

/** Short alias for integrations that expose conflict review as a first-class operation. */
export const reviewConflict = reviewContextConflict;

/** Service form of reviewContextConflict for callers that keep the stores together. */
export class ContextConflictReviewService {
  private readonly store: ContextPackageStore;
  private readonly audit: AuditStore;

  constructor(store: ContextPackageStore, audit: AuditStore) {
    this.store = store;
    this.audit = audit;
  }

  review(input: ConflictReviewInput): ContextPackage {
    return reviewContextConflict(this.store, this.audit, input);
  }
}

function contradictionStatus(status: ConflictReviewStatus, previous: Contradiction["status"]): Contradiction["status"] {
  if (status === "resolved" || status === "accepted_uncertainty") return status;
  if (status === "open") return "open";
  return previous;
}

function averageConfidence(evidence: readonly Evidence[]): number | undefined {
  const values = evidence.map((item) => item.confidence).filter((value): value is number => typeof value === "number");
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : undefined;
}

function unique(values: readonly Id[]): Id[] {
  return [...new Set(values)];
}

function digestFor(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
