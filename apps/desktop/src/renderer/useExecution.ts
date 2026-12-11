import type { Desktop, GitHubDeliveryInput, Issue, RunRecord, SquadState } from "./types";
import type { NoticeTone } from "./components/Notifications";
import { displayStatus } from "./utils";

type RunResult = Awaited<ReturnType<Desktop["startRun"]>>["run"];

export function useExecution(
  desktop: Desktop | undefined,
  perform: (label: string, action: () => Promise<void>) => Promise<boolean>,
  notify: (tone: NoticeTone, text: string) => void,
  publish: (run: Pick<RunResult, "id" | "issueId">) => void,
  setSquad: (state: SquadState) => void,
  refresh: () => void,
) {
  function reportRun(run: RunResult) {
    publish(run);
    const tone = ["failed", "blocked"].includes(run.status) ? "error" : run.status === "completed" ? "success" : "info";
    notify(tone, `Run ${run.id} · ${displayStatus(run.status)}`);
  }

  function execute(label: string, action: () => Promise<void>) {
    return perform(label, async () => {
      try {
        await action();
      } finally {
        refresh();
      }
    });
  }

  return {
    start(issue: Issue) {
      if (!desktop) return;
      return execute("启动分析", async () => {
        const result = await desktop.startRun({
          issueId: issue.id,
          question: issue.description,
          targetPath: "workspace://current-project",
        });
        reportRun(result.run);
      });
    },
    control(action: "approve" | "cancel" | "retry" | "resume", run: RunRecord) {
      if (!desktop) return;
      if (action === "approve")
        return execute("批准 Run", async () =>
          reportRun((await desktop.approveRun({ runId: run.id, approverId: "desktop-user" })).run),
        );
      if (action === "resume")
        return execute("恢复 Run", async () => reportRun((await desktop.resumeRun(run.id)).run));
      const cancel = desktop.cancelRun;
      if (action === "cancel" && cancel)
        return execute("取消 Run", async () =>
          reportRun({ ...(await cancel({ runId: run.id })), issueId: run.issueId, agentId: run.agentId }),
        );
      const retry = desktop.retryRun;
      if (action === "retry" && retry)
        return execute("重试 Run", async () => reportRun((await retry({ runId: run.id })).run));
    },
    research(issue: Issue, source: GitHubSourceConfig) {
      const read = desktop?.readGitHub;
      if (!read || !source.repository) return;
      const repository = source.repository;
      return execute("读取 GitHub 资料", async () => {
        const result = await read({
          capability: "list_issues",
          repository,
          ref: source.ref,
          issueId: issue.id,
          persistEvidence: true,
        });
        const count = result.savedEvidence?.length ?? result.evidence?.length ?? 0;
        notify("success", `GitHub 资料读取结束，已保存 ${count} 条证据。`);
      });
    },
    delivery(issue: Issue, input: GitHubDeliveryInput) {
      const start = desktop?.startGitHubDelivery;
      if (!start) return;
      return execute("执行 GitHub 交付", async () =>
        reportRun((await start({ issueId: issue.id, ...input, actorId: "desktop-user" })).run),
      );
    },
    squad(issue: Issue, agentIds: string[], strategy: "sequential" | "parallel") {
      if (!desktop) return;
      return execute("启动小组执行", async () => {
        await desktop.assignIssueAgents({ issueId: issue.id, agentIds, strategy });
        const created = await desktop.createSquadRun({ issueId: issue.id, strategy });
        setSquad({ squadRun: created, childRuns: [], summaryOutputEvidenceIds: [] });
        const summary = await desktop.resumeSquadRun?.({
          squadRunId: created.id, question: issue.description, targetPath: "workspace://current-project", actorId: "desktop-user",
        });
        if (!summary) return;
        setSquad(summary);
        const pending = summary.childRuns.find((child) => child.status === "awaiting_approval");
        if (pending) publish({ ...pending, issueId: issue.id });
      });
    },
    controlSquad(action: "resume" | "retry" | "cancel", issue: Issue, state: SquadState) {
      if (!desktop) return;
      const { id: squadRunId } = state.squadRun;
      const input = {
        squadRunId,
        question: issue.description,
        targetPath: "workspace://current-project",
        actorId: "desktop-user",
      };
      return execute("更新小组执行", async () => {
        const result =
          action === "cancel"
            ? await desktop.cancelSquadRun?.({ squadRunId })
            : action === "resume"
              ? await desktop.resumeSquadRun?.(input)
              : await desktop.retrySquadRun?.(input);
        if (result) {
          setSquad(result);
          notify("info", `小组执行 · ${displayStatus(result.squadRun.status)}`);
        }
      });
    },
  };
}
