import type { Hypothesis, HypothesisReviewStatus, Id, Issue, Problem, SolutionSpace } from "../../contracts/src/index.ts";

/** Technical delivery is a read model. Business status comes only from the Problem. */
export function summarizeProblemDelivery(
  problem: Problem,
  spaces: readonly SolutionSpace[],
  issues: readonly Pick<Issue, "id" | "status">[],
) {
  const issueIds = [...new Set(spaces.filter((space) =>
    space.workspaceId === problem.workspaceId && space.engagementId === problem.engagementId
    && space.problemIds.includes(problem.id) && problem.solutionSpaceIds.includes(space.id),
  ).flatMap((space) => space.issueIds))];
  const issuesById = new Map(issues.map((issue) => [issue.id, issue.status]));
  return {
    issueIds,
    allIssuesDone: issueIds.length > 0 && issueIds.every((id) => issuesById.get(id) === "done"),
    businessStatus: problem.status,
  };
}

export type HypothesisMetrics = Record<HypothesisReviewStatus, number> & {
  rejectionReasons: Record<string, number>;
};

export function aggregateHypothesisReviews(
  hypotheses: readonly Hypothesis[],
  engagementId: Id,
  workspaceId?: Id,
): HypothesisMetrics {
  const counts = { accepted: 0, edited: 0, rejected: 0, pending: 0 };
  const rejectionReasons = new Map<string, number>();
  for (const hypothesis of hypotheses) {
    if (hypothesis.engagementId !== engagementId || (workspaceId !== undefined && hypothesis.workspaceId !== workspaceId)) continue;
    counts[hypothesis.reviewStatus] += 1;
    if (hypothesis.reviewStatus === "rejected") {
      const reason = hypothesis.rejectionReason;
      rejectionReasons.set(reason, (rejectionReasons.get(reason) ?? 0) + 1);
    }
  }
  return { ...counts, rejectionReasons: Object.fromEntries(rejectionReasons) };
}
