import { existsSync, readFileSync } from "node:fs";
import {
  isBusinessVerification, isClientFeedback, isDecision, isEngagement, isHypothesis, isProblem, isSolutionSpace,
  type BusinessVerification, type ClientFeedback, type Decision, type Engagement, type Hypothesis,
  type HypothesisContent, type HypothesisReview, type Id, type Problem, type ProblemDecisionDetails,
  type ProblemDefinition, type ProblemResolution, type ProblemStatusRecord, type SolutionSpace,
} from "../../contracts/src/index.ts";
import { aggregateHypothesisReviews } from "./engagement-domain.ts";
import { type Clock, systemClock } from "./index.ts";
import { writeJsonAtomic } from "./json-file.ts";

interface Tables {
  engagements: Engagement;
  problems: Problem;
  hypotheses: Hypothesis;
  decisions: Decision;
  solutionSpaces: SolutionSpace;
  businessVerifications: BusinessVerification;
  clientFeedback: ClientFeedback;
}

type Table = keyof Tables;
type Domain = { [K in Table]: Tables[K][] };
type NewProblem = Omit<Problem, "status" | "decisionIds" | "solutionSpaceIds" | "revisionHistory" | "statusHistory">;
type NewHypothesis = HypothesisContent & Pick<Hypothesis, "id" | "workspaceId" | "engagementId" | "problemId" | "createdAt" | "updatedAt">;
type HypothesisRevision = Partial<HypothesisContent> & { review?: HypothesisReview };

const validators: { [K in Table]: (value: unknown) => value is Tables[K] } = {
  engagements: isEngagement,
  problems: isProblem,
  hypotheses: isHypothesis,
  decisions: isDecision,
  solutionSpaces: isSolutionSpace,
  businessVerifications: isBusinessVerification,
  clientFeedback: isClientFeedback,
};

export class JsonFileEngagementDomainStore {
  private data: Domain = {
    engagements: [],
    problems: [],
    hypotheses: [],
    decisions: [],
    solutionSpaces: [],
    businessVerifications: [],
    clientFeedback: [],
  };
  private readonly filePath: string;
  private readonly clock: Clock;

  constructor(filePath: string, clock: Clock = systemClock) {
    this.filePath = filePath;
    this.clock = clock;
    if (!existsSync(filePath)) return;
    const snapshot = JSON.parse(readFileSync(filePath, "utf8"));
    if (snapshot?.version !== 1 || !snapshot.data || !Object.entries(validators).every(([table, validate]) =>
      Array.isArray(snapshot.data[table]) && snapshot.data[table].every(validate),
    )) throw new Error(`Unsupported Engagement domain snapshot: ${filePath}`);
    this.data = snapshot.data as Domain;
  }

  get<K extends Table>(table: K, workspaceId: Id, id: Id): Tables[K] | undefined {
    return structuredClone(this.data[table].find((item) => item.workspaceId === workspaceId && item.id === id));
  }

  list<K extends Table>(table: K, workspaceId: Id): readonly Tables[K][] {
    return structuredClone(this.data[table].filter((item) => item.workspaceId === workspaceId));
  }

  saveEngagement(engagement: Engagement): Engagement {
    const current = this.get("engagements", engagement.workspaceId, engagement.id);
    return this.commit((data) => put(data, "engagements", {
      ...engagement,
      createdAt: current?.createdAt ?? engagement.createdAt,
    }));
  }

  createProblem(problem: NewProblem): Problem {
    this.require("engagements", problem.workspaceId, problem.engagementId);
    return this.commit((data) => insert(data, "problems", {
      ...problem, status: "unverified", decisionIds: [], solutionSpaceIds: [], revisionHistory: [], statusHistory: [],
    }));
  }

  reviseProblem(workspaceId: Id, id: Id, changes: Partial<ProblemDefinition>, decision: ProblemDecisionDetails): Problem {
    const current = this.require("problems", workspaceId, id);
    const previous: ProblemDefinition = {
      title: current.title, definition: current.definition, impactScope: current.impactScope,
      acceptanceCriteria: current.acceptanceCriteria, evidenceIds: current.evidenceIds,
      contradictingEvidenceIds: current.contradictingEvidenceIds,
    };
    const updated = {
      ...current,
      title: changes.title ?? current.title,
      definition: changes.definition ?? current.definition,
      impactScope: changes.impactScope ?? current.impactScope,
      acceptanceCriteria: changes.acceptanceCriteria ?? current.acceptanceCriteria,
      evidenceIds: appendIds(current.evidenceIds, changes.evidenceIds),
      contradictingEvidenceIds: appendIds(current.contradictingEvidenceIds, changes.contradictingEvidenceIds),
      revisionHistory: [...current.revisionHistory, { ...decision, occurredAt: this.clock.now(), previous }],
      updatedAt: this.clock.now(),
    };
    return this.commit((data) => put(data, "problems", updated));
  }

  createHypothesis(hypothesis: NewHypothesis): Hypothesis {
    this.require("engagements", hypothesis.workspaceId, hypothesis.engagementId);
    if (hypothesis.problemId) this.requireProblemLinks(hypothesis.workspaceId, hypothesis.engagementId, [hypothesis.problemId]);
    return this.commit((data) => insert(data, "hypotheses", { ...hypothesis, reviewStatus: "pending", revisionHistory: [] }));
  }

  reviseHypothesis(workspaceId: Id, id: Id, changes: HypothesisRevision, decision: ProblemDecisionDetails): Hypothesis {
    const current = this.require("hypotheses", workspaceId, id);
    const previous = {
      statement: current.statement,
      followUpQuestion: current.followUpQuestion,
      supportingEvidenceIds: current.supportingEvidenceIds,
      contradictingEvidenceIds: current.contradictingEvidenceIds,
      unknowns: current.unknowns,
      reviewStatus: current.reviewStatus,
      rejectionReason: current.rejectionReason,
      editedText: current.editedText,
    } as HypothesisContent & HypothesisReview;
    const review = changes.review ?? previous;
    const updated = {
      ...current,
      statement: changes.statement ?? current.statement,
      followUpQuestion: changes.followUpQuestion ?? current.followUpQuestion,
      unknowns: changes.unknowns ?? current.unknowns,
      supportingEvidenceIds: appendIds(current.supportingEvidenceIds, changes.supportingEvidenceIds),
      contradictingEvidenceIds: appendIds(current.contradictingEvidenceIds, changes.contradictingEvidenceIds),
      reviewStatus: review.reviewStatus,
      rejectionReason: review.rejectionReason,
      editedText: review.editedText,
      revisionHistory: [...current.revisionHistory, { ...decision, occurredAt: this.clock.now(), previous }],
      updatedAt: this.clock.now(),
    } as Hypothesis;
    return this.commit((data) => put(data, "hypotheses", updated));
  }

  hypothesisMetrics(workspaceId: Id, engagementId: Id) {
    return aggregateHypothesisReviews(this.list("hypotheses", workspaceId), engagementId);
  }

  recordDecision(decision: Decision): Decision {
    const problems = this.requireProblemLinks(decision.workspaceId, decision.engagementId, decision.problemIds);
    return this.commit((data) => {
      const saved = insert(data, "decisions", decision);
      for (const problem of problems) {
        put(data, "problems", { ...problem, decisionIds: appendIds(problem.decisionIds, [saved.id]), updatedAt: this.clock.now() });
      }
      return saved;
    });
  }

  createSolutionSpace(space: SolutionSpace): SolutionSpace {
    const problems = this.requireProblemLinks(space.workspaceId, space.engagementId, space.problemIds);
    return this.commit((data) => {
      const saved = insert(data, "solutionSpaces", space);
      for (const problem of problems) {
        put(data, "problems", { ...problem, solutionSpaceIds: appendIds(problem.solutionSpaceIds, [saved.id]), updatedAt: this.clock.now() });
      }
      return saved;
    });
  }

  linkSolutionIssues(workspaceId: Id, id: Id, issueIds: readonly Id[]): SolutionSpace {
    const space = this.require("solutionSpaces", workspaceId, id);
    return this.commit((data) => put(data, "solutionSpaces", {
      ...space, issueIds: appendIds(space.issueIds, issueIds), updatedAt: this.clock.now(),
    }));
  }

  recordBusinessVerification(verification: BusinessVerification): BusinessVerification {
    this.require("problems", verification.workspaceId, verification.problemId);
    return this.commit((data) => insert(data, "businessVerifications", verification));
  }

  recordClientFeedback(feedback: ClientFeedback): ClientFeedback {
    this.require("problems", feedback.workspaceId, feedback.problemId);
    return this.commit((data) => insert(data, "clientFeedback", feedback));
  }

  startObservation(workspaceId: Id, id: Id, decision: ProblemDecisionDetails): Problem {
    const problem = this.require("problems", workspaceId, id);
    if (problem.status !== "unverified" && problem.status !== "reopened") {
      throw new Error(`Cannot begin observation from ${problem.status}`);
    }
    return this.recordStatus(problem, { ...decision, from: problem.status, to: "in_observation", occurredAt: this.clock.now() });
  }

  resolveProblem(workspaceId: Id, id: Id, resolution: ProblemResolution): Problem {
    const problem = this.require("problems", workspaceId, id);
    if (problem.status === "resolved") throw new Error("Reopen the Problem before recording another resolution");
    const { basis } = resolution;
    if (basis.kind === "business_verification") {
      const verification = this.require("businessVerifications", workspaceId, basis.verificationId);
      if (verification.problemId !== id || verification.result !== "improved"
        || verification.baseline.sampleSize === 0 || verification.observation.sampleSize === 0) {
        throw new Error("Resolution requires a verification showing improvement for this Problem");
      }
    } else {
      const feedback = this.require("clientFeedback", workspaceId, basis.feedbackId);
      if (feedback.problemId !== id) throw new Error("Client confirmation belongs to a different Problem");
    }
    return this.recordStatus(problem, {
      ...resolution, from: problem.status, to: "resolved",
      acceptanceCriteria: problem.acceptanceCriteria, occurredAt: this.clock.now(),
    });
  }

  reopenProblem(workspaceId: Id, id: Id, decision: ProblemDecisionDetails): Problem {
    const problem = this.require("problems", workspaceId, id);
    if (problem.status !== "resolved") throw new Error(`Cannot reopen a Problem from ${problem.status}`);
    return this.recordStatus(problem, { ...decision, from: problem.status, to: "reopened", occurredAt: this.clock.now() });
  }

  private recordStatus(problem: Problem, record: ProblemStatusRecord): Problem {
    return this.commit((data) => put(data, "problems", {
      ...problem, status: record.to, statusHistory: [...problem.statusHistory, record], updatedAt: record.occurredAt,
    }));
  }

  private requireProblemLinks(workspaceId: Id, engagementId: Id, problemIds: readonly Id[]): Problem[] {
    this.require("engagements", workspaceId, engagementId);
    return [...new Set(problemIds)].map((id) => {
      const problem = this.require("problems", workspaceId, id);
      if (problem.engagementId !== engagementId) throw new Error(`Problem belongs to a different Engagement: ${id}`);
      return problem;
    });
  }

  private require<K extends Table>(table: K, workspaceId: Id, id: Id): Tables[K] {
    const item = this.get(table, workspaceId, id);
    if (!item) throw new Error(`Record not found in ${table}: ${id}`);
    return item;
  }

  private commit<T>(change: (data: Domain) => T): T {
    const data = structuredClone(this.data);
    const result = change(data);
    writeJsonAtomic(this.filePath, { version: 1, data });
    this.data = data;
    return structuredClone(result);
  }
}

function appendIds(current: readonly Id[], additional: readonly Id[] = []): Id[] {
  return [...new Set([...current, ...additional])];
}

function put<K extends Table>(data: Domain, table: K, item: Tables[K]): Tables[K] {
  if (!validators[table](item)) throw new Error(`Invalid record for ${table}`);
  const records = data[table];
  const index = records.findIndex((record) => record.workspaceId === item.workspaceId && record.id === item.id);
  const stored = structuredClone(item);
  if (index === -1) records.push(stored);
  else records[index] = stored;
  return stored;
}

function insert<K extends Table>(data: Domain, table: K, item: Tables[K]): Tables[K] {
  if (data[table].some((record) => record.workspaceId === item.workspaceId && record.id === item.id)) {
    throw new Error(`Record already exists in ${table}: ${item.id}`);
  }
  return put(data, table, item);
}
