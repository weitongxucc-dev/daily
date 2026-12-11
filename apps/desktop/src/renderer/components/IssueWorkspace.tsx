import type { ComponentProps } from "react";
import type { Desktop, Issue, IssueStatus, IssueType, SquadState } from "../types";
import type { useIssueActivity } from "../useIssueActivity";
import { displayStatus, issueStatuses } from "../utils";
import { ContextConflictPanel, EvidenceRow, IssueTraceabilityPanel, RecordConflictForm } from "./ReviewPanels";
import { GitHubDeliveryPanel } from "./GitHubPanels";
import { RunHistory, RunTarget, SquadRunPanel } from "./RunPanels";

type IssueWorkspaceProps = {
  issue: Issue;
  issueType?: IssueType;
  activity: ReturnType<typeof useIssueActivity>;
  busy: boolean;
  runControlsBusy: boolean;
  runSelection: ComponentProps<typeof RunHistory>;
  squad?: SquadState;
  canCancel: boolean;
  canRetry: boolean;
  onRunControl: ComponentProps<typeof RunTarget>["controls"]["onAction"];
  onTransition: (status: IssueStatus) => void;
  onEdit: () => void;
  onRun: () => void;
  onReloadRuns: () => void;
  onSquad: () => void;
  githubSource: GitHubSourceConfig;
  onGitHubConfig?: () => void;
  onGitHubResearch?: () => void;
  onGitHubDelivery?: ComponentProps<typeof GitHubDeliveryPanel>["onRun"];
  onGitHubDeliveryConfig: () => void;
  squadControls: ComponentProps<typeof SquadRunPanel>["controls"];
  onSquadControl: ComponentProps<typeof SquadRunPanel>["onControl"];
  onConflict?: (input: Parameters<NonNullable<Desktop["reviewContextConflict"]>>[0]) => Promise<void>;
  onRecordConflict?: ComponentProps<typeof RecordConflictForm>["onRecord"];
  onOpenSource: (id: string) => void;
  onReviewContext: (id: string, status: "approved" | "in_review") => void;
  onDeliverable: (id: string) => void;
  onHandoff: (id: string) => void;
};

export function IssueWorkspace({
  issue,
  issueType,
  activity,
  busy,
  runControlsBusy,
  runSelection,
  squad,
  canCancel,
  canRetry,
  onRunControl,
  onTransition,
  onEdit,
  onRun,
  onReloadRuns,
  onSquad,
  githubSource,
  onGitHubConfig,
  onGitHubResearch,
  onGitHubDelivery,
  onGitHubDeliveryConfig,
  squadControls,
  onSquadControl,
  onConflict,
  onRecordConflict,
  onOpenSource,
  onReviewContext,
  onDeliverable,
  onHandoff,
}: IssueWorkspaceProps) {
  const criteria = issue.completionCriteria ?? [];
  const { evidence, artifacts, verifications, conflicts, contexts } = activity;
  const run = runSelection.selectedRun;

  return (
    <div className="detail-page">
      <section className="panel issue-detail">
        <div className="detail-title-row">
          <div>
            <code className="meta">{issue.id}</code> <span className="type-chip">{issueType?.name ?? issue.type}</span>
            <h2>{issue.title}</h2>
            <p className="meta">负责人 · {issue.owner}</p>
          </div>
          <div className="detail-actions">
            <select
              aria-label="任务状态"
              disabled={busy}
              value={issue.rawStatus ?? ""}
              onChange={(event) => {
                const status = issueStatuses.find((item) => item === event.target.value);
                if (status) onTransition(status);
              }}
            >
              {!issueStatuses.some((item) => item === issue.rawStatus) && (
                <option value={issue.rawStatus ?? ""}>{displayStatus(issue.rawStatus ?? "") || "未记录"}</option>
              )}
              {issueStatuses.map((status) => (
                <option key={status} value={status}>
                  {displayStatus(status)}
                </option>
              ))}
            </select>
            <button className="secondary-button" type="button" disabled={busy} onClick={onEdit}>
              编辑
            </button>
            <button className="secondary-button" type="button" disabled={busy} onClick={onSquad}>
              配置小组
            </button>
            <button
              className={run?.status === "awaiting_approval" ? "secondary-button" : "primary-button"}
              type="button"
              disabled={busy}
              onClick={onRun}
            >
              运行分析
            </button>
          </div>
        </div>
        <p className="detail-description">{issue.description || "暂无任务说明。"}</p>
      </section>
      {run && (
        <RunTarget
          run={run}
          agents={runSelection.agents}
          controls={{ busy: runControlsBusy, canCancel, canRetry, onAction: onRunControl }}
        />
      )}
      <section className="panel">
        <div className="panel-heading">
          <h3>完成条件</h3>
        </div>
        {criteria.length ? (
          <ul className="criteria-list">
            {criteria.map((criterion) => (
              <li className="criterion" key={criterion.id}>
                <span>{criterion.description}</span>
                <span className="type-chip">{criterion.required ? "必需" : "可选"}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty-state">此 Issue 尚未记录完成条件。</p>
        )}
      </section>
      <IssueTraceabilityPanel issue={issue} artifacts={artifacts} verifications={verifications} onOpenSource={onOpenSource} />
      {(onGitHubConfig || onGitHubResearch) && (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h3>GitHub 调研来源</h3>
              <p>
                {githubSource.repository || "尚未配置只读仓库"}
                {githubSource.ref && ` · ${githubSource.ref}`}
              </p>
            </div>
            <span className={`source-status ${githubSource.configured ? "ready" : "unconfigured"}`}>
              {githubSource.configured ? "就绪" : "未配置"}
            </span>
          </div>
          {githubSource.error && <p className="empty-state">GitHub 连接未就绪，请核对数据源设置。</p>}
          <div className="panel-actions">
            {onGitHubConfig && (
              <button className="secondary-button" type="button" disabled={busy} onClick={onGitHubConfig}>
                配置来源
              </button>
            )}
            {onGitHubResearch && (
              <button
                className="secondary-button"
                type="button"
                disabled={busy || !githubSource.configured}
                onClick={onGitHubResearch}
              >
                读取 GitHub 资料
              </button>
            )}
          </div>
        </section>
      )}
      {onGitHubDelivery && (
        <GitHubDeliveryPanel
          issue={issue}
          source={githubSource}
          artifacts={artifacts}
          verifications={verifications}
          busy={busy}
          onRun={onGitHubDelivery}
          onConfigure={onGitHubDeliveryConfig}
        />
      )}
      {squad && (
        <SquadRunPanel
          state={squad}
          agents={runSelection.agents}
          busy={busy}
          controls={squadControls}
          onControl={onSquadControl}
        />
      )}
      <RunHistory {...runSelection} onReload={activity.runReadFailed ? onReloadRuns : undefined} />
      <section className="panel">
        <div className="panel-heading">
          <h3>关联证据</h3>
          <span className="meta">{evidence.length} 条</span>
        </div>
        <div className="evidence-list">
          {evidence.length ? (
            evidence.map((item) => <EvidenceRow {...item} key={item.id} />)
          ) : (
            <p className="empty-state">此 Issue 暂无证据。</p>
          )}
        </div>
      </section>
      <section className="panel context-actions">
        <div className="panel-heading">
          <div>
            <h3>上下文审核</h3>
            <p>经审核的输出上下文可用于生成交付物或交接任务。</p>
          </div>
        </div>
        {contexts.length === 0 && <p className="empty-state">暂无可审核的上下文包。</p>}
        {contexts.map((context) => {
          const { id } = context;
          const isInput = issue.inputContextPackageIds?.includes(id);
          const editable = !isInput && (context.status === "draft" || context.status === "in_review");
          const blocked = Boolean(context.blockingConflictIds?.length);
          return (
            <div className="context-package" key={id}>
              <div className="context-package-header">
                <code>{id}</code>
                <span className="type-chip">{isInput ? "输入" : "输出"} · v{context.version ?? 1} · {displayStatus(context.status)}</span>
              </div>
              <p className="meta">来源任务 {(context.sourceIssueIds ?? []).join("、")} · {(context.evidenceRefs ?? []).length} 条证据</p>
              {Boolean(context.findings?.length) && (
                <details>
                  <summary>查看证据发现</summary>
                  <ul>{context.findings?.map((finding) => (
                    <li key={finding.id}><p style={{ whiteSpace: "pre-wrap" }}>{finding.statement}</p>
                      <code>{finding.evidenceIds.join("、")}</code></li>
                  ))}</ul>
                </details>
              )}
              {blocked && <p role="status">请先处理全部上下文冲突。</p>}
              <div className="detail-actions">
                {editable && <button className="secondary-button" type="button" disabled={busy || blocked} onClick={() => onReviewContext(id, "approved")}>批准上下文</button>}
                {!isInput && context.status === "approved" && blocked && (
                  <button className="secondary-button" type="button" disabled={busy} onClick={() => onReviewContext(id, "in_review")}>重新审核</button>
                )}
                {context.status === "approved" && !blocked && (
                  <>
                    <button className="secondary-button" type="button" disabled={busy} onClick={() => onDeliverable(id)}>生成 Markdown</button>
                    {!isInput && <button className="secondary-button" type="button" disabled={busy} onClick={() => onHandoff(id)}>创建交接任务</button>}
                  </>
                )}
              </div>
              {editable && onRecordConflict && <RecordConflictForm context={context} busy={busy} onRecord={onRecordConflict} />}
              <ContextConflictPanel
                items={conflicts.filter((item) => item.contextPackageId === id)}
                busy={busy}
                onReview={editable ? onConflict : undefined}
              />
            </div>
          );
        })}
      </section>
    </div>
  );
}
