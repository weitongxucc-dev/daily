import type { ComponentProps } from "react";
import type { Desktop, Issue, IssueStatus, IssueType, SquadState } from "../types";
import type { useIssueActivity } from "../useIssueActivity";
import { displayStatus, issueStatuses } from "../utils";
import { ContextConflictPanel, EvidenceRow, IssueTraceabilityPanel } from "./ReviewPanels";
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
  onReviewContext: (id: string) => void;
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
  onReviewContext,
  onDeliverable,
  onHandoff,
}: IssueWorkspaceProps) {
  const criteria = issue.completionCriteria ?? [];
  const { evidence, artifacts, verifications, conflicts } = activity;
  const context = activity.context?.id === issue.outputContextPackageIds?.at(-1) ? activity.context : undefined;
  const run = runSelection.selectedRun;
  const conflictPackageIds = [...new Set(conflicts.map((item) => item.contextPackageId))];
  const contextPackageIds = context ? [...new Set([context.id, ...conflictPackageIds])] : conflictPackageIds;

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
      <IssueTraceabilityPanel issue={issue} artifacts={artifacts} verifications={verifications} />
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
        {contextPackageIds.length === 0 && <p className="empty-state">暂无可审核的上下文包。</p>}
        {contextPackageIds.map((id) => (
          <div className="context-package" key={id}>
            <div className="context-package-header">
              <code>{id}</code>
              {context?.id === id && <span className="type-chip">{displayStatus(context.status)}</span>}
            </div>
            {context?.id === id && (
              <div className="detail-actions">
                {context.status !== "approved" && (
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={busy || context.status === "superseded"}
                    onClick={() => onReviewContext(id)}
                  >
                    批准上下文
                  </button>
                )}
                {context.status === "approved" && (
                  <>
                    <button
                      className="secondary-button"
                      type="button"
                      disabled={busy}
                      onClick={() => onDeliverable(id)}
                    >
                      生成 Markdown
                    </button>
                    <button className="secondary-button" type="button" disabled={busy} onClick={() => onHandoff(id)}>
                      创建交接任务
                    </button>
                  </>
                )}
              </div>
            )}
            <ContextConflictPanel
              items={conflicts.filter((item) => item.contextPackageId === id)}
              busy={busy}
              onReview={onConflict}
            />
          </div>
        ))}
      </section>
    </div>
  );
}
