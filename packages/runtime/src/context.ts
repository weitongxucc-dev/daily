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
    const findings: Finding[] = input.evidence.map((evidence) => ({
      id: `finding-${evidence.id}`,
      statement: evidence.content ?? `Evidence captured from ${evidence.sourceRef.name ?? evidence.sourceRef.id}`,
      evidenceIds: [evidence.id],
      observationType: evidence.observationType,
      confidence: evidence.confidence,
      agentId: input.createdBy,
      runId: input.runId,
    }));
    const conclusionSources: ConclusionSource[] = findings.map((finding) => ({
      id: `${input.id}:source:${finding.id}`,
      conclusionId: finding.id,
      evidenceIds: [...finding.evidenceIds],
      contextPackageId: input.id,
      agentId: finding.agentId,
      runId: finding.runId,
    }));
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
