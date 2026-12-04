import { createHash } from "node:crypto";
import type { ContextPackage, Evidence, Finding, Id, ISODateTime } from "../../contracts/src/index.ts";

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
    }));
    const digest = createHash("sha256").update(JSON.stringify({ issueId: input.issueId, objective: input.objective, evidence: input.evidence.map((item) => item.digest) })).digest("hex");
    const contextPackage: ContextPackage = {
      id: input.id,
      version: 1,
      sourceIssueIds: [input.issueId],
      objective: input.objective,
      problemDefinition: input.objective,
      observations: input.evidence.map((item) => item.id),
      evidenceRefs: input.evidence.map((item) => item.id),
      hypotheses: [],
      findings,
      contradictions: [],
      constraints: [],
      unresolvedQuestions: input.evidence.flatMap((item) => item.unknowns),
      recommendations: [],
      confidence: averageConfidence(input.evidence),
      freshness: "current",
      status: "draft",
      digest,
      createdBy: input.createdBy,
      createdAt: input.createdAt,
    };
    return this.store.save(contextPackage);
  }
}

function averageConfidence(evidence: readonly Evidence[]): number | undefined {
  const values = evidence.map((item) => item.confidence).filter((value): value is number => typeof value === "number");
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : undefined;
}
