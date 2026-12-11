import { useEffect, useState } from "react";
import type { EvidenceItem, RunRecord, SquadState } from "../types";
import { agentName, displayStatus, formatRunTime, runAgentName } from "../utils";
import { EvidenceRow } from "./ReviewPanels";

export function SquadRunPanel({
  state,
  agents,
  busy,
  controls,
  onControl,
}: {
  state: SquadState;
  agents: DailyAgent[];
  busy: boolean;
  controls: Record<"resume" | "retry" | "cancel", boolean>;
  onControl: (action: "resume" | "retry" | "cancel") => void;
}) {
  const { squadRun, childRuns } = state;
  const active = !["completed", "cancelled"].includes(squadRun.status);
  return (
    <section className="panel squad-panel">
      <div className="panel-heading">
        <div>
          <h3>小组执行</h3>
          <p>
            {squadRun.strategy === "parallel" ? "并行" : "顺序"} · {childRuns.length} 条子 Run
          </p>
        </div>
        <span className="issue-status" data-status={squadRun.status}>
          <i />
          {displayStatus(squadRun.status)}
        </span>
      </div>
      <div className="panel-actions">
        {controls.resume && active && (
          <button className="secondary-button" type="button" disabled={busy} onClick={() => onControl("resume")}>
            继续小组执行
          </button>
        )}
        {controls.retry && ["failed", "blocked", "cancelled"].includes(squadRun.status) && (
          <button className="secondary-button" type="button" disabled={busy} onClick={() => onControl("retry")}>
            重试小组执行
          </button>
        )}
        {controls.cancel && active && (
          <button
            className="secondary-button danger-button"
            type="button"
            disabled={busy}
            onClick={() => onControl("cancel")}
          >
            取消小组执行
          </button>
        )}
      </div>
      {childRuns.map((run) => (
        <div className="squad-child-row" key={run.id}>
          <strong>{agentName(run.agentId, agents)}</strong>
          <span className="meta">
            {run.role ?? "Agent"} · {run.id}
          </span>
          <span className="issue-status" data-status={run.status}>
            <i />
            {displayStatus(run.status)}
          </span>
          <span className="meta">{run.outputEvidenceIds.length} 条证据</span>
        </div>
      ))}
    </section>
  );
}

type RunSelection = {
  runs: RunRecord[];
  selectedRun?: RunRecord;
  agents: DailyAgent[];
  evidence: EvidenceItem[];
  onSelectRun: (runId: string) => void;
};

type RunControl = {
  busy: boolean;
  canCancel: boolean;
  canRetry: boolean;
  onAction: (action: "approve" | "cancel" | "retry" | "resume", run: RunRecord) => void;
};

export function RunTarget({ run, agents, controls }: { run: RunRecord; agents: DailyAgent[]; controls: RunControl }) {
  const [audit, setAudit] = useState<Awaited<ReturnType<NonNullable<Window["dailyDesktop"]>["getRunAudit"]>>>();
  const [auditFailed, setAuditFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setAudit(undefined);
    setAuditFailed(false);
    void window.dailyDesktop?.getRunAudit(run.id)
      .then(value => { if (active) setAudit(value); })
      .catch(() => { if (active) setAuditFailed(true); });
    return () => { active = false; };
  }, [run.id, run.status, run.finishedAt]);
  const canApprove = run.status === "awaiting_approval";
  const canResume = run.status === "running" || run.error?.code === "connector_outcome_unknown" ||
    (!run.squadRunId && ["queued", "dispatched"].includes(run.status));
  const canCancel = controls.canCancel && audit?.canCancel && ["queued", "dispatched", "running", "awaiting_approval"].includes(run.status);
  const canRetry = controls.canRetry && run.approval?.status !== "rejected" && run.error?.retryable !== false &&
    ["failed", "cancelled", "blocked"].includes(run.status);

  return (
    <section className={`panel run-target ${canApprove ? "awaiting-approval" : ""}`}>
      <div className="panel-heading">
        <h3>{canApprove ? "所选 Run 等待批准" : "管理所选 Run"}</h3>
        <span className="issue-status" data-status={run.status}>
          <i />
          {displayStatus(run.status)}
        </span>
      </div>
      <div className="run-target-body">
        <dl>
          <div>
            <dt>Run ID</dt>
            <dd>
              <code>{run.id}</code>
            </dd>
          </div>
          <div>
            <dt>Agent</dt>
            <dd>{runAgentName(run, agents)}</dd>
          </div>
        </dl>
        {run.error && <p className="inline-error"><code>{run.error.code}</code> · {run.error.message}</p>}
        {auditFailed && <p className="inline-error">无法读取执行审计。</p>}
        {audit && <details open={canApprove || undefined}><summary>审批与执行审计</summary>
          <ul>{audit.calls.map(call => <li key={call.id}>
            <code>{call.id}</code> · {call.connectorId}/{call.capability} · {displayStatus(call.status)}
            {call.approval.approverId && <> · {call.approval.approverId} · {formatRunTime(call.approval.decidedAt)}</>}
            {call.error && <> · <code>{call.error.code}</code></>}
            {canApprove && call.status === "queued" && <details><summary>审批参数</summary>
              <pre>{JSON.stringify(call.input, null, 2)}</pre>
            </details>}
          </li>)}</ul>
          <ul>{audit.events.map(event => <li key={event.eventId}><code>{event.type}</code></li>)}</ul>
        </details>}
        <div className="detail-actions">
          {canApprove && (
            <button
              className="primary-button"
              type="button"
              disabled={controls.busy}
              onClick={() => controls.onAction("approve", run)}
            >
              批准并继续
            </button>
          )}
          {canResume && (
            <button className="secondary-button" type="button" disabled={controls.busy}
              onClick={() => controls.onAction("resume", run)}>{audit?.canCancel ? "恢复 Run" : "核对写入回执"}</button>
          )}
          {canRetry && (
            <button
              className="secondary-button"
              type="button"
              disabled={controls.busy}
              onClick={() => controls.onAction("retry", run)}
            >
              重试 Run
            </button>
          )}
          {canCancel && (
            <button
              className="secondary-button danger-button"
              type="button"
              disabled={controls.busy}
              onClick={() => controls.onAction("cancel", run)}
            >
              取消 Run
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

export function RunHistory(props: RunSelection & { onReload?: () => void }) {
  const { runs, selectedRun, agents, evidence } = props;
  const selectedEvidence = evidence.filter((item) => selectedRun?.outputEvidenceIds.includes(item.id));
  return (
    <section className="panel run-history-panel">
      <div className="panel-heading">
        <div>
          <h3>执行历史</h3>
          <p>{runs.length} 条本地 Run</p>
        </div>
        {props.onReload && (
          <button className="secondary-button" type="button" onClick={props.onReload}>
            重读执行记录
          </button>
        )}
      </div>
      <RunRows {...props} />
      {selectedRun && (
        <div className="run-history-detail">
          <div className="run-history-detail-heading">
            <strong>所选 Run 的证据</strong>
            <code>{selectedRun.id}</code>
          </div>
          <div className="evidence-list">
            {selectedEvidence.length ? (
              selectedEvidence.map((item) => <EvidenceRow {...item} key={item.id} />)
            ) : (
              <p className="empty-state">此 Run 暂无关联证据。</p>
            )}
          </div>
          <p className="meta">
            Agent · {runAgentName(selectedRun, agents)}
            {selectedRun.runtimeId && `　Runtime · ${selectedRun.runtimeId}`}
          </p>
        </div>
      )}
    </section>
  );
}

function RunRows({ runs, selectedRun, agents, onSelectRun }: RunSelection) {
  if (!runs.length) return <p className="empty-state">此 Issue 暂无执行记录。</p>;
  return (
    <div className="run-history-list">
      {runs
        .slice()
        .reverse()
        .map((run) => (
          <button
            key={run.id}
            type="button"
            className="run-history-row"
            aria-pressed={run.id === selectedRun?.id}
            onClick={() => onSelectRun(run.id)}
          >
            <span className="issue-status" data-status={run.status}>
              <i />
              {displayStatus(run.status)}
            </span>
            <code title={run.id}>{run.id.slice(0, 8)}</code>
            <span>{runAgentName(run, agents)}</span>
            <span className="meta">{run.outputEvidenceIds.length} 条证据</span>
            <time className="meta" dateTime={run.startedAt ?? run.createdAt}>
              {formatRunTime(run.startedAt ?? run.createdAt)}
            </time>
          </button>
        ))}
    </div>
  );
}

export function RunConsole({
  open,
  onToggle,
  ...selection
}: RunSelection & {
  open: boolean;
  onToggle: () => void;
}) {
  const [hiddenRunId, setHiddenRunId] = useState<string>();
  const { selectedRun, agents } = selection;
  const showSummary = selectedRun && hiddenRunId !== selectedRun.id;
  return (
    <section className="run-console" aria-label="运行控制台">
      <div className="console-heading">
        <button
          className="quiet-button"
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls="run-console-body"
        >
          <span aria-hidden="true">{open ? "⌄" : "›"}</span>
          {open ? "折叠运行控制台" : "展开运行控制台"}
        </button>
        {selectedRun && (
          <span className="meta">
            {runAgentName(selectedRun, agents)} · {displayStatus(selectedRun.status)}
          </span>
        )}
        {open && (
          <button
            className="text-button"
            type="button"
            disabled={!showSummary}
            onClick={() => setHiddenRunId(selectedRun?.id)}
          >
            清空视图提示
          </button>
        )}
      </div>
      <div className="console-body" id="run-console-body" hidden={!open}>
        {showSummary && (
          <div className="console-summary">
            <code>{selectedRun.id}</code>
            <span>{displayStatus(selectedRun.status)}</span>
            <span className="meta">结束 {formatRunTime(selectedRun.finishedAt)}</span>
            {selectedRun.error && <span>{selectedRun.error.message}</span>}
          </div>
        )}
        <RunRows
          {...selection}
          onSelectRun={(id) => {
            setHiddenRunId(undefined);
            selection.onSelectRun(id);
          }}
        />
      </div>
    </section>
  );
}
