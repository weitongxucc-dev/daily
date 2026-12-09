import type { ConnectorStatus, Issue, RunRecord, View, Workspace } from "../types";
import { displayStatus, runAgentName } from "../utils";
import { views } from "./CommandPalette";

export function WorkspaceRail({
  workspace,
  projectId,
  issues,
  activeView,
  agentCount,
  connected,
  busy,
  onView,
  onProject,
  onAgents,
  onSettings,
}: {
  workspace?: Workspace;
  projectId?: string;
  issues: Issue[];
  activeView: View;
  agentCount: number;
  connected: boolean;
  busy: boolean;
  onView: (view: View) => void;
  onProject: (projectId: string) => void;
  onAgents: () => void;
  onSettings: () => void;
}) {
  const project = workspace?.projects.find((item) => item.id === projectId);
  const stages = workspace?.stages.filter((stage) => project?.stageIds.includes(stage.id)) ?? [];

  return (
    <aside className="sidebar">
      <div className="rail-section">
        <div className="sidebar-section-label">工作区</div>
        <nav className="nav-list" aria-label="工作台视图">
          {views.map((view) => (
            <button
              className="nav-item"
              aria-current={activeView === view.id ? "page" : undefined}
              key={view.id}
              type="button"
              onClick={() => onView(view.id)}
            >
              <span className="nav-icon" aria-hidden="true">
                {view.icon}
              </span>
              {view.name}
            </button>
          ))}
        </nav>
      </div>
      <div className="rail-section">
        <label className="sidebar-section-label" htmlFor="current-project">
          当前项目
        </label>
        <select
          id="current-project"
          value={projectId ?? ""}
          disabled={busy || !workspace?.projects.length}
          onChange={(event) => onProject(event.target.value)}
        >
          <option value="" disabled>
            暂无项目
          </option>
          {workspace?.projects.map((item) => (
            <option value={item.id} key={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        {stages.map((stage) => (
          <div className="tree-row" key={stage.id}>
            <span>{stage.name}</span>
            <span className="meta">{issues.filter((issue) => issue.stageId === stage.id).length}</span>
          </div>
        ))}
      </div>
      {connected && (
        <div className="sidebar-footer">
          <button className="nav-item" type="button" onClick={onAgents}>
            <span className="nav-icon" aria-hidden="true">
              ◉
            </span>
            管理 Agent<span className="meta">{agentCount}</span>
          </button>
          <button className="nav-item" type="button" onClick={onSettings}>
            <span className="nav-icon" aria-hidden="true">
              ⚙
            </span>
            设置
          </button>
        </div>
      )}
    </aside>
  );
}

export function StatusStrip({ issue, run, agents }: { issue?: Issue; run?: RunRecord; agents: DailyAgent[] }) {
  return (
    <dl className="status-strip">
      <div>
        <dt>执行记录</dt>
        <dd>
          {run ? (
            <>
              <Status status={run.status} />{" "}
              <span className="meta" title={run.id}>
                {runAgentName(run, agents)} · {run.id.slice(0, 8)}
              </span>
            </>
          ) : (
            "暂无选中 Run"
          )}
        </dd>
      </div>
      <div>
        <dt>任务</dt>
        <dd>
          {issue ? (
            <>
              <Status status={issue.rawStatus ?? ""} /> <code title={issue.id}>{issue.id}</code>
            </>
          ) : (
            "暂无选中 Issue"
          )}
        </dd>
      </div>
      <div>
        <dt>业务验证</dt>
        <dd>消项以现场数据或可追溯的客户确认为准</dd>
      </div>
    </dl>
  );
}

export function Status({ status }: { status: string }) {
  return (
    <span className="issue-status" data-status={status}>
      <i aria-hidden="true" />
      {displayStatus(status) || "未记录"}
    </span>
  );
}

export function ConnectorSummary({
  connectors,
  onSettings,
}: {
  connectors?: ConnectorStatus[];
  onSettings: () => void;
}) {
  return (
    <button className="quiet-button gateway-summary" type="button" onClick={onSettings}>
      <span
        className="gateway-dot"
        data-ready={Boolean(connectors?.some((connector) => connector.ok))}
        aria-hidden="true"
      />
      Connector Gateway ·{" "}
      {connectors ? `${connectors.filter((connector) => connector.ok).length}/${connectors.length} 就绪` : "状态待获取"}
    </button>
  );
}

export function Overview({
  items,
  selectedId,
  onSelectIssue,
}: {
  items: Issue[];
  selectedId?: string;
  onSelectIssue: (issue: Issue) => void;
}) {
  const attentionStatuses = ["in_review", "awaiting_approval", "awaiting_client", "blocked", "failed"];
  const attention = items.filter((issue) => attentionStatuses.includes(issue.rawStatus ?? ""));

  return (
    <div className="overview-page">
      {attention.length > 0 && (
        <IssueList title="待跟进" items={attention} selectedId={selectedId} onSelectIssue={onSelectIssue} />
      )}
      <IssueList title="本地任务" items={items} selectedId={selectedId} onSelectIssue={onSelectIssue} />
    </div>
  );
}

function IssueList({
  title,
  items,
  selectedId,
  onSelectIssue,
}: {
  title: string;
  items: Issue[];
  selectedId?: string;
  onSelectIssue: (issue: Issue) => void;
}) {
  return (
    <section className="panel">
      <div className="panel-heading">
        <h2>{title}</h2>
        <span className="meta">{items.length} 项</span>
      </div>
      {items.length ? (
        <div className="issue-table">
          <div className="table-header">
            <span>任务</span>
            <span>类型</span>
            <span>负责人</span>
            <span>状态</span>
          </div>
          {items.map((issue) => (
            <button
              key={issue.id}
              className="issue-row"
              data-selected={selectedId === issue.id}
              type="button"
              onClick={() => onSelectIssue(issue)}
            >
              <span className="issue-title">
                <code>{issue.id}</code>
                <strong>{issue.title}</strong>
              </span>
              <span className="type-chip">{issue.type}</span>
              <span>{issue.owner}</span>
              <Status status={issue.rawStatus ?? ""} />
            </button>
          ))}
        </div>
      ) : (
        <p className="empty-state">当前项目没有本地任务。</p>
      )}
    </section>
  );
}
