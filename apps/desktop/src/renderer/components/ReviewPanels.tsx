import { useState } from "react";
import type { DeliveryArtifact, DeliveryVerification, DeliverableRecord, Desktop, EvidenceItem, Issue } from "../types";
import { displayStatus, formatRunTime } from "../utils";

export function IssueTraceabilityPanel({
  issue,
  artifacts,
  verifications,
  onOpenSource,
}: {
  issue: Issue;
  artifacts: DeliveryArtifact[];
  verifications: DeliveryVerification[];
  onOpenSource: (id: string) => void;
}) {
  return (
    <section className="panel traceability-panel">
      <div className="panel-heading">
        <h3>任务溯源</h3>
      </div>
      <dl className="traceability-grid">
        <div>
          <dt>上游 Issue</dt>
          <dd>
            {issue.parentIssueId
              ? <button className="text-button" type="button" onClick={() => onOpenSource(issue.parentIssueId!)}>
                打开上游任务 {issue.parentIssueId}
              </button>
              : "—"}
          </dd>
        </div>
        <div>
          <dt>输入上下文</dt>
          <dd>
            <code>{issue.inputContextPackageIds?.join("、") || "—"}</code>
          </dd>
        </div>
        <div>
          <dt>输出上下文</dt>
          <dd>
            <code>{issue.outputContextPackageIds?.join("、") || "—"}</code>
          </dd>
        </div>
        <div>
          <dt>关联产物</dt>
          <dd>{artifacts.map((item) => item.name).join("、") || issue.artifactIds?.join("、") || "—"}</dd>
        </div>
        <div>
          <dt>技术验证</dt>
          <dd>{verifications.map((item) => `${item.kind} · ${displayStatus(item.status)}`).join("、") || "—"}</dd>
        </div>
      </dl>
    </section>
  );
}

type ConflictReviewInput = Parameters<NonNullable<Desktop["reviewContextConflict"]>>[0];

export function ContextConflictPanel({
  items,
  onReview,
  busy,
}: {
  items: IssueContextConflictRecord[];
  busy: boolean;
  onReview?: (input: ConflictReviewInput) => Promise<void>;
}) {
  const [activeId, setActiveId] = useState<string>();
  const selected = items.find((item) => item.conflict.id === activeId) ?? items[0];
  if (!selected) return null;

  return (
    <div className="context-conflicts">
      <div className="conflict-heading">
        <strong>结论冲突</strong>
        <span className="meta">{items.length} 条</span>
      </div>
      <div className="conflict-list">
        {items.map(({ conflict }) => (
          <button
            className="conflict-row"
            type="button"
            key={conflict.id}
            aria-pressed={conflict.id === selected.conflict.id}
            onClick={() => setActiveId(conflict.id)}
          >
            <span>{conflict.statement}</span>
            <span className="type-chip">{displayStatus(conflict.reviewStatus ?? conflict.status)}</span>
          </button>
        ))}
      </div>
      <ConflictEditor key={selected.conflict.id} item={selected} busy={busy} onReview={onReview} />
    </div>
  );
}

function ConflictEditor({
  item,
  onReview,
  busy,
}: {
  item: IssueContextConflictRecord;
  onReview?: (input: ConflictReviewInput) => Promise<void>;
  busy: boolean;
}) {
  const [resolution, setResolution] = useState(item.conflict.resolution ?? "");
  const [selectedViewId, setSelectedViewId] = useState("");

  function review(status: ConflictReviewInput["status"]) {
    void onReview?.({
      contextPackageId: item.contextPackageId,
      conflictId: item.conflict.id,
      status,
      resolution: resolution.trim() || undefined,
      selectedViewId: selectedViewId || undefined,
    });
  }

  return (
    <div className="conflict-editor">
      {item.views.length > 0 && (
        <fieldset className="conflict-views">
          <legend>冲突观点</legend>
          {item.views.map((view) => (
            <label key={view.id} className="conflict-view">
              {onReview && (
                <input
                  type="radio"
                  name={`conflict-${item.contextPackageId}-${item.conflict.id}`}
                  checked={selectedViewId === view.id}
                  onChange={() => setSelectedViewId(view.id)}
                />
              )}
              <span>
                <strong>{view.statement}</strong>
                <small>
                  {view.agentId ?? "来源"}
                  {view.confidence !== undefined && ` · 置信度 ${Math.round(view.confidence * 100)}%`}
                </small>
                {view.evidenceIds.length > 0 && <code>{view.evidenceIds.join("、")}</code>}
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {onReview && (
        <>
          <label>
            审核说明
            <textarea rows={3} value={resolution} onChange={(event) => setResolution(event.target.value)} />
          </label>
          <div className="detail-actions">
            <button className="text-button" type="button" disabled={busy} onClick={() => review("in_review")}>
              标为审核中
            </button>
            <button
              className="secondary-button"
              type="button"
              disabled={busy || !resolution.trim()}
              onClick={() => review("accepted_uncertainty")}
            >
              接受不确定性
            </button>
            <button
              className="primary-button"
              type="button"
              disabled={busy || (!resolution.trim() && !selectedViewId)}
              onClick={() => review("resolved")}
            >
              解决冲突
            </button>
          </div>
        </>
      )}
    </div>
  );
}

type RecordConflictInput = Parameters<NonNullable<Desktop["recordContextConflict"]>>[0];

export function RecordConflictForm({ context, busy, onRecord }: {
  context: ContextPackageRecord;
  busy: boolean;
  onRecord: (input: RecordConflictInput) => Promise<boolean>;
}) {
  const [statement, setStatement] = useState("");
  const [left, setLeft] = useState("");
  const [right, setRight] = useState("");
  const findings = (context.findings ?? []).filter((finding) => finding.evidenceIds.length);
  if (findings.length < 2) return null;
  const options = (except: string) => findings.filter((finding) => finding.id !== except).map((finding) =>
    <option key={finding.id} value={finding.id}>{finding.statement.slice(0, 150)}</option>);
  return (
    <details className="conflict-editor">
      <summary>记录证据冲突</summary>
      <form onSubmit={async (event) => {
        event.preventDefault();
        const section = event.currentTarget.closest("details");
        if (await onRecord({ contextPackageId: context.id, statement, findingIds: [left, right] })) {
          if (section) section.open = false;
          setStatement("");
          setLeft("");
          setRight("");
        }
      }}>
        <label>第一条发现
          <select required value={left} onChange={(event) => setLeft(event.target.value)}>
            <option value="">请选择</option>{options(right)}
          </select>
        </label>
        <label>第二条发现
          <select required value={right} onChange={(event) => setRight(event.target.value)}>
            <option value="">请选择</option>{options(left)}
          </select>
        </label>
        <label>冲突说明
          <textarea required maxLength={1000} value={statement} onChange={(event) => setStatement(event.target.value)} />
        </label>
        <button className="secondary-button" type="submit" disabled={busy || !left || !right || !statement.trim()}>保存冲突</button>
      </form>
    </details>
  );
}

export function EvidenceRow({
  id,
  title,
  source,
  kind,
  status,
  onApprove,
  busy,
}: EvidenceItem & {
  onApprove?: (id: string) => void;
  busy?: boolean;
}) {
  return (
    <div className="evidence-row">
      <div>
        <strong>{title}</strong>
        <small>{source}</small>
      </div>
      <span className="type-chip">{kind}</span>
      <span className="meta">{displayStatus(status)}</span>
      {onApprove && ["captured", "normalized", "reviewed"].includes(status) && (
        <button className="secondary-button" type="button" disabled={busy} onClick={() => onApprove(id)}>
          批准
        </button>
      )}
    </div>
  );
}

export function EvidenceViewer({
  issue,
  evidence,
  busy,
  onReviewEvidence,
}: {
  issue: Issue;
  evidence: EvidenceItem[];
  busy: boolean;
  onReviewEvidence: (id: string, status: "approved") => Promise<void>;
}) {
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>{issue.title}</h2>
          <p>
            {issue.id} · {evidence.length} 条证据
          </p>
        </div>
      </div>
      <div className="evidence-list">
        {evidence.length > 0 ? (
          evidence.map((item) => (
            <EvidenceRow
              key={item.id}
              {...item}
              busy={busy}
              onApprove={(id) => void onReviewEvidence(id, "approved")}
            />
          ))
        ) : (
          <p className="empty-state">此 Issue 暂无证据，可在任务页运行分析。</p>
        )}
      </div>
    </section>
  );
}

export function DeliverablePreview({
  deliverables,
  selectedIssueId,
  busy,
  onExport,
}: {
  deliverables: DeliverableRecord[];
  selectedIssueId: string;
  busy: boolean;
  onExport: (deliverable: DeliverableRecord) => Promise<void>;
}) {
  const [selectedId, setSelectedId] = useState<string>();
  const items = deliverables.filter((item) => item.issueId === selectedIssueId);
  const deliverable = items.find((item) => item.id === selectedId) ?? items.at(-1);
  return (
    <section className="panel document-card">
      <div className="panel-heading">
        <div>
          <h2>Markdown 交付物</h2>
          <p>
            {selectedIssueId} · {items.length} 份
          </p>
        </div>
        {deliverable && (
          <button className="secondary-button" type="button" disabled={busy} onClick={() => void onExport(deliverable)}>
            导出 .md
          </button>
        )}
      </div>
      {deliverable ? (
        <div className="document-body">
          {items.length > 1 && (
            <label>
              交付物版本
              <select value={deliverable.id} onChange={(event) => setSelectedId(event.target.value)}>
                {items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title} · {formatRunTime(item.updatedAt)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <h3>{deliverable.title}</h3>
          <p className="meta">
            {displayStatus(deliverable.status)} · 更新于 {formatRunTime(deliverable.updatedAt)}
          </p>
          <pre className="document-markdown">{deliverable.content}</pre>
        </div>
      ) : (
        <p className="empty-state">此 Issue 暂无交付物。批准上下文包后可在任务页生成 Markdown。</p>
      )}
    </section>
  );
}
