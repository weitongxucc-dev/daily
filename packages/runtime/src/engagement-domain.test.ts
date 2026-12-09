import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  isBusinessVerification, isClientFeedback, isDecision, isEngagement, isHypothesis, isProblem, isSolutionSpace,
  type BusinessVerification, type ClientFeedback, type Decision, type Engagement, type HypothesisReview, type SolutionSpace,
} from "../../contracts/src/index.ts";
import { aggregateHypothesisReviews, summarizeProblemDelivery } from "./engagement-domain.ts";
import { JsonFileEngagementDomainStore } from "./engagement-domain-store.ts";

const date = "2026-12-08T00:00:00.000Z";
const clock = { now: () => date };
const workspaceId = "workspace-a";
const actorId = "fde-1";
const engagement: Engagement = {
  id: "engagement-a", workspaceId, name: "Returns investigation", clientName: "Example client", objective: "Reduce delays",
  scope: "Incoming requests", constraints: ["Use authorized sample data"], status: "active", initialRequest: "Why are requests delayed?",
  sourceIds: ["interview-1"], createdAt: date, updatedAt: date,
};
const problem = {
  id: "problem-a", workspaceId, engagementId: engagement.id, title: "Delayed requests", definition: "Requests wait for a manual check",
  impactScope: "Incoming requests in the pilot", acceptanceCriteria: ["Under ten minutes for the pilot group"],
  evidenceIds: ["initial-time-log"], contradictingEvidenceIds: [], createdAt: date, updatedAt: date,
};
const hypothesis = {
  id: "hypothesis-a", workspaceId, engagementId: engagement.id, problemId: problem.id,
  statement: "The manual check is the largest delay", followUpQuestion: "When did the request enter the check queue?",
  supportingEvidenceIds: ["interview-1"], contradictingEvidenceIds: [], unknowns: ["Peak-hour wait"],
  createdAt: date, updatedAt: date,
};
const decision: Decision = {
  id: "decision-a", workspaceId, engagementId: engagement.id, problemIds: [problem.id], path: "software",
  reason: "Automate duplicate checks", confirmedBy: actorId, evidenceIds: ["initial-time-log"], contextPackageId: "context-approved-v1", createdAt: date,
};
const space: SolutionSpace = {
  id: "space-a", workspaceId, engagementId: engagement.id, problemIds: [problem.id], name: "Intake automation",
  objective: "Remove repeated checks", issueIds: ["implementation"], createdAt: date, updatedAt: date,
};
const verification: BusinessVerification = {
  id: "verification-a", workspaceId, problemId: problem.id, baseline: { criteria: "Pilot group before launch", sampleSize: 20 },
  observation: { criteria: "Same cohort on v1", sampleSize: 25, startedAt: date, endedAt: date },
  deliveryVersion: "v1", artifactId: "release-1", result: "improved", evidenceIds: ["observation-log"],
  verifiedBy: actorId, createdAt: date,
};
const feedback: ClientFeedback = {
  id: "feedback-a", workspaceId, problemId: problem.id, sourcePerson: "Pilot manager", channel: "Interview",
  quote: "We confirm the pilot queue is within the agreed window.", occurredAt: date, sourceRef: "interview-2#17s",
};

function fixture(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), "daily-engagement-domain-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, "engagements.json");
  const open = () => new JsonFileEngagementDomainStore(file, clock);
  const store = open();
  store.saveEngagement(engagement);
  store.createProblem(problem);
  return { store, file, open };
}

test("all seven domain records and their links survive a reload", (t) => {
  const { store, open } = fixture(t);
  store.createHypothesis(hypothesis);
  store.recordDecision(decision);
  store.createSolutionSpace(space);
  store.linkSolutionIssues(workspaceId, space.id, ["verification-issue", "implementation"]);
  store.recordBusinessVerification(verification);
  store.recordClientFeedback(feedback);

  const restarted = open();
  assert.deepEqual(restarted.list("engagements", workspaceId), [engagement]);
  const restored = restarted.get("problems", workspaceId, problem.id)!;
  assert.deepEqual(restored.decisionIds, [decision.id]);
  assert.deepEqual(restored.solutionSpaceIds, [space.id]);
  assert.equal(restored.status, "unverified");
  assert.deepEqual(restarted.get("hypotheses", workspaceId, hypothesis.id), { ...hypothesis, reviewStatus: "pending", revisionHistory: [] });
  assert.deepEqual(restarted.get("decisions", workspaceId, decision.id), decision);
  assert.deepEqual(restarted.get("solutionSpaces", workspaceId, space.id)?.issueIds, ["implementation", "verification-issue"]);
  assert.deepEqual(restarted.list("businessVerifications", workspaceId), [verification]);
  assert.deepEqual(restarted.list("clientFeedback", workspaceId), [feedback]);
});

test("technical delivery cannot resolve a Problem and previous acceptance survives reopening", (t) => {
  const { store, open } = fixture(t);
  store.createSolutionSpace(space);
  const unverified = store.get("problems", workspaceId, problem.id)!;
  const done = [{ id: "implementation", status: "done" as const }];
  const spaces = store.list("solutionSpaces", workspaceId);
  assert.deepEqual(summarizeProblemDelivery(unverified, spaces, done), {
    issueIds: ["implementation"], allIssuesDone: true, businessStatus: "unverified",
  });
  assert.equal(summarizeProblemDelivery(unverified, spaces, []).allIssuesDone, false);
  assert.equal(summarizeProblemDelivery(unverified, [], done).allIssuesDone, false);
  assert.equal(summarizeProblemDelivery(unverified, [{ ...space, workspaceId: "another-workspace" }], done).allIssuesDone, false);

  const observing = store.startObservation(workspaceId, problem.id, { actorId, reason: "Pilot launched" });
  assert.equal(summarizeProblemDelivery(observing, spaces, done).businessStatus, "in_observation");
  assert.throws(() => store.reopenProblem(workspaceId, problem.id, { actorId, reason: "Premature reopen" }), /Cannot reopen/);
  const resolution = { actorId, reason: "Agreed threshold reached", scope: "Pilot group", basis: { kind: "business_verification" as const, verificationId: verification.id } };
  assert.throws(() => store.resolveProblem(workspaceId, problem.id, resolution), /Record not found/);
  const incomplete = { ...verification, id: "no-improvement", result: "not_improved" as const };
  store.recordBusinessVerification(incomplete);
  assert.throws(() => store.resolveProblem(workspaceId, problem.id, {
    ...resolution, basis: { kind: "business_verification", verificationId: incomplete.id },
  }), /showing improvement/);
  store.recordBusinessVerification(verification);
  assert.equal(store.get("problems", workspaceId, problem.id)?.status, "in_observation");
  const resolved = store.resolveProblem(workspaceId, problem.id, resolution);
  assert.equal(resolved.status, "resolved");
  assert.deepEqual(resolved.statusHistory.at(-1), {
    ...resolution, from: "in_observation", to: "resolved", acceptanceCriteria: problem.acceptanceCriteria, occurredAt: date,
  });

  const reopened = store.reopenProblem(workspaceId, problem.id, { actorId, reason: "Peak hours still fail" });
  assert.equal(reopened.status, "reopened");
  store.reviseProblem(workspaceId, problem.id, { acceptanceCriteria: ["Include peak hours"] }, { actorId, reason: "Extend pilot scope" });
  const restarted = open();
  assert.deepEqual(restarted.get("problems", workspaceId, problem.id)?.statusHistory.slice(0, -1), resolved.statusHistory);
  assert.deepEqual(restarted.get("businessVerifications", workspaceId, verification.id), verification);
  assert.throws(() => restarted.recordBusinessVerification({ ...verification, result: "not_improved" }), /already exists/);
  assert.deepEqual(open().get("businessVerifications", workspaceId, verification.id), verification);
});

test("an explicit resolution may cite traceable client confirmation independently of metrics", (t) => {
  const { store } = fixture(t);
  store.recordClientFeedback(feedback);
  assert.equal(store.get("problems", workspaceId, problem.id)?.status, "unverified");
  assert.deepEqual(store.list("businessVerifications", workspaceId), []);
  assert.throws(() => store.resolveProblem(workspaceId, problem.id, {
    actorId, reason: "", scope: "Pilot", basis: { kind: "client_confirmation", feedbackId: feedback.id },
  }), /Invalid record/);
  const resolved = store.resolveProblem(workspaceId, problem.id, {
    actorId, reason: "Pilot manager confirms the agreed criteria were met", scope: "Pilot",
    basis: { kind: "client_confirmation", feedbackId: feedback.id },
  });
  assert.equal(resolved.status, "resolved");
  assert.deepEqual(store.list("businessVerifications", workspaceId), []);
});

test("revisions keep original supporting evidence, counterevidence and review history", (t) => {
  const { store, open } = fixture(t);
  store.createHypothesis(hypothesis);
  const revised = store.reviseHypothesis(workspaceId, hypothesis.id, {
    supportingEvidenceIds: ["follow-up-interview", "interview-1"], contradictingEvidenceIds: ["peak-log"],
    unknowns: ["Weekend samples"], review: { reviewStatus: "edited", editedText: "The manual check affects only at peak times" },
  }, { actorId, reason: "Peak log narrows the explanation" });
  assert.deepEqual(revised.supportingEvidenceIds, ["interview-1", "follow-up-interview"]);
  assert.deepEqual(revised.revisionHistory[0].previous.unknowns, ["Peak-hour wait"]);
  assert.equal(revised.revisionHistory[0].previous.reviewStatus, "pending");
  const rejected = store.reviseHypothesis(workspaceId, hypothesis.id, {
    supportingEvidenceIds: [], contradictingEvidenceIds: ["second-log"],
    review: { reviewStatus: "rejected", rejectionReason: "Wrong causal explanation" },
  }, { actorId, reason: "Second sample contradicts the revised explanation" });
  assert.deepEqual(rejected.supportingEvidenceIds, revised.supportingEvidenceIds);
  assert.deepEqual(rejected.contradictingEvidenceIds, ["peak-log", "second-log"]);
  assert.equal(rejected.revisionHistory[1].previous.editedText, revised.editedText);
  assert.equal(rejected.editedText, undefined);

  store.reviseProblem(workspaceId, problem.id, {
    definition: "Manual review is delayed only during peak periods", evidenceIds: [], contradictingEvidenceIds: ["peak-log"],
  }, { actorId, reason: "Time log changes the problem definition" });
  const restarted = open();
  const updated = restarted.get("problems", workspaceId, problem.id)!;
  assert.deepEqual(updated.evidenceIds, ["initial-time-log"]);
  assert.deepEqual(updated.contradictingEvidenceIds, ["peak-log"]);
  assert.equal(updated.revisionHistory[0].previous.definition, problem.definition);
  updated.evidenceIds.length = 0;
  assert.deepEqual(restarted.get("problems", workspaceId, problem.id)?.evidenceIds, ["initial-time-log"]);
  assert.equal(restarted.get("hypotheses", workspaceId, hypothesis.id)?.revisionHistory.length, 2);
});

test("hypothesis metrics report current FDE decisions and rejection reasons by workspace and Engagement", (t) => {
  const { store, open } = fixture(t);
  const reviews: HypothesisReview[] = [
    { reviewStatus: "pending" },
    { reviewStatus: "accepted" },
    { reviewStatus: "edited", editedText: "Revised explanation" },
    { reviewStatus: "rejected", rejectionReason: "Missing evidence" },
    { reviewStatus: "rejected", rejectionReason: "Missing evidence" },
    { reviewStatus: "rejected", rejectionReason: "__proto__" },
  ];
  reviews.forEach((review, index) => {
    const id = `hypothesis-${index}`;
    store.createHypothesis({ ...hypothesis, id });
    store.reviseHypothesis(workspaceId, id, { review }, { actorId, reason: "FDE review" });
  });
  store.saveEngagement({ ...engagement, id: "other-engagement" });
  store.createHypothesis({ ...hypothesis, id: "unrelated", engagementId: "other-engagement", problemId: undefined });
  store.saveEngagement({ ...engagement, workspaceId: "workspace-b" });
  store.createHypothesis({ ...hypothesis, workspaceId: "workspace-b", problemId: undefined });
  assert.deepEqual(open().hypothesisMetrics(workspaceId, engagement.id), {
    accepted: 1, edited: 1, rejected: 3, pending: 1, rejectionReasons: { "Missing evidence": 2, ["__proto__"]: 1 },
  });
  assert.deepEqual(aggregateHypothesisReviews(store.list("hypotheses", workspaceId), "unknown"), {
    accepted: 0, edited: 0, rejected: 0, pending: 0, rejectionReasons: {},
  });
});

test("guards and writes reject invalid shapes and cross-workspace or cross-Engagement links", (t) => {
  const { store, file } = fixture(t);
  store.saveEngagement({ ...engagement, id: "other-engagement" });
  store.saveEngagement({ ...engagement, workspaceId: "workspace-b" });
  const saved = readFileSync(file, "utf8");
  assert.throws(() => store.createProblem({ ...problem, workspaceId: "unregistered" }), /Record not found/);
  assert.throws(() => store.createHypothesis({ ...hypothesis, engagementId: "other-engagement" }), /different Engagement/);
  assert.throws(() => store.recordDecision({ ...decision, workspaceId: "workspace-b" }), /Record not found/);
  assert.throws(() => store.createSolutionSpace({ ...space, engagementId: "other-engagement" }), /different Engagement/);
  assert.throws(() => store.recordBusinessVerification({ ...verification, workspaceId: "workspace-b" }), /Record not found/);
  assert.throws(() => store.recordClientFeedback({ ...feedback, workspaceId: "workspace-b" }), /Record not found/);
  assert.equal(store.get("problems", "workspace-b", problem.id), undefined);
  assert.equal(readFileSync(file, "utf8"), saved);
  assert.equal(isEngagement(engagement), true);
  assert.equal(isProblem(store.get("problems", workspaceId, problem.id)), true);
  assert.equal(isHypothesis({ ...hypothesis, reviewStatus: "pending", revisionHistory: [] }), true);
  assert.equal(isDecision(decision), true);
  assert.equal(isSolutionSpace(space), true);
  assert.equal(isBusinessVerification(verification), true);
  assert.equal(isClientFeedback(feedback), true);
  assert.equal(isEngagement({ ...engagement, workspaceId: "" }), false);
  assert.equal(isProblem({ ...store.get("problems", workspaceId, problem.id), status: "done" }), false);
  assert.equal(isHypothesis({ ...hypothesis, reviewStatus: "rejected", revisionHistory: [] }), false);
  assert.equal(isDecision({ ...decision, path: "automatic" }), false);
  assert.equal(isSolutionSpace({ ...space, issueIds: [1] }), false);
  assert.equal(isBusinessVerification({ ...verification, observation: { criteria: "Pilot group", sampleSize: -1 } }), false);
  assert.equal(isClientFeedback({ ...feedback, quote: "" }), false);
});
