import { useEffect, useMemo, useState } from "react";

type View = "overview" | "issue" | "evidence" | "deliverable";

type Issue = {
  id: string;
  planeId?: string;
  title: string;
  type: string;
  status: string;
  owner: string;
  description: string;
  evidenceCount: number;
  comments?: Array<{ id: string; text: string; createdAt: string }>;
};

type PlaneConnectionStatus = {
  configured: boolean;
  baseUrl?: string;
  workspaceSlug?: string;
  projectId?: string;
  user?: { id: string; email?: string; displayName?: string };
  projects?: Array<{ id: string; identifier: string; name: string; description?: string }>;
  error?: string;
};

type RunState = {
  id: string;
  status: string;
  evidenceCount: number;
  message: string;
  contextPackageId?: string;
};

const issues: Issue[] = [
  {
    id: "AI-014",
    title: "分析客服搜索行为与现有实现",
    type: "Reverse Engineering",
    status: "In progress",
    owner: "Investigator Agent",
    description: "追踪搜索请求从界面到本地服务的路径，并记录可验证的行为证据。",
    evidenceCount: 8,
  },
  {
    id: "AI-015",
    title: "形成客服自动化机会清单",
    type: "Problem Diagnosis",
    status: "In review",
    owner: "Consulting Lead",
    description: "基于访谈和流程资料，整理问题树、假设和需要客户确认的约束。",
    evidenceCount: 14,
  },
  {
    id: "AI-016",
    title: "生成首版实施路线图",
    type: "Solution Design",
    status: "Todo",
    owner: "Unassigned",
    description: "将已确认的问题转化为技术、流程和组织三个层面的实施路线图。",
    evidenceCount: 4,
  },
];

const navItems: Array<{ id: View; label: string; icon: string }> = [
  { id: "overview", label: "Project overview", icon: "⌂" },
  { id: "issue", label: "Issues", icon: "◈" },
  { id: "evidence", label: "Evidence", icon: "◇" },
  { id: "deliverable", label: "Deliverables", icon: "▤" },
];

function App() {
  const [activeView, setActiveView] = useState<View>("overview");
  const [selectedIssue, setSelectedIssue] = useState(issues[0]);
  const [runOpen, setRunOpen] = useState(true);
  const [connection, setConnection] = useState<PlaneConnectionStatus>({ configured: false });
  const [showConnect, setShowConnect] = useState(false);
  const [runState, setRunState] = useState<RunState | undefined>();
  const [workspaceIssues, setWorkspaceIssues] = useState<Issue[]>(issues);

  useEffect(() => {
    const desktop = window.dailyDesktop;
    if (!desktop) return;
    void desktop.getPlaneConnection().then(setConnection);
    void desktop.listLocalIssues().then((localIssues) => {
      const mappedIssues = localIssues.map(mapLocalIssue);
      if (mappedIssues.length === 0) return;
      setWorkspaceIssues(mappedIssues);
      setSelectedIssue((current) => current.id.startsWith("AI-") ? mappedIssues[0] : current);
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    const desktop = window.dailyDesktop;
    if (!desktop || !connection.configured || !connection.projectId || !selectedIssue.planeId) return;
    void desktop.getPlaneIssue({ issueId: selectedIssue.planeId ?? selectedIssue.id, projectId: connection.projectId }).then((issue) => {
      setSelectedIssue((current) => ({
        ...current,
        id: issue.identifier,
        planeId: issue.id,
        title: issue.name,
        description: issue.description ?? current.description,
        status: displayIssueStatus(issue.status),
      }));
      void desktop.listPlaneComments({ issueId: issue.id, projectId: connection.projectId }).then((comments) => {
        setSelectedIssue((current) => ({
          ...current,
          comments: comments.map((comment) => ({ id: comment.id, text: comment.commentText ?? stripHtml(comment.commentHtml), createdAt: comment.createdAt })),
        }));
      }).catch(() => undefined);
    }).catch(() => undefined);
  }, [connection.configured, connection.projectId, selectedIssue.id]);

  const activeLabel = useMemo(
    () => navItems.find((item) => item.id === activeView)?.label ?? "Project overview",
    [activeView],
  );

  function selectIssue(issue: Issue) {
    setSelectedIssue(issue);
    setActiveView("issue");
  }

  async function connectPlane(input: { baseUrl: string; workspaceSlug: string; apiKey: string; projectId?: string }) {
    if (!window.dailyDesktop) return;
    try {
      const next = await window.dailyDesktop.connectPlane(input);
      setConnection(next);
      setShowConnect(false);
    } catch (error) {
      setConnection({ configured: false, error: error instanceof Error ? error.message : String(error) });
    }
  }

  async function runIssue(issue: Issue) {
    setSelectedIssue(issue);
    setActiveView("issue");
    setRunOpen(true);
    if (!window.dailyDesktop) return;
    setRunState({ id: "pending", status: "running", evidenceCount: 0, message: "Starting Investigator Agent…" });
    try {
      const result = await window.dailyDesktop.startRun({
        issueId: issue.id,
        question: issue.description,
        targetPath: "workspace://current-project",
        planeIssueId: issue.planeId,
      });
      setRunState({
        id: result.run.id,
        status: result.run.status,
        evidenceCount: result.evidence.length,
        message: "Evidence captured and saved locally.",
        contextPackageId: result.contextPackage?.id,
      });
      if (connection.configured && connection.projectId && issue.planeId) {
        const comments = await window.dailyDesktop.listPlaneComments({ issueId: issue.planeId, projectId: connection.projectId });
        setSelectedIssue((current) => ({
          ...current,
          comments: comments.map((comment) => ({ id: comment.id, text: comment.commentText ?? stripHtml(comment.commentHtml), createdAt: comment.createdAt })),
        }));
      }
    } catch (error) {
      setRunState({ id: "failed", status: "failed", evidenceCount: 0, message: error instanceof Error ? error.message : String(error) });
    }
  }

  async function createSolutionIssue(issue: Issue) {
    if (!runState?.contextPackageId || !window.dailyDesktop) return;
    try {
      const created = await window.dailyDesktop.createSolutionIssue({
        sourceIssueId: issue.id,
        contextPackageId: runState.contextPackageId,
        title: `Solution handoff: ${issue.title}`,
      });
      setRunState({ ...runState, message: `Created ${created.identifier} in Daily.` });
    } catch (error) {
      setRunState({ ...runState, message: error instanceof Error ? error.message : String(error) });
    }
  }

  async function addComment(issue: Issue, text: string) {
    if (!window.dailyDesktop || !connection.configured || !connection.projectId || !issue.planeId) return;
    try {
      const comment = await window.dailyDesktop.addPlaneComment({ issueId: issue.planeId ?? issue.id, text, projectId: connection.projectId });
      setSelectedIssue((current) => ({
        ...current,
        comments: [...(current.comments ?? []), { id: comment.id, text: comment.commentText ?? stripHtml(comment.commentHtml), createdAt: comment.createdAt }],
      }));
    } catch (error) {
      setRunState((current) => ({
        id: current?.id ?? "comment",
        status: current?.status ?? "ready",
        evidenceCount: current?.evidenceCount ?? 0,
        contextPackageId: current?.contextPackageId,
        message: error instanceof Error ? error.message : String(error),
      }));
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-lockup">
          <div className="brand-mark">D</div>
          <div>
            <div className="brand-name">Daily</div>
            <div className="brand-subtitle">Problem-to-Delivery Workbench</div>
          </div>
        </div>
        <div className="workspace-switcher">
          <span className="workspace-dot" />
          <span>{connection.configured ? `${connection.workspaceSlug ?? "Plane"} / connected` : "AI Transformation / Acme"}</span>
          <span className="chevron">⌄</span>
        </div>
        <div className="topbar-actions">
          <button className="quiet-button" type="button">⌘ K <span>Command</span></button>
          <button className="icon-button" type="button" aria-label="Search">⌕</button>
          <div className="sync-status"><span className="sync-dot" /> Synced</div>
          <button className="secondary-button" type="button" onClick={() => setShowConnect(true)}>{connection.configured ? "Plane connected" : "Connect Plane"}</button>
          <div className="avatar">YX</div>
        </div>
      </header>

      <div className="body-layout">
        <aside className="sidebar">
          <div className="sidebar-section-label">Workspace</div>
          <nav className="nav-list" aria-label="Primary navigation">
            {navItems.map((item) => (
              <button
                className={`nav-item ${activeView === item.id ? "active" : ""}`}
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
              >
                <span className="nav-icon">{item.icon}</span>
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          <div className="sidebar-section-label project-label">Project</div>
          <div className="project-tree">
            <div className="tree-row tree-root"><span>⌄</span><strong>AI adoption diagnosis</strong></div>
            <div className="tree-row"><span className="tree-line" /><span className="stage-dot discovery" /><span>Discovery</span><span className="count">3</span></div>
            <div className="tree-row"><span className="tree-line" /><span className="stage-dot research" /><span>Research</span><span className="count">8</span></div>
            <div className="tree-row"><span className="tree-line" /><span className="stage-dot diagnosis" /><span>Diagnosis</span><span className="count">4</span></div>
            <div className="tree-row"><span className="tree-line" /><span className="stage-dot solution" /><span>Solution</span><span className="count">2</span></div>
          </div>

          <div className="sidebar-spacer" />
          <div className="sidebar-footer">
            <button className="nav-item" type="button"><span className="nav-icon">◉</span><span>Agents</span><span className="status-pill">3 online</span></button>
            <button className="nav-item" type="button"><span className="nav-icon">⚙</span><span>Settings</span></button>
          </div>
        </aside>

        <main className="main-content">
          <div className="content-header">
            <div>
              <div className="breadcrumb">AI Transformation / Acme <span>›</span> {activeLabel}</div>
              <h1>{activeView === "overview" ? "AI adoption diagnosis" : activeLabel}</h1>
            </div>
            <div className="header-actions">
              <button className="secondary-button" type="button">Share</button>
              <button className="primary-button" type="button">+ New issue</button>
            </div>
          </div>

          {activeView === "overview" && <Overview items={workspaceIssues} onSelectIssue={selectIssue} />}
          {activeView === "issue" && <IssueWorkspace issue={selectedIssue} onRun={runIssue} onHandoff={createSolutionIssue} onComment={addComment} canHandoff={Boolean(runState?.contextPackageId)} canComment={Boolean(connection.configured && connection.projectId && selectedIssue.planeId)} />}
          {activeView === "evidence" && <EvidenceViewer />}
          {activeView === "deliverable" && <DeliverablePreview />}
        </main>

        <aside className="inspector">
          <div className="inspector-header">
            <div className="eyebrow">Active run</div>
            <button className="icon-button small" type="button" aria-label="More actions">•••</button>
          </div>
          <div className="run-card">
            <div className="run-card-top"><span className="run-status-dot" /> {runState?.status ?? "Ready"}</div>
            <h3>Investigator Agent</h3>
            <p>{runState?.message ?? "Run a research Issue to capture evidence."}</p>
            <div className="run-progress"><span style={{ width: runState?.status === "completed" ? "100%" : runState ? "62%" : "0%" }} /></div>
            <div className="run-meta"><span>{runState ? `Run ${runState.id.slice(0, 8)}` : "No active run"}</span><span>{runState ? `${runState.evidenceCount} evidence` : "—"}</span></div>
          </div>
          <div className="inspector-section">
            <div className="inspector-title">Issue context</div>
            <div className="context-row"><span className="context-key">Issue</span><strong>{selectedIssue.id}</strong></div>
            <div className="context-row"><span className="context-key">Type</span><span className="type-chip">{selectedIssue.type}</span></div>
            <div className="context-row"><span className="context-key">Evidence</span><strong>{selectedIssue.evidenceCount} sources</strong></div>
            {runState?.contextPackageId && <div className="context-row"><span className="context-key">Context</span><strong>{runState.contextPackageId.slice(0, 16)}</strong></div>}
            <div className="context-row"><span className="context-key">Runtime</span><span>Local / macOS</span></div>
          </div>
          <div className="inspector-section">
            <div className="inspector-title">Approvals</div>
            <div className="approval-row"><span className="approval-check">✓</span><span>Read project files</span><span className="approved">Approved</span></div>
            <div className="approval-row"><span className="approval-pending">•</span><span>Write implementation</span><span className="pending">Waiting</span></div>
          </div>
          <button className="run-toggle" type="button" onClick={() => setRunOpen(!runOpen)}>{runOpen ? "Hide run console" : "Show run console"}<span>{runOpen ? "⌃" : "⌄"}</span></button>
        </aside>
      </div>

      {runOpen && <RunConsole />}
      {showConnect && <PlaneConnectModal connection={connection} onClose={() => setShowConnect(false)} onSubmit={connectPlane} />}
    </div>
  );
}

function Overview({ items, onSelectIssue }: { items: Issue[]; onSelectIssue: (issue: Issue) => void }) {
  return (
    <div className="overview-page">
      <section className="hero-card">
        <div>
          <div className="eyebrow">Current objective</div>
          <h2>Identify the highest-value AI adoption opportunities.</h2>
          <p>Turn interviews, operating data and technical constraints into a reviewed implementation roadmap.</p>
        </div>
        <div className="hero-metric"><strong>68%</strong><span>diagnosis complete</span><div className="metric-track"><i style={{ width: "68%" }} /></div></div>
      </section>
      <div className="overview-grid">
        <section className="panel progress-panel"><div className="panel-heading"><h3>Project progress</h3><button className="text-button" type="button">View stages</button></div><div className="stage-track"><Stage label="Discovery" value="Complete" tone="done" /><Stage label="Research" value="In progress" tone="active" /><Stage label="Diagnosis" value="Next" tone="next" /><Stage label="Solution" value="Planned" tone="next" /></div></section>
        <section className="panel attention-panel"><div className="panel-heading"><h3>Needs attention</h3><span className="alert-count">3</span></div><div className="attention-row"><span className="attention-icon amber">!</span><div><strong>2 evidence sources need review</strong><span>Interview Analysis · 12 min ago</span></div></div><div className="attention-row"><span className="attention-icon blue">↗</span><div><strong>Solution issue is ready to start</strong><span>AI-016 · Waiting for assignment</span></div></div><div className="attention-row"><span className="attention-icon purple">⌁</span><div><strong>Context package has changed</strong><span>Diagnosis v2 · 1 affected issue</span></div></div></section>
      </div>
      <section className="panel issue-panel"><div className="panel-heading"><div><h3>Active issues</h3><p>Work across people and agents</p></div><button className="text-button" type="button">View all</button></div><div className="issue-table"><div className="table-header"><span>Issue</span><span>Type</span><span>Owner</span><span>Status</span></div>{items.map((issue) => <button key={issue.id} className="issue-row" type="button" onClick={() => onSelectIssue(issue)}><span className="issue-title"><span className="issue-key">{issue.id}</span><strong>{issue.title}</strong></span><span><span className="type-chip">{issue.type}</span></span><span className="owner-cell"><span className="mini-avatar">{issue.owner === "Unassigned" ? "–" : issue.owner.slice(0, 2)}</span>{issue.owner}</span><span className={`issue-status ${issue.status.toLowerCase().replaceAll(" ", "-")}`}><i />{issue.status}</span></button>)}</div></section>
    </div>
  );
}

function Stage({ label, value, tone }: { label: string; value: string; tone: string }) {
  return <div className={`stage ${tone}`}><span className="stage-marker" /><div><strong>{label}</strong><span>{value}</span></div></div>;
}

function displayIssueStatus(status: string): string {
  const labels: Record<string, string> = {
    backlog: "Backlog",
    todo: "Todo",
    in_progress: "In progress",
    in_review: "In review",
    blocked: "Blocked",
    done: "Done",
    cancelled: "Cancelled",
  };
  return labels[status] ?? status;
}

function mapLocalIssue(issue: { id: string; typeId: string; title: string; description?: string; status: string; agentId?: string; outputContextPackageIds: string[] }): Issue {
  return {
    id: issue.id,
    title: issue.title,
    type: formatIssueType(issue.typeId),
    status: displayIssueStatus(issue.status),
    owner: issue.agentId === "agent-investigator" ? "Investigator Agent" : "Unassigned",
    description: issue.description ?? "No description provided.",
    evidenceCount: issue.outputContextPackageIds.length,
  };
}

function formatIssueType(typeId: string): string {
  const labels: Record<string, string> = {
    research: "Research",
    diagnosis: "Problem Diagnosis",
    solution: "Solution Design",
  };
  return labels[typeId] ?? typeId;
}

function stripHtml(value: string): string {
  return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function IssueWorkspace({ issue, onRun, onHandoff, onComment, canHandoff, canComment }: { issue: Issue; onRun: (issue: Issue) => void; onHandoff: (issue: Issue) => void; onComment: (issue: Issue, text: string) => Promise<void>; canHandoff: boolean; canComment: boolean }) {
  const [commentText, setCommentText] = useState("");
  const comments = issue.comments ?? [];
  return <div className="detail-page"><section className="panel issue-detail"><div className="detail-title-row"><div><span className="issue-key large">{issue.id}</span><span className="type-chip">{issue.type}</span><h2>{issue.title}</h2></div><div className="detail-actions"><button className="secondary-button" type="button" disabled={!canHandoff} onClick={() => onHandoff(issue)}>Create solution Issue</button><button className="primary-button" type="button" onClick={() => onRun(issue)}>Run analysis</button></div></div><p className="detail-description">{issue.description}</p><div className="acceptance-box"><div className="inspector-title">Completion criteria</div><div className="criterion done"><span>✓</span>Trace the request path with source references</div><div className="criterion done"><span>✓</span>Record observed behavior and limitations</div><div className="criterion"><span>○</span>Propose implementation handoff</div></div></section><section className="panel"><div className="panel-heading"><div><h3>Evidence produced</h3><p>{issue.evidenceCount} sources connected to this issue</p></div><button className="secondary-button" type="button">Open viewer</button></div><div className="evidence-list"><EvidenceRow title="Search request enters renderer bridge" source="src/renderer/search.ts · line 42" kind="Observed" /><EvidenceRow title="IPC call reaches local process" source="main/search-handler.ts · line 88" kind="Derived" /><EvidenceRow title="Network fallback remains unverified" source="Run #24 · limitation" kind="Unknown" /></div></section>{(canComment || comments.length > 0) && <section className="panel"><div className="panel-heading"><div><h3>Plane activity</h3><p>{comments.length} comments from the connected Work Item</p></div></div><div className="comment-list">{comments.map((comment) => <div className="comment-row" key={comment.id}><span className="comment-dot" /><div><strong>{comment.text}</strong><span>{new Date(comment.createdAt).toLocaleString()}</span></div></div>)}</div>{canComment && <form className="comment-form" onSubmit={(event) => { event.preventDefault(); const value = commentText.trim(); if (!value) return; void onComment(issue, value).then(() => setCommentText("")); }}><textarea value={commentText} onChange={(event) => setCommentText(event.target.value)} placeholder="Add context or a decision for this Work Item…" rows={3} /><button className="secondary-button" type="submit" disabled={!commentText.trim()}>Add comment</button></form>}</section>}</div>;
}

function PlaneConnectModal({ connection, onClose, onSubmit }: { connection: PlaneConnectionStatus; onClose: () => void; onSubmit: (input: { baseUrl: string; workspaceSlug: string; apiKey: string; projectId?: string }) => void }) {
  const [baseUrl, setBaseUrl] = useState(connection.baseUrl ?? "https://api.plane.so");
  const [workspaceSlug, setWorkspaceSlug] = useState(connection.workspaceSlug ?? "");
  const [projectId, setProjectId] = useState(connection.projectId ?? "");
  const [apiKey, setApiKey] = useState("");
  return <div className="modal-backdrop"><form className="connect-modal" onSubmit={(event) => { event.preventDefault(); onSubmit({ baseUrl, workspaceSlug, projectId: projectId || undefined, apiKey }); }}><div className="modal-header"><div><div className="eyebrow">Workspace connection</div><h2>Connect Plane</h2></div><button className="icon-button small" type="button" onClick={onClose} aria-label="Close">×</button></div><p className="modal-copy">Daily keeps the Plane API key in the Electron main process and stores it with the operating system secure storage when available.</p><label>Plane URL<input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://api.plane.so" required /></label><label>Workspace slug<input value={workspaceSlug} onChange={(event) => setWorkspaceSlug(event.target.value)} placeholder="my-team" required /></label><label>Project ID <span className="label-hint">optional</span><input value={projectId} onChange={(event) => setProjectId(event.target.value)} placeholder="project UUID" /></label><label>API key<input type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder="Plane personal access token" required /></label>{connection.error && <div className="modal-error">{connection.error}</div>}<div className="modal-actions"><button className="secondary-button" type="button" onClick={onClose}>Cancel</button><button className="primary-button" type="submit">Connect and test</button></div></form></div>;
}

function EvidenceRow({ title, source, kind }: { title: string; source: string; kind: string }) {
  return <div className="evidence-row"><span className="evidence-icon">◇</span><div><strong>{title}</strong><span>{source}</span></div><span className={`evidence-kind ${kind.toLowerCase()}`}>{kind}</span></div>;
}

function EvidenceViewer() {
  return <div className="detail-page"><section className="panel evidence-header-card"><div><div className="eyebrow">Evidence bundle</div><h2>Search behavior investigation</h2><p>8 sources · captured locally · last updated 3 minutes ago</p></div><button className="secondary-button" type="button">Export bundle</button></section><section className="panel"><div className="panel-heading"><div><h3>Claims and sources</h3><p>Every conclusion keeps its provenance and coverage</p></div><button className="text-button" type="button">Filter</button></div><div className="evidence-list"><EvidenceRow title="Renderer sends a normalized search query" source="app.asar / renderer / search module" kind="Observed" /><EvidenceRow title="Main process resolves the local index" source="app.asar / main / index handler" kind="Derived" /><EvidenceRow title="Remote fallback behavior is not covered" source="Static analysis coverage: 72%" kind="Unknown" /><EvidenceRow title="Index refresh runs after a mutation" source="Runtime trace · session 04" kind="Observed" /></div></section></div>;
}

function DeliverablePreview() {
  return <div className="detail-page"><section className="panel document-card"><div className="document-toolbar"><span className="document-status"><i /> Internal draft</span><div><button className="secondary-button" type="button">Compare versions</button><button className="primary-button" type="button">Request review</button></div></div><div className="document-body"><div className="eyebrow">Solution brief · v0.3</div><h2>AI adoption opportunities for Acme</h2><p className="document-lede">A prioritized roadmap derived from reviewed interview evidence, operating constraints and implementation feasibility.</p><h3>Executive decision</h3><p>Begin with agent-assisted knowledge retrieval in support operations. The opportunity has strong evidence coverage and a low integration barrier.</p><h3>Evidence basis</h3><div className="document-citation">[E-014] Customer support interviews · 6 excerpts <span>↗</span></div><div className="document-citation">[E-022] Existing search behavior analysis · REA Run #24 <span>↗</span></div></div></section></div>;
}

function RunConsole() {
  return <div className="run-console"><div className="console-heading"><div><span className="console-dot" /> Run console <span className="console-subtitle">Investigator Agent · Run #24</span></div><div className="console-actions"><button type="button">Clear</button><button type="button">⌃</button></div></div><div className="console-body"><div className="console-line"><span className="console-time">14:32:08</span><span className="console-agent">agent</span><span>Reading approved context package v2</span></div><div className="console-line"><span className="console-time">14:32:14</span><span className="console-tool">REA</span><span>analyze-javascript-application <em>completed</em></span></div><div className="console-line"><span className="console-time">14:32:27</span><span className="console-agent">agent</span><span>Captured 3 observations, 1 limitation, 1 unknown</span></div><div className="console-line active-line"><span className="console-time">14:32:31</span><span className="console-tool">REA</span><span>trace_feature <b>running…</b></span></div></div></div>;
}

export default App;
