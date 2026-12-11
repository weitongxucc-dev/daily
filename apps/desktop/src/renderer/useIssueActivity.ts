import { useEffect, useState } from "react";
import type {
  DeliveryArtifact,
  DeliveryVerification,
  Desktop,
  EvidenceItem,
  Issue,
  RunRecord,
  SquadState,
} from "./types";
import { mapEvidence } from "./utils";
import type { NoticeTone } from "./components/Notifications";

type Activity = {
  issueId: string;
  runs: RunRecord[];
  runsRevision: number;
  runReadFailed?: boolean;
  evidence: EvidenceItem[];
  artifacts: DeliveryArtifact[];
  verifications: DeliveryVerification[];
  contexts: ContextPackageRecord[];
  conflicts: IssueContextConflictRecord[];
  squad?: SquadState;
};

const emptyActivity: Activity = {
  issueId: "",
  runs: [],
  runsRevision: -1,
  evidence: [],
  artifacts: [],
  verifications: [],
  contexts: [],
  conflicts: [],
};

export function useIssueActivity(
  desktop: Desktop | undefined,
  issue: Issue | undefined,
  revision: number,
  recentSquad: SquadState | undefined,
  notify: (tone: NoticeTone, text: string) => void,
) {
  const [activity, setActivity] = useState<Activity>(emptyActivity);
  const issueId = issue?.id;
  const contextIdsKey = [...new Set([...(issue?.inputContextPackageIds ?? []), ...(issue?.outputContextPackageIds ?? [])])].join("\n");
  const recentSquadId = recentSquad?.squadRun.issueId === issueId ? recentSquad?.squadRun.id : undefined;

  useEffect(() => {
    if (!desktop || !issueId) return;
    const targetId = issueId;
    let active = true;
    function update(patch: Partial<Activity>) {
      if (active)
        setActivity((current) => ({
          ...(current.issueId === targetId ? current : emptyActivity),
          ...patch,
          issueId: targetId,
        }));
    }
    function failed(label: string) {
      if (active) notify("error", `无法读取${label}，请重试。`);
    }
    void desktop
      .listIssueRuns(issueId)
      .then((runs: RunRecord[]) => {
        update({ runs, runsRevision: revision, runReadFailed: false });
        const squadId =
          recentSquadId ??
          runs
            .slice()
            .reverse()
            .find((run) => run.squadRunId)?.squadRunId;
        if (squadId) {
          void desktop
            .getSquadStatus(squadId)
            .then((squad) => update({ squad }))
            .catch(() => failed("小组执行记录"));
        } else {
          void desktop.getLatestSquadStatus(issueId).then((squad) => update({ squad })).catch(() => failed("小组执行记录"));
        }
      })
      .catch(() => {
        update({ runReadFailed: true });
        failed("执行记录");
      });
    void desktop
      .listIssueEvidence(issueId)
      .then((items) => update({ evidence: mapEvidence(items) }))
      .catch(() => failed("证据"));
    void desktop
      .listArtifacts?.(issueId)
      .then((items) => update({ artifacts: items.filter(isArtifact) }))
      .catch(() => failed("交付产物"));
    void desktop
      .listVerifications?.(issueId)
      .then((items) => update({ verifications: items.filter(isVerification) }))
      .catch(() => failed("验证记录"));
    void desktop
      .listIssueConflicts?.(issueId)
      .then((conflicts) => update({ conflicts }))
      .catch(() => failed("上下文冲突"));
    const contextIds = contextIdsKey ? contextIdsKey.split("\n") : [];
    void Promise.all(contextIds.map((id) => desktop.getContextPackage(id)))
      .then((contexts) => update({ contexts: contexts.filter((context): context is ContextPackageRecord => Boolean(context)) }))
      .catch(() => {
        update({ contexts: [] });
        failed("上下文包");
      });
    return () => {
      active = false;
    };
  }, [desktop, issueId, contextIdsKey, revision, recentSquadId, notify]);

  return activity.issueId === issueId ? activity : emptyActivity;
}

function isArtifact(raw: Record<string, unknown>): raw is DeliveryArtifact {
  return (
    typeof raw.id === "string" &&
    typeof raw.kind === "string" &&
    typeof raw.name === "string" &&
    (raw.uri === undefined || typeof raw.uri === "string")
  );
}

function isVerification(raw: Record<string, unknown>): raw is DeliveryVerification {
  return (
    typeof raw.id === "string" &&
    typeof raw.kind === "string" &&
    typeof raw.status === "string" &&
    typeof raw.summary === "string"
  );
}
