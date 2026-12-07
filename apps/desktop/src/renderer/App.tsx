import { useEffect, useMemo, useState, type FormEvent } from "react";

type View = "overview" | "issue" | "evidence" | "deliverable";

type Issue = {
  id: string;
  typeId?: string;
  projectId?: string;
  parentIssueId?: string;
  outputContextPackageIds?: string[];
  inputContextPackageIds?: string[];
  artifactIds?: string[];
  customFields?: Record<string, unknown>;
  completionCriteria?: Array<{ id: string; description: string; kind: string; required: boolean }>;
  stageId?: string;
  rawStatus?: string;
  agentId?: string;
  agentIds?: string[];
  squadId?: string;
  squadStrategy?: "sequential" | "parallel";
  title: string;
  type: string;
  status: string;
  owner: string;
  description: string;
  evidenceCount: number;
  evidence?: EvidenceItem[];
  runs?: RunRecord[];
  runCount?: number;
};

type SquadMemberConfig = { agentId: string; role: string };

type SquadState = {
  squadRun: SquadRunRecord;
  childRuns: SquadChildRunRecord[];
  summaryOutputEvidenceIds: string[];
  contextPackageId?: string;
  message?: string;
};

type ContextPackageState = ContextPackageRecord;

type EvidenceItem = {
  id: string;
  title: string;
  source: string;
  kind: string;
  status: string;
  producedAt?: string;
};

type RunRecord = {
  id: string;
  issueId: string;
  agentId?: string;
  squadRunId?: string;
  runtimeId?: string;
  status: string;
  connectorCallIds: string[];
  outputEvidenceIds: string[];
  trigger: { kind: string; actorId?: string; sourceId?: string };
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  finishedAt?: string;
  error?: { code: string; message: string; retryable: boolean; details?: unknown };
};

type RunState = {
  id: string;
  issueId?: string;
  agentId?: string;
  connectorId?: string;
  status: string;
  evidenceCount: number;
  message: string;
  startedAt?: string;
  finishedAt?: string;
  contextPackageId?: string;
  contextStatus?: string;
  deliverableId?: string;
};

type GitHubDeliveryInput = {
  capability: "create_branch" | "create_pull_request" | "get_checks";
  repository: string;
  branch?: string;
  baseRef?: string;
  title?: string;
  body?: string;
  head?: string;
  base?: string;
  ref?: string;
};

type DeliveryArtifact = { id: string; kind: string; name: string; uri?: string };
type DeliveryVerification = { id: string; kind: string; status: string; summary: string };

type DeliverableRecord = {
  id: string;
  issueId: string;
  title: string;
  format: string;
  content: string;
  sourceContextPackageIds: string[];
  status: string;
  createdAt: string;
  updatedAt: string;
};

type AgentFormInput = {
  name: string;
  description?: string;
  instructions: string;
  connectorIds: string[];
  model?: { provider: string; model: string; temperature?: number };
  budget?: { maxTokens?: number };
  access: DailyAgent["access"];
  approvalPolicy: DailyAgent["approvalPolicy"];
};

const navItems: Array<{ id: View; label: string; icon: string }> = [
  { id: "overview", label: "Project overview", icon: "⌂" },
  { id: "issue", label: "Issues", icon: "◈" },
  { id: "evidence", label: "Evidence", icon: "◇" },
  { id: "deliverable", label: "Deliverables", icon: "▤" },
];

function App() {
  const [activeView, setActiveView] = useState<View>("overview");
  const [selectedIssue, setSelectedIssue] = useState<Issue | undefined>();
  const [runOpen, setRunOpen] = useState(true);
  const [runState, setRunState] = useState<RunState | undefined>();
  const [selectedRunId, setSelectedRunId] = useState<string | undefined>();
  const [workspaceIssues, setWorkspaceIssues] = useState<Issue[]>([]);
  const [workspaceMeta, setWorkspaceMeta] = useState<{ workspace: { id: string; name: string }; projects: Array<{ id: string; name: string; stageIds: string[]; issueTypeIds: string[] }>; stages: Array<{ id: string; name: string; position: number }> }>();
  const [workspaceRoot, setWorkspaceRoot] = useState<string | undefined>();
  const [selectedProjectId, setSelectedProjectId] = useState<string | undefined>();
  const [issueTypes, setIssueTypes] = useState<Array<{ id: string; projectId?: string; name: string; fieldDefinitions?: Array<{ id: string; name: string; label: string; type: string; required: boolean; options?: string[] }>; completionCriteria?: Array<{ id: string; description: string; kind: string; required: boolean }> }>>([]);
  const [agents, setAgents] = useState<DailyAgent[]>([]);
  const [deliverables, setDeliverables] = useState<DeliverableRecord[]>([]);
  const [showNewIssue, setShowNewIssue] = useState(false);
  const [showAgents, setShowAgents] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [reaSettings, setReaSettings] = useState<ReaCliSettings>({ configured: false, args: [], envKeys: [] });
  const [reaHealth, setReaHealth] = useState<ReaHealthStatus | undefined>();
  const [connectorStatuses, setConnectorStatuses] = useState<Array<{ id: string; name: string; kind: string; capabilities: Array<{ name: string; access: string; requiresApproval: boolean }>; ok: boolean; message?: string }>>([]);
  const [squadState, setSquadState] = useState<SquadState | undefined>();
  const [showSquadConfig, setShowSquadConfig] = useState(false);
  const [githubSource, setGithubSource] = useState<GitHubSourceConfig>({ configured: false });
  const [showGithubSource, setShowGithubSource] = useState(false);
  const [showGithubDelivery, setShowGithubDelivery] = useState(false);
  const [showIssueEditor, setShowIssueEditor] = useState(false);
  const [contextPackage, setContextPackage] = useState<ContextPackageState | undefined>();
  const [issueConflicts, setIssueConflicts] = useState<IssueContextConflictRecord[]>([]);
  const [squadControlBusy, setSquadControlBusy] = useState(false);
  const [deliveryArtifacts, setDeliveryArtifacts] = useState<DeliveryArtifact[]>([]);
  const [deliveryVerifications, setDeliveryVerifications] = useState<DeliveryVerification[]>([]);

  useEffect(() => {
    const desktop = window.dailyDesktop;
    if (!desktop) return;
    void desktop.getWorkspace().then((workspace) => {
      setWorkspaceRoot(workspace.workspaceRoot);
      setWorkspaceMeta({ workspace: workspace.workspace, projects: workspace.projects, stages: workspace.stages });
      setSelectedProjectId(workspace.selectedProjectId ?? workspace.projects[0]?.id);
    });
    void desktop.listAgents().then((items) => setAgents(items)).catch(() => undefined);
    void desktop.listDeliverables().then((items) => setDeliverables(items)).catch(() => undefined);
    void desktop.getReaCliConfig().then(setReaSettings).catch(() => undefined);
    void desktop.listConnectors().then(setConnectorStatuses).catch(() => undefined);
    void desktop.getGitHubConnection?.().then((connection) => setGithubSource({ configured: connection.configured, repository: connection.repository, ref: connection.branch, baseUrl: connection.baseUrl, error: connection.error })).catch((error) => setGithubSource({ configured: false, error: error instanceof Error ? error.message : String(error) }));
  }, []);

  useEffect(() => {
    const desktop = window.dailyDesktop;
    if (!desktop || !selectedProjectId) return;
    void desktop.listIssueTypes(selectedProjectId).then((types) => setIssueTypes(types)).catch(() => undefined);
    void desktop.listLocalIssues().then((localIssues) => {
      const mappedIssues = localIssues.filter((issue) => issue.projectId === selectedProjectId).map((issue) => mapLocalIssue(issue, agents));
      setWorkspaceIssues(mappedIssues);
      setSelectedIssue((current) => mappedIssues.find((issue) => issue.id === current?.id) ?? mappedIssues[0]);
    }).catch(() => undefined);
  }, [selectedProjectId, agents]);

  useEffect(() => {
    const desktop = window.dailyDesktop;
    if (!desktop?.listIssueConflicts) {
      setIssueConflicts([]);
      return;
    }
    if (!selectedIssue) {
      setIssueConflicts([]);
      return;
    }
    const issue = selectedIssue;
    let active = true;
    void desktop.listIssueConflicts(issue.id).then(async (conflicts) => {
      if (!active) return;
      setIssueConflicts(conflicts);
      const first = conflicts[0];
      if (first && desktop.getContextConflictSources) {
        const sources = await desktop.getContextConflictSources({ contextPackageId: first.contextPackageId, conflictId: first.conflict.id });
        if (!active) return;
        setContextPackage((current) => current ? { ...current, conflictingViews: sources.views, contradictions: conflicts.map((item) => item.conflict) } : current);
      }
    }).catch(() => { if (active) setIssueConflicts([]); });
    return () => { active = false; };
  }, [selectedIssue?.id]);

  useEffect(() => {
    const desktop = window.dailyDesktop;
    const contextPackageId = runState?.contextPackageId;
    if (!desktop || !contextPackageId) {
      setContextPackage(undefined);
      return;
    }
    let active = true;
    void desktop.getContextPackage(contextPackageId).then((result) => {
      if (active && result) setContextPackage(result as ContextPackageState);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [runState?.contextPackageId]);

  useEffect(() => {
    const desktop = window.dailyDesktop;
    if (!desktop || !selectedIssue) return;
    const issue = selectedIssue;
    let active = true;
    void Promise.all([desktop.listIssueRuns(issue.id), desktop.listIssueEvidence(issue.id)]).then(([runs, evidence]) => {
      if (!active) return;
      const mappedEvidence = mapEvidence(evidence);
      setSelectedIssue((current) => current ? ({ ...current, evidenceCount: mappedEvidence.length, evidence: mappedEvidence, runs, runCount: runs.length }) : current);
      setSelectedRunId((current) => current && runs.some((run) => run.id === current) ? current : runs.at(-1)?.id);
      setRunState((current) => {
        if (current?.issueId === issue.id && current.status === "running") return current;
        const latest = runs.at(-1);
        return latest ? runToState(latest) : undefined;
      });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [selectedIssue?.id]);

  useEffect(() => {
    const desktop = window.dailyDesktop;
    if (!desktop || !selectedIssue) return;
    void Promise.all([
      desktop.listArtifacts?.(selectedIssue.id) ?? Promise.resolve([]),
      desktop.listVerifications?.(selectedIssue.id) ?? Promise.resolve([]),
    ]).then(([artifacts, verifications]) => {
      setDeliveryArtifacts(artifacts as DeliveryArtifact[]);
      setDeliveryVerifications(verifications as DeliveryVerification[]);
    });
  }, [selectedIssue?.id]);

  const currentProject = workspaceMeta?.projects.find((project) => project.id === selectedProjectId) ?? workspaceMeta?.projects[0];
  const visibleStages = workspaceMeta?.stages.filter((stage) => currentProject?.stageIds.includes(stage.id)) ?? [];
  const activeLabel = useMemo(
    () => navItems.find((item) => item.id === activeView)?.label ?? "Project overview",
    [activeView],
  );

  function selectIssue(issue: Issue) {
    setSelectedIssue(issue);
    setActiveView("issue");
  }

  async function runIssue(issue: Issue) {
    setSelectedIssue(issue);
    setActiveView("issue");
    setRunOpen(true);
    if (!window.dailyDesktop) return;
    setRunState({ id: "pending", issueId: issue.id, agentId: issue.agentId, status: "running", evidenceCount: 0, message: "Starting Investigator Agent…", startedAt: new Date().toISOString() });
    try {
      const result = await window.dailyDesktop.startRun({
        issueId: issue.id,
        question: issue.description,
        targetPath: "workspace://current-project",
      });
      setRunState({
        id: result.run.id,
        issueId: result.run.issueId,
        agentId: result.run.agentId,
        status: result.run.status,
        evidenceCount: result.evidence.length,
        message: result.run.status === "awaiting_approval" ? "Waiting for human approval before continuing." : "Evidence captured and saved locally.",
        startedAt: result.run.startedAt,
        finishedAt: result.run.finishedAt,
        contextPackageId: result.contextPackage?.id,
      });
      const [runs, evidence] = await Promise.all([window.dailyDesktop.listIssueRuns(issue.id), window.dailyDesktop.listIssueEvidence(issue.id)]);
      const mappedEvidence = mapEvidence(evidence);
      setSelectedIssue((current) => current ? ({ ...current, evidenceCount: mappedEvidence.length, evidence: mappedEvidence, runs, runCount: runs.length }) : current);
      setSelectedRunId(result.run.id);
    } catch (error) {
      setRunState({ id: "failed", status: "failed", evidenceCount: 0, message: error instanceof Error ? error.message : String(error) });
    }
  }

  async function approveCurrentRun() {
    const desktop = window.dailyDesktop;
    if (!desktop?.approveRun || !runState?.id || !selectedIssue) return;
    const selectedRun = selectedIssue.runs?.find((run) => run.id === runState.id);
    try {
      const result = await desktop.approveRun({ runId: runState.id, approverId: "desktop-user" });
      setRunState({
        id: result.run.id,
        issueId: result.run.issueId,
        agentId: result.run.agentId,
        status: result.run.status,
        evidenceCount: result.evidence.length,
        message: result.contextPackage ? "Approval recorded. Evidence captured and saved locally." : "Approval recorded. The Squad can continue with the remaining Agents.",
        startedAt: result.run.startedAt,
        finishedAt: result.run.finishedAt,
        contextPackageId: result.contextPackage?.id,
      });
      if (result.contextPackage) setContextPackage(result.contextPackage);
      if (selectedRun?.squadRunId && desktop.getSquadStatus) {
        const status = await desktop.getSquadStatus(selectedRun.squadRunId);
        if (status) setSquadState((current) => current ? { ...current, ...status, message: status.childRuns.some((child) => child.status === "awaiting_approval") ? "Squad is waiting for another approval." : `Squad Run ${status.squadRun.status}.` } : { ...status });
      }
      const [runs, evidence] = await Promise.all([desktop.listIssueRuns(selectedIssue.id), desktop.listIssueEvidence(selectedIssue.id)]);
      const mappedEvidence = mapEvidence(evidence);
      setSelectedIssue((current) => current ? ({ ...current, evidenceCount: mappedEvidence.length, evidence: mappedEvidence, runs, runCount: runs.length }) : current);
      setSelectedRunId(result.run.id);
    } catch (error) {
      setRunState((current) => ({ id: current?.id ?? runState.id, issueId: selectedIssue.id, status: "failed", evidenceCount: current?.evidenceCount ?? 0, message: error instanceof Error ? error.message : String(error) }));
    }
  }

  async function cancelCurrentRun() {
    const desktop = window.dailyDesktop;
    if (!desktop?.cancelRun || !runState?.id || !selectedIssue) return;
    try {
      const run = await desktop.cancelRun({ runId: runState.id, reason: "Cancelled from Daily desktop" });
      setRunState(runToState({ ...run, issueId: selectedIssue.id, agentId: selectedIssue.agentId, connectorCallIds: [], trigger: { kind: "manual" }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }));
    } catch (error) {
      setRunState((current) => current ? { ...current, status: "failed", message: error instanceof Error ? error.message : String(error) } : current);
    }
  }

  async function retryCurrentRun() {
    const desktop = window.dailyDesktop;
    if (!desktop?.retryRun || !runState?.id || !selectedIssue) return;
    try {
      const result = await desktop.retryRun({ runId: runState.id, reason: "Retry requested from Daily desktop" });
      setRunState({ id: result.run.id, issueId: result.run.issueId, agentId: result.run.agentId, status: result.run.status, evidenceCount: result.evidence.length, message: result.run.status === "awaiting_approval" ? "Waiting for approval before retrying the GitHub action." : "Run retry completed.", startedAt: result.run.startedAt, finishedAt: result.run.finishedAt });
      setSelectedRunId(result.run.id);
      const [runs, evidence] = await Promise.all([desktop.listIssueRuns(selectedIssue.id), desktop.listIssueEvidence(selectedIssue.id)]);
      const mappedEvidence = mapEvidence(evidence);
      setSelectedIssue((current) => current ? ({ ...current, runs, evidence: mappedEvidence, evidenceCount: mappedEvidence.length, runCount: runs.length }) : current);
    } catch (error) {
      setRunState((current) => current ? { ...current, status: "failed", message: error instanceof Error ? error.message : String(error) } : current);
    }
  }

  async function runGitHubResearch(issue: Issue) {
    const desktop = window.dailyDesktop;
    if (!desktop?.readGitHub) {
      setRunState({ id: "github-unavailable", issueId: issue.id, status: "failed", evidenceCount: 0, message: "GitHub research is unavailable until the desktop GitHub connector is configured." });
      return;
    }
    if (!githubSource.configured || !githubSource.repository) {
      setShowGithubSource(true);
      return;
    }
    setSelectedIssue(issue);
    setActiveView("issue");
    setRunOpen(true);
    setRunState({ id: "github-pending", issueId: issue.id, status: "running", evidenceCount: 0, message: `Researching ${githubSource.repository}…`, startedAt: new Date().toISOString() });
    try {
      const result = await desktop.readGitHub({ capability: "list_issues", repository: githubSource.repository, ref: githubSource.ref, issueId: issue.id, persistEvidence: true });
      const evidenceCount = result.savedEvidence?.length ?? result.evidence?.length ?? result.evidenceDrafts?.length ?? 0;
      setRunState({ id: `github-${Date.now()}`, issueId: issue.id, status: "completed", evidenceCount, message: `GitHub research captured ${evidenceCount} Evidence item(s).`, finishedAt: new Date().toISOString() });
      setGithubSource((current) => ({ ...current, error: undefined }));
      const [runs, evidence] = await Promise.all([desktop.listIssueRuns(issue.id), desktop.listIssueEvidence(issue.id)]);
      const mappedEvidence = mapEvidence(evidence);
      setSelectedIssue((current) => current ? ({ ...current, evidenceCount: mappedEvidence.length, evidence: mappedEvidence, runs, runCount: runs.length }) : current);
    } catch (error) {
      setRunState({ id: "github-failed", issueId: issue.id, status: "failed", evidenceCount: 0, message: error instanceof Error ? error.message : String(error) });
    }
  }

  async function runGitHubDelivery(issue: Issue, input: GitHubDeliveryInput) {
    const desktop = window.dailyDesktop;
    if (!desktop?.startGitHubDelivery || !input.repository) return;
    setRunOpen(true);
    setRunState({ id: "github-delivery-pending", issueId: issue.id, status: "running", evidenceCount: 0, message: `Starting GitHub ${input.capability.replaceAll("_", " ")}…`, startedAt: new Date().toISOString() });
    try {
      const result = await desktop.startGitHubDelivery({ issueId: issue.id, ...input, actorId: "desktop-user" });
      setRunState({ id: result.run.id, issueId: result.run.issueId, agentId: result.run.agentId, status: result.run.status, evidenceCount: result.evidence.length, message: result.run.status === "awaiting_approval" ? "Waiting for approval before the GitHub action." : "GitHub delivery completed and was recorded locally.", startedAt: result.run.startedAt, finishedAt: result.run.finishedAt });
      const [runs, evidence, artifacts, verifications] = await Promise.all([
        desktop.listIssueRuns(issue.id),
        desktop.listIssueEvidence(issue.id),
        desktop.listArtifacts?.(issue.id) ?? Promise.resolve([]),
        desktop.listVerifications?.(issue.id) ?? Promise.resolve([]),
      ]);
      setDeliveryArtifacts(artifacts as DeliveryArtifact[]);
      setDeliveryVerifications(verifications as DeliveryVerification[]);
      const mappedEvidence = mapEvidence(evidence);
      setSelectedIssue((current) => current ? ({ ...current, evidenceCount: mappedEvidence.length, evidence: mappedEvidence, runs, runCount: runs.length }) : current);
      setSelectedRunId(result.run.id);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      try {
        const runs = await desktop.listIssueRuns(issue.id);
        const latest = runs.at(-1);
        if (latest) {
          setSelectedRunId(latest.id);
          setSelectedIssue((current) => current ? { ...current, runs, runCount: runs.length } : current);
          setRunState({ ...runToState(latest), message });
          return;
        }
      } catch {
        // Preserve the original delivery error when Run history cannot be read.
      }
      setRunState({ id: "github-delivery-failed", issueId: issue.id, status: "failed", evidenceCount: 0, message });
    }
  }

  async function runSquad(issue: Issue, members: SquadMemberConfig[], strategy: "sequential" | "parallel") {
    const desktop = window.dailyDesktop;
    if (!desktop) return;
    if (members.length === 0) {
      setRunState({ id: "squad-config", issueId: issue.id, status: "failed", evidenceCount: 0, message: "Select at least one Agent for this Squad." });
      return;
    }
    setSelectedIssue(issue);
    setActiveView("issue");
    setRunOpen(true);
    setRunState({ id: "squad-pending", issueId: issue.id, status: "running", evidenceCount: 0, message: `Starting ${members.length} Agent Squad…`, startedAt: new Date().toISOString() });
    setShowSquadConfig(false);
    try {
      await desktop.assignIssueAgents({ issueId: issue.id, agentIds: members.map((member) => member.agentId), strategy });
      setSelectedIssue((current) => current ? ({ ...current, agentId: members[0].agentId, agentIds: members.map((member) => member.agentId), squadStrategy: strategy }) : current);
      const created = await desktop.createSquadRun({ issueId: issue.id, strategy });
      setSquadState({ squadRun: created, childRuns: [], summaryOutputEvidenceIds: [], message: "Squad Run queued." });
      const execute = async (member: SquadMemberConfig) => {
        const result = await desktop.executeSquadAgent({
          squadRunId: created.id,
          agentId: member.agentId,
          question: issue.description,
          targetPath: "workspace://current-project",
          actorId: "desktop-user",
        });
        const status = await desktop.getSquadStatus(created.id);
        if (status) setSquadState((current) => current ? { ...current, ...status, message: `${member.role} completed.` } : { ...status });
        return result;
      };
      if (strategy === "parallel") await Promise.all(members.map(execute));
      else {
        for (const member of members) {
          const result = await execute(member);
          if (result.run.status === "awaiting_approval") break;
        }
      }
      const summary = await desktop.summarizeSquadRun(created.id);
      const pendingChild = summary.childRuns.find((child) => child.status === "awaiting_approval");
      setSquadState({ squadRun: summary.squadRun, childRuns: summary.childRuns, summaryOutputEvidenceIds: summary.summaryOutputEvidenceIds, contextPackageId: summary.contextPackage?.id, message: pendingChild ? "Squad is waiting for approval before continuing." : summary.squadRun.status === "completed" ? "All Squad Agents completed." : `Squad Run ${summary.squadRun.status}.` });
      if (summary.contextPackage) setContextPackage(summary.contextPackage);
      setRunState({ id: pendingChild?.id ?? summary.squadRun.id, issueId: issue.id, agentId: pendingChild?.agentId, status: pendingChild?.status ?? summary.squadRun.status, evidenceCount: summary.summaryOutputEvidenceIds.length, message: pendingChild ? "Waiting for human approval before continuing the Squad." : summary.squadRun.status === "completed" ? "Squad evidence captured and summarized." : `Squad Run ${summary.squadRun.status}.`, startedAt: pendingChild?.startedAt ?? summary.squadRun.createdAt, finishedAt: summary.squadRun.status === "completed" ? summary.squadRun.updatedAt : undefined, contextPackageId: summary.contextPackage?.id });
      const [runs, evidence] = await Promise.all([desktop.listIssueRuns(issue.id), desktop.listIssueEvidence(issue.id)]);
      const mappedEvidence = mapEvidence(evidence);
      setSelectedIssue((current) => current ? ({ ...current, evidenceCount: mappedEvidence.length, evidence: mappedEvidence, runs, runCount: runs.length }) : current);
      setSelectedRunId(pendingChild?.id ?? summary.childRuns.at(-1)?.id);
    } catch (error) {
      setSquadState((current) => current ? { ...current, message: error instanceof Error ? error.message : String(error) } : current);
      setRunState({ id: "squad-failed", issueId: issue.id, status: "failed", evidenceCount: 0, message: error instanceof Error ? error.message : String(error) });
    }
  }

  async function chooseWorkspace() {
    if (!window.dailyDesktop) return;
    const workspace = await window.dailyDesktop.chooseWorkspace();
    setWorkspaceRoot(workspace.workspaceRoot);
    setWorkspaceMeta({ workspace: workspace.workspace, projects: workspace.projects, stages: workspace.stages });
    setSelectedProjectId(workspace.selectedProjectId ?? workspace.projects[0]?.id);
  }

  async function selectProject(projectId: string) {
    if (!window.dailyDesktop) return;
    const workspace = await window.dailyDesktop.selectProject(projectId);
    setWorkspaceMeta({ workspace: workspace.workspace, projects: workspace.projects, stages: workspace.stages });
    setSelectedProjectId(workspace.selectedProjectId ?? projectId);
  }

  async function createIssue(input: { title: string; description: string; typeId: string; agentId?: string }) {
    if (!window.dailyDesktop) return;
    const created = await window.dailyDesktop.createLocalIssue({ ...input, projectId: selectedProjectId });
    const mapped = mapLocalIssue({ ...created, outputContextPackageIds: [] }, agents);
    setWorkspaceIssues((current) => [...current, mapped]);
    setSelectedIssue(mapped);
    setShowNewIssue(false);
    setActiveView("issue");
  }

  async function createIssueType(name: string) {
    if (!window.dailyDesktop) return;
    const created = await window.dailyDesktop.createIssueType({ name, projectId: selectedProjectId });
    setIssueTypes((current) => [...current, created]);
    return created;
  }

  async function transitionIssue(issue: Issue, status: NonNullable<Issue["rawStatus"]>) {
    if (!window.dailyDesktop) return;
    try {
      await window.dailyDesktop.transitionIssue({ issueId: issue.id, status: status as "backlog" | "todo" | "in_progress" | "in_review" | "awaiting_approval" | "awaiting_client" | "blocked" | "failed" | "done" | "cancelled" | "superseded" });
      const latest = (await window.dailyDesktop.listLocalIssues()).find((item) => item.id === issue.id);
      if (!latest) return;
      const mapped = mapLocalIssue(latest, agents);
      setWorkspaceIssues((current) => current.map((item) => item.id === mapped.id ? { ...item, ...mapped } : item));
      setSelectedIssue((current) => current?.id === mapped.id ? { ...current, ...mapped } : current);
    } catch (error) {
      setRunState((current) => ({ id: current?.id ?? "issue-transition", issueId: issue.id, status: "failed", evidenceCount: current?.evidenceCount ?? 0, message: error instanceof Error ? error.message : String(error) }));
    }
  }

  async function updateIssue(issue: Issue, patch: { title?: string; description?: string; customFields?: Record<string, unknown>; parentIssueId?: string | null; completionCriteria?: Array<{ id: string; description: string; kind: string; required: boolean }> }) {
    if (!window.dailyDesktop) return;
    const updated = await window.dailyDesktop.updateLocalIssue({ issueId: issue.id, patch });
    const latest = (await window.dailyDesktop.listLocalIssues()).find((item) => item.id === issue.id);
    if (!latest) return;
    const mapped = mapLocalIssue(latest, agents);
    setWorkspaceIssues((current) => current.map((item) => item.id === issue.id ? { ...item, ...mapped } : item));
    setSelectedIssue((current) => current?.id === issue.id ? { ...current, ...mapped } : current);
    void updated;
  }

  async function saveAgent(input: AgentFormInput, agentId?: string) {
    if (!window.dailyDesktop) return;
    const agent = agentId
      ? await window.dailyDesktop.updateAgent({ id: agentId, patch: input })
      : await window.dailyDesktop.createAgent(input);
    setAgents((current) => agentId ? current.map((item) => item.id === agent.id ? agent : item) : [...current, agent]);
  }

  async function reviewContext(status: "in_review" | "approved" | "superseded") {
    if (!runState?.contextPackageId || !window.dailyDesktop) return;
    const contextPackage = await window.dailyDesktop.reviewContextPackage({ contextPackageId: runState.contextPackageId, status });
    setContextPackage((current) => current ? { ...current, status: contextPackage.status } : current);
    setRunState((current) => current ? { ...current, contextStatus: contextPackage.status, message: `Context Package ${contextPackage.status}.` } : current);
  }

  async function reviewContextConflict(input: { conflictId: string; status: "in_review" | "resolved" | "accepted_uncertainty"; resolution?: string; selectedViewId?: string; confidenceAfter?: number }) {
    const desktop = window.dailyDesktop;
    if (!selectedIssue) return;
    const issue = selectedIssue;
    const contextPackageId = runState?.contextPackageId ?? issueConflicts.find((item) => item.conflict.id === input.conflictId)?.contextPackageId;
    if (!desktop?.reviewContextConflict || !contextPackageId) {
      setRunState((current) => current ? { ...current, status: "failed", message: "Conflict review is unavailable until the desktop Context review bridge is configured." } : { id: "context-conflict", status: "failed", evidenceCount: 0, message: "Conflict review is unavailable until the desktop Context review bridge is configured." });
      return;
    }
    try {
      const reviewed = await desktop.reviewContextConflict({ contextPackageId, ...input });
      setContextPackage(reviewed);
      setRunState((current) => current ? { ...current, contextStatus: reviewed.status, message: `Context conflict ${input.status}.` } : current);
      if (desktop.listIssueConflicts) setIssueConflicts(await desktop.listIssueConflicts(issue.id));
    } catch (error) {
      setRunState((current) => current ? { ...current, status: "failed", message: error instanceof Error ? error.message : String(error) } : current);
    }
  }

  async function saveGithubSource(input: { repository: string; ref?: string; baseUrl?: string }) {
    const desktop = window.dailyDesktop;
    if (!desktop?.configureGitHub) {
      setGithubSource({ configured: false, error: "GitHub source configuration is unavailable until the desktop connector is configured." });
      return;
    }
    try {
      const saved = await desktop.configureGitHub({ repository: input.repository, branch: input.ref, baseUrl: input.baseUrl });
      setGithubSource({ configured: saved.configured, repository: saved.repository, ref: saved.branch, baseUrl: saved.baseUrl, error: saved.error });
      setShowGithubSource(false);
    } catch (error) {
      setGithubSource({ configured: false, repository: input.repository, ref: input.ref, baseUrl: input.baseUrl, error: error instanceof Error ? error.message : String(error) });
    }
  }

  async function controlSquadRun(action: "resume" | "retry" | "cancel") {
    const desktop = window.dailyDesktop;
    if (!selectedIssue) return;
    const issue = selectedIssue;
    const squadRunId = squadState?.squadRun.id;
    if (!squadRunId || !desktop) return;
    setSquadControlBusy(true);
    try {
      let result: { squadRun: SquadRunRecord; childRuns: SquadChildRunRecord[]; summaryOutputEvidenceIds: string[]; contextPackage?: ContextPackageRecord };
      if (action === "cancel") {
        if (!desktop.cancelSquadRun) throw new Error("Squad Run cancellation is unavailable until the desktop run-control bridge is configured.");
        result = await desktop.cancelSquadRun({ squadRunId, reason: "Cancelled from Daily desktop" });
      } else if (action === "resume") {
        if (!desktop.resumeSquadRun) throw new Error("Squad Run resume is unavailable until the desktop run-control bridge is configured.");
        result = await desktop.resumeSquadRun({ squadRunId, question: issue.description, targetPath: "workspace://current-project", actorId: "desktop-user" });
      } else {
        if (!desktop.retrySquadRun) throw new Error("Squad Run retry is unavailable until the desktop run-control bridge is configured.");
        result = await desktop.retrySquadRun({ squadRunId, question: issue.description, targetPath: "workspace://current-project", actorId: "desktop-user" });
      }
      setSquadState((current) => current ? { ...current, squadRun: result.squadRun, childRuns: result.childRuns, summaryOutputEvidenceIds: result.summaryOutputEvidenceIds, contextPackageId: result.contextPackage?.id, message: `Squad Run ${result.squadRun.status}.` } : current);
      setRunState((current) => current ? { ...current, status: result.squadRun.status, message: `Squad Run ${result.squadRun.status}.`, contextPackageId: result.contextPackage?.id ?? current.contextPackageId } : current);
      if (result.contextPackage) setContextPackage(result.contextPackage);
    } catch (error) {
      setSquadState((current) => current ? { ...current, message: error instanceof Error ? error.message : String(error) } : current);
    } finally {
      setSquadControlBusy(false);
    }
  }

  async function reviewEvidence(evidenceId: string, status: "reviewed" | "approved" | "superseded" | "archived") {
    if (!window.dailyDesktop) return;
    try {
      const reviewed = await window.dailyDesktop.reviewEvidence({ evidenceId, status });
      setSelectedIssue((current) => current ? ({ ...current, evidence: current.evidence?.map((item) => item.id === reviewed.id ? { ...item, status: reviewed.status } : item) }) : current);
    } catch (error) {
      setRunState((current) => ({ id: current?.id ?? "evidence-review", status: "failed", evidenceCount: current?.evidenceCount ?? 0, message: error instanceof Error ? error.message : String(error) }));
    }
  }

  async function createDeliverable(issue: Issue) {
    if (!runState?.contextPackageId || !window.dailyDesktop) return;
    const deliverable = await window.dailyDesktop.createMarkdownDeliverable({ issueId: issue.id, contextPackageId: runState.contextPackageId, title: `Solution brief: ${issue.title}` });
    setDeliverables((current) => [...current, deliverable]);
    setRunState((current) => current ? { ...current, deliverableId: deliverable.id, message: `Generated ${deliverable.title}.` } : current);
    setActiveView("deliverable");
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

  async function exportDeliverable(deliverable: DeliverableRecord) {
    if (!window.dailyDesktop) return;
    try {
      const result = await window.dailyDesktop.exportMarkdownDeliverable({ deliverableId: deliverable.id, title: deliverable.title });
      setRunState((current) => current ? { ...current, message: result.canceled ? "Export canceled." : `Exported Markdown to ${result.path}` } : { id: "export", status: result.canceled ? "ready" : "completed", evidenceCount: 0, message: result.canceled ? "Export canceled." : `Exported Markdown to ${result.path}` });
    } catch (error) {
      setRunState((current) => ({ id: current?.id ?? "export", status: "failed", evidenceCount: current?.evidenceCount ?? 0, message: error instanceof Error ? error.message : String(error) }));
    }
  }

  async function saveReaSettings(input: { command: string; args: string[]; cwd?: string; timeoutMs?: number; maxOutputBytes?: number; env?: Record<string, string> }) {
    if (!window.dailyDesktop) return;
    try {
      const saved = await window.dailyDesktop.configureReaCli(input);
      setReaSettings(saved);
      setReaHealth(await window.dailyDesktop.checkReaHealth());
    } catch (error) {
      setReaHealth({ configured: false, ok: false, message: error instanceof Error ? error.message : String(error), checkedAt: new Date().toISOString() });
      throw error;
    }
  }

  async function checkReaHealth() {
    if (!window.dailyDesktop) return;
    setReaHealth(await window.dailyDesktop.checkReaHealth());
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
          <span>{workspaceRoot ? workspaceRoot.split("/").pop() : "Select a local workspace"}</span>
          <span className="chevron">⌄</span>
        </div>
        <div className="topbar-actions">
          <button className="quiet-button" type="button">⌘ K <span>Command</span></button>
          <button className="icon-button" type="button" aria-label="Search">⌕</button>
          <div className="sync-status"><span className="sync-dot" /> Synced</div>
          <button className="secondary-button" type="button" onClick={() => void chooseWorkspace()}>{workspaceRoot ? "Change workspace" : "Select workspace"}</button>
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
            <div className="tree-row tree-root"><span>⌄</span><select aria-label="Current project" value={currentProject?.id ?? ""} onChange={(event) => void selectProject(event.target.value)}><option value="" disabled>Select project</option>{workspaceMeta?.projects.map((project) => <option value={project.id} key={project.id}>{project.name}</option>)}</select></div>
            {visibleStages.map((stage) => <div className="tree-row" key={stage.id}><span className="tree-line" /><span className={`stage-dot ${stage.name.toLowerCase()}`} /><span>{stage.name}</span><span className="count">{workspaceIssues.filter((issue) => issue.stageId === stage.id).length}</span></div>)}
          </div>

          <div className="sidebar-spacer" />
          <div className="sidebar-footer">
            <button className="nav-item" type="button" onClick={() => setShowAgents(true)}><span className="nav-icon">◉</span><span>Agents</span><span className="status-pill">{agents.length}</span></button>
            <button className="nav-item" type="button" onClick={() => setShowSettings(true)}><span className="nav-icon">⚙</span><span>Settings</span></button>
          </div>
        </aside>

        <main className="main-content">
          <div className="content-header">
            <div>
              <div className="breadcrumb">{workspaceMeta?.workspace.name ?? "Daily workspace"} <span>›</span> {activeLabel}</div>
              <h1>{activeView === "overview" ? (currentProject?.name ?? "Workspace overview") : activeLabel}</h1>
            </div>
            <div className="header-actions">
              <button className="secondary-button" type="button">Share</button>
              <button className="primary-button" type="button" onClick={() => setShowNewIssue(true)}>+ New issue</button>
            </div>
          </div>

          {activeView === "overview" && <Overview items={workspaceIssues} onSelectIssue={selectIssue} projectName={currentProject?.name} />}
          {activeView === "issue" && selectedIssue && <IssueWorkspace issue={selectedIssue} agents={agents} selectedRunId={selectedRunId} onSelectRun={setSelectedRunId} onRun={runIssue} onApproveRun={approveCurrentRun} onCancelRun={cancelCurrentRun} onRetryRun={retryCurrentRun} onRunGitHubResearch={runGitHubResearch} onRunGitHubDelivery={runGitHubDelivery} deliveryArtifacts={deliveryArtifacts} deliveryVerifications={deliveryVerifications} onRunSquad={runSquad} onHandoff={createSolutionIssue} onReviewContext={reviewContext} onReviewConflict={reviewContextConflict} onCreateDeliverable={createDeliverable} onStatusChange={transitionIssue} contextStatus={runState?.contextStatus} contextPackage={contextPackage} githubSource={githubSource} onConfigureGithub={() => setShowGithubSource(true)} onConfigureGithubDelivery={() => setShowGithubDelivery(true)} onEditIssue={() => setShowIssueEditor(true)} canHandoff={Boolean(runState?.contextPackageId)} squadState={squadState} squadControlBusy={squadControlBusy} onControlSquad={(action) => void controlSquadRun(action)} onConfigureSquad={() => setShowSquadConfig(true)} />}
          {activeView === "evidence" && selectedIssue && <EvidenceViewer issue={selectedIssue} onReviewEvidence={reviewEvidence} />}
          {activeView === "deliverable" && selectedIssue && <DeliverablePreview deliverables={deliverables} selectedIssueId={selectedIssue.id} onExport={exportDeliverable} />}
          {!selectedIssue && <section className="panel empty-state">Create or select a local Issue to begin a Run.</section>}
        </main>

        <aside className="inspector">
          <div className="inspector-header">
            <div className="eyebrow">Active run</div>
            <button className="icon-button small" type="button" aria-label="More actions">•••</button>
          </div>
          <div className="run-card">
            <div className="run-card-top"><span className="run-status-dot" /> {runState?.status ?? "Ready"}</div>
            <h3>{selectedIssue?.owner ?? "No active Agent"}</h3>
            <p>{runState?.message ?? (selectedIssue ? "Run the selected Issue to capture evidence." : "Select an Issue to begin a Run.")}</p>
            <div className="run-progress"><span style={{ width: runState?.status === "completed" ? "100%" : runState ? "62%" : "0%" }} /></div>
            <div className="run-meta"><span>{runState ? `Run ${runState.id.slice(0, 8)}` : "No active run"}</span><span>{runState ? `${runState.evidenceCount} evidence` : "—"}</span></div>
          </div>
          {selectedIssue && <div className="inspector-section">
            <div className="inspector-title">Issue context</div>
            <div className="context-row"><span className="context-key">Issue</span><strong>{selectedIssue.id}</strong></div>
            <div className="context-row"><span className="context-key">Type</span><span className="type-chip">{selectedIssue.type}</span></div>
            <div className="context-row"><span className="context-key">Evidence</span><strong>{selectedIssue.evidenceCount} sources</strong></div>
            {runState?.contextPackageId && <div className="context-row"><span className="context-key">Context</span><strong>{runState.contextPackageId.slice(0, 16)}</strong></div>}
            <div className="context-row"><span className="context-key">Runtime</span><span>Local / macOS</span></div>
          </div>}
          <div className="inspector-section">
            <div className="inspector-title">Approvals</div>
            <div className="approval-row"><span className="approval-check">✓</span><span>Read project files</span><span className="approved">Approved</span></div>
            <div className="approval-row"><span className="approval-pending">•</span><span>Write implementation</span><span className="pending">Waiting</span></div>
          </div>
          <button className="run-toggle" type="button" onClick={() => setRunOpen(!runOpen)}>{runOpen ? "Hide run console" : "Show run console"}<span>{runOpen ? "⌃" : "⌄"}</span></button>
        </aside>
      </div>

      {runOpen && selectedIssue && <RunConsole issue={selectedIssue} agents={agents} selectedRunId={selectedRunId} onSelectRun={setSelectedRunId} runState={runState} />}
      {showNewIssue && <NewIssueModal key={selectedProjectId} issueTypes={issueTypes} agents={agents} onClose={() => setShowNewIssue(false)} onSubmit={createIssue} onCreateType={createIssueType} />}
      {showAgents && <AgentManagerModal agents={agents} onClose={() => setShowAgents(false)} onSubmit={saveAgent} />}
      {showSettings && <SettingsModal settings={reaSettings} health={reaHealth} connectors={connectorStatuses} onClose={() => setShowSettings(false)} onSave={saveReaSettings} onHealthCheck={async () => { await checkReaHealth(); setConnectorStatuses(await window.dailyDesktop!.listConnectors()); }} />}
      {showSquadConfig && selectedIssue && <SquadConfigModal issue={selectedIssue} agents={agents} onClose={() => setShowSquadConfig(false)} onRun={runSquad} />}
      {showGithubSource && <GitHubSourceModal source={githubSource} onClose={() => setShowGithubSource(false)} onSave={saveGithubSource} />}
      {showGithubDelivery && selectedIssue && <GitHubDeliveryModal issue={selectedIssue} source={githubSource} onClose={() => setShowGithubDelivery(false)} onSubmit={async (input) => { await runGitHubDelivery(selectedIssue, input); setShowGithubDelivery(false); }} />}
      {showIssueEditor && selectedIssue && <IssueEditorModal issue={selectedIssue} issueTypes={issueTypes} issues={workspaceIssues} onClose={() => setShowIssueEditor(false)} onSubmit={async (patch) => { await updateIssue(selectedIssue, patch); setShowIssueEditor(false); }} />}
    </div>
  );
}

function Overview({ items, onSelectIssue, projectName }: { items: Issue[]; onSelectIssue: (issue: Issue) => void; projectName?: string }) {
  return (
    <div className="overview-page">
      <section className="hero-card">
        <div>
          <div className="eyebrow">{projectName ?? "Workspace overview"}</div>
          <h2>{items.length > 0 ? `${items.length} local Issue${items.length === 1 ? "" : "s"} ready for execution.` : "No local Issues yet."}</h2>
          <p>{items.length > 0 ? "Select an Issue to inspect its evidence, run history and delivery context." : "Create an Issue to begin the research-to-delivery workflow."}</p>
        </div>
        <div className="hero-metric"><strong>{items.length}</strong><span>local Issues</span><div className="metric-track"><i style={{ width: items.length > 0 ? "100%" : "0%" }} /></div></div>
      </section>
      <div className="overview-grid">
        <section className="panel progress-panel"><div className="panel-heading"><h3>Issue types</h3></div><div className="stage-track">{items.length > 0 ? Array.from(new Set(items.map((item) => item.type))).map((type) => <Stage key={type} label={type} value={`${items.filter((item) => item.type === type).length} Issue(s)`} tone="active" />) : <div className="empty-state">No local Issue data is available.</div>}</div></section>
        <section className="panel attention-panel"><div className="panel-heading"><h3>Needs attention</h3><span className="alert-count">{items.filter((item) => item.status === "Blocked" || item.status === "Failed").length}</span></div>{items.filter((item) => item.status === "Blocked" || item.status === "Failed").length > 0 ? items.filter((item) => item.status === "Blocked" || item.status === "Failed").map((item) => <div className="attention-row" key={item.id}><span className="attention-icon amber">!</span><div><strong>{item.title}</strong><span>{item.id} · {item.status}</span></div></div>) : <div className="empty-state">No blocked or failed Issues.</div>}</section>
      </div>
      <section className="panel issue-panel"><div className="panel-heading"><div><h3>Active issues</h3><p>Work across people and agents</p></div><button className="text-button" type="button">View all</button></div><div className="issue-table"><div className="table-header"><span>Issue</span><span>Type</span><span>Owner</span><span>Status</span></div>{items.map((issue) => <button key={issue.id} className="issue-row" type="button" onClick={() => onSelectIssue(issue)}><span className="issue-title"><span className="issue-key">{issue.id}</span><strong>{issue.title}</strong></span><span><span className="type-chip">{issue.type}</span></span><span className="owner-cell"><span className="mini-avatar">{issue.owner === "Unassigned" ? "–" : issue.owner.slice(0, 2)}</span>{issue.owner}</span><span className={`issue-status ${issue.status.toLowerCase().replaceAll(" ", "-")}`}><i />{issue.status}</span></button>)}</div>{items.length === 0 && <div className="empty-state">No local Issues have been created.</div>}</section>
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

function mapLocalIssue(issue: { id: string; projectId?: string; parentIssueId?: string; inputContextPackageIds?: string[]; artifactIds?: string[]; stageId?: string; typeId: string; title: string; description?: string; status: string; agentId?: string; agentIds?: string[]; squadId?: string; customFields?: Record<string, unknown>; completionCriteria?: Array<{ id: string; description: string; kind: string; required: boolean }>; outputContextPackageIds: string[] }, agents: Array<{ id: string; name: string }> = []): Issue {
  const assignedAgent = issue.agentId ? agents.find((agent) => agent.id === issue.agentId) : undefined;
  return {
    id: issue.id,
    typeId: issue.typeId,
    projectId: issue.projectId,
    parentIssueId: issue.parentIssueId,
    inputContextPackageIds: issue.inputContextPackageIds,
    outputContextPackageIds: issue.outputContextPackageIds,
    artifactIds: issue.artifactIds,
    customFields: issue.customFields,
    completionCriteria: issue.completionCriteria,
    stageId: issue.stageId,
    rawStatus: issue.status,
    agentId: issue.agentId,
    agentIds: issue.agentIds,
    squadId: issue.squadId,
    squadStrategy: issue.customFields?.squadStrategy === "sequential" || issue.customFields?.squadStrategy === "parallel" ? issue.customFields.squadStrategy : undefined,
    title: issue.title,
    type: formatIssueType(issue.typeId),
    status: displayIssueStatus(issue.status),
    owner: assignedAgent?.name ?? (issue.agentId === "agent-investigator" ? "Investigator Agent" : "Unassigned"),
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

function mapEvidence(items: Array<{ id: string; sourceRef: { id: string; uri?: string; location?: { path?: string } }; content?: string; observationType: string; status: string; producedAt: string }>): EvidenceItem[] {
  return items.map((item) => ({
    id: item.id,
    title: item.content ?? `Evidence from ${item.sourceRef.id}`,
    source: item.sourceRef.location?.path ?? item.sourceRef.uri ?? item.sourceRef.id,
    kind: item.observationType,
    status: item.status,
    producedAt: item.producedAt,
  }));
}

function runToState(run: RunRecord): RunState {
  return {
    id: run.id,
    issueId: run.issueId,
    agentId: run.agentId,
    status: run.status,
    evidenceCount: run.outputEvidenceIds.length,
    message: run.error?.message ?? (run.status === "completed" ? "Evidence captured and saved locally." : `Run ${run.status}.`),
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
  };
}

function formatRunTime(value?: string): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function runAgentName(run: RunRecord, agents: Array<{ id: string; name: string }>): string {
  return agentName(run.agentId, agents);
}

function agentName(agentId: string | undefined, agents: Array<{ id: string; name: string }>): string {
  return (agentId && agents.find((agent) => agent.id === agentId)?.name) ?? agentId ?? "Unassigned";
}

function runConnectorName(run: RunRecord, agents: Array<{ id: string; name: string; connectorIds: string[] }>): string {
  const connectorIds = run.agentId ? agents.find((agent) => agent.id === run.agentId)?.connectorIds : undefined;
  return connectorIds?.length ? connectorIds.join(", ") : "—";
}

function IssueWorkspace({ issue, agents, selectedRunId, onSelectRun, onRun, onApproveRun, onCancelRun, onRetryRun, onRunGitHubResearch, onRunGitHubDelivery, deliveryArtifacts, deliveryVerifications, onRunSquad, onHandoff, onReviewContext, onReviewConflict, onCreateDeliverable, onStatusChange, contextStatus, contextPackage, githubSource, onConfigureGithub, onConfigureGithubDelivery, onEditIssue, canHandoff, squadState, squadControlBusy, onControlSquad, onConfigureSquad }: { issue: Issue; agents: DailyAgent[]; selectedRunId?: string; onSelectRun: (runId: string) => void; onRun: (issue: Issue) => void; onApproveRun: () => Promise<void>; onCancelRun: () => Promise<void>; onRetryRun: () => Promise<void>; onRunGitHubResearch: (issue: Issue) => Promise<void>; onRunGitHubDelivery: (issue: Issue, input: GitHubDeliveryInput) => Promise<void>; deliveryArtifacts: DeliveryArtifact[]; deliveryVerifications: DeliveryVerification[]; onRunSquad: (issue: Issue, members: SquadMemberConfig[], strategy: "sequential" | "parallel") => Promise<void>; onHandoff: (issue: Issue) => void; onReviewContext: (status: "in_review" | "approved" | "superseded") => Promise<void>; onReviewConflict: (input: { conflictId: string; status: "in_review" | "resolved" | "accepted_uncertainty"; resolution?: string; selectedViewId?: string; confidenceAfter?: number }) => Promise<void>; onCreateDeliverable: (issue: Issue) => Promise<void>; onStatusChange: (issue: Issue, status: NonNullable<Issue["rawStatus"]>) => Promise<void>; contextStatus?: string; contextPackage?: ContextPackageState; githubSource: GitHubSourceConfig; onConfigureGithub: () => void; onConfigureGithubDelivery: () => void; onEditIssue: () => void; canHandoff: boolean; squadState?: SquadState; squadControlBusy: boolean; onControlSquad: (action: "resume" | "retry" | "cancel") => void; onConfigureSquad: () => void }) {
  const evidence = issue.evidence ?? [];
  const runs = issue.runs ?? [];
  const selectedRun = runs.find((run) => run.id === selectedRunId) ?? runs.at(-1);
  const selectedEvidence = selectedRun ? evidence.filter((item) => selectedRun.outputEvidenceIds.includes(item.id)) : evidence;
  const contextApproved = contextStatus === "approved";
  return <div className="detail-page">
    <section className="panel issue-detail"><div className="detail-title-row"><div><span className="issue-key large">{issue.id}</span><span className="type-chip">{issue.type}</span><h2>{issue.title}</h2></div><div className="detail-actions"><select aria-label="Issue status" value={issue.rawStatus ?? "todo"} onChange={(event) => void onStatusChange(issue, event.target.value)}><option value="backlog">Backlog</option><option value="todo">Todo</option><option value="in_progress">In progress</option><option value="in_review">In review</option><option value="awaiting_approval">Awaiting approval</option><option value="awaiting_client">Awaiting client</option><option value="blocked">Blocked</option><option value="failed">Failed</option><option value="done">Done</option><option value="cancelled">Cancelled</option><option value="superseded">Superseded</option></select><button className="secondary-button" type="button" onClick={onEditIssue}>Edit Issue</button>{selectedRun?.status === "awaiting_approval" && <button className="primary-button" type="button" onClick={() => void onApproveRun()}>Approve and resume</button>}{selectedRun && ["running", "awaiting_approval"].includes(selectedRun.status) && <button className="secondary-button" type="button" onClick={() => void onCancelRun()}>Cancel Run</button>}{selectedRun && ["failed", "cancelled", "blocked"].includes(selectedRun.status) && <button className="secondary-button" type="button" onClick={() => void onRetryRun()}>Retry Run</button>}<button className="secondary-button" type="button" disabled={!contextApproved} onClick={() => onHandoff(issue)}>Create solution Issue</button><button className="secondary-button" type="button" onClick={onConfigureSquad}>Configure Squad</button><button className="primary-button" type="button" onClick={() => onRun(issue)}>Run analysis</button></div></div><p className="detail-description">{issue.description}</p><div className="acceptance-box"><div className="inspector-title">Completion criteria</div><div className="criterion"><span>○</span>Defined by the selected Issue Type</div><div className="criterion"><span>○</span>Review the generated Evidence</div><div className="criterion"><span>○</span>Approve the Context Package before handoff</div></div></section>
    <IssueTraceabilityPanel issue={issue} artifacts={deliveryArtifacts} verifications={deliveryVerifications} />
    <section className="panel github-source-panel"><div className="panel-heading"><div><h3>GitHub research source</h3><p>{githubSource.configured && githubSource.repository ? `${githubSource.repository}${githubSource.ref ? ` · ${githubSource.ref}` : ""}` : "Configure a read-only repository before starting research."}</p></div><span className={`source-status ${githubSource.configured ? "ready" : "unconfigured"}`}>{githubSource.configured ? "Ready" : "Not configured"}</span></div>{githubSource.error && <div className="inline-error">{githubSource.error}</div>}<div className="detail-actions source-actions"><button className="secondary-button" type="button" onClick={onConfigureGithub}>Configure source</button><button className="secondary-button" type="button" disabled={!githubSource.configured} onClick={() => void onRunGitHubResearch(issue)}>Start GitHub research</button></div></section>
    <GitHubDeliveryPanel issue={issue} source={githubSource} artifacts={deliveryArtifacts} verifications={deliveryVerifications} onRun={onRunGitHubDelivery} onConfigure={onConfigureGithubDelivery} />
    {squadState && <SquadRunPanel state={squadState} agents={agents} busy={squadControlBusy} onControl={onControlSquad} />}
    <RunHistory runs={runs} agents={agents} selectedRunId={selectedRun?.id} onSelectRun={onSelectRun} evidence={selectedEvidence} />
    <section className="panel"><div className="panel-heading"><div><h3>Evidence produced</h3><p>{issue.evidenceCount} sources connected to this Issue · {issue.runCount ?? 0} Run(s)</p></div></div><div className="evidence-list">{evidence.length > 0 ? evidence.map((item) => <EvidenceRow key={item.id} title={item.title} source={item.source} kind={item.kind} />) : <div className="empty-state">No Evidence has been produced for this Issue.</div>}</div></section>
    {canHandoff && <section className="panel context-actions"><div className="panel-heading"><div><h3>Context Package</h3><p>Review the generated context before creating a deliverable or handoff.</p></div><span className="type-chip">{contextStatus ?? "draft"}</span></div><div className="detail-actions"><button className="secondary-button" type="button" onClick={() => void onReviewContext("approved")}>Approve Context</button><button className="secondary-button" type="button" disabled={!contextApproved} onClick={() => void onCreateDeliverable(issue)}>Generate Markdown</button></div>{contextPackage && <ContextConflictPanel contextPackage={contextPackage} onReview={onReviewConflict} />}</section>}
  </div>;
}

function IssueTraceabilityPanel({ issue, artifacts, verifications }: { issue: Issue; artifacts: DeliveryArtifact[]; verifications: DeliveryVerification[] }) {
  const inputContexts = issue.inputContextPackageIds ?? [];
  const outputContexts = issue.outputContextPackageIds ?? [];
  const artifactIds = new Set(issue.artifactIds ?? []);
  const linkedArtifacts = artifacts.filter((artifact) => artifactIds.has(artifact.id) || !artifactIds.size);
  return <section className="panel traceability-panel"><div className="panel-heading"><div><h3>Issue traceability</h3><p>Relations connecting this Issue to research context and delivery results.</p></div><span className="type-chip">{inputContexts.length + outputContexts.length} context link(s)</span></div><div className="traceability-grid"><div><span className="context-key">Parent Issue</span><strong>{issue.parentIssueId ?? "—"}</strong></div><div><span className="context-key">Input Context</span><strong>{inputContexts.length ? inputContexts.join(", ") : "—"}</strong></div><div><span className="context-key">Output Context</span><strong>{outputContexts.length ? outputContexts.join(", ") : "—"}</strong></div><div><span className="context-key">Artifacts</span><strong>{linkedArtifacts.length ? linkedArtifacts.map((artifact) => artifact.name).join(", ") : "—"}</strong></div><div><span className="context-key">Verifications</span><strong>{verifications.length ? verifications.map((verification) => `${verification.kind} · ${verification.status}`).join(", ") : "—"}</strong></div></div></section>;
}

function IssueEditorModal({ issue, issueTypes, issues, onClose, onSubmit }: { issue: Issue; issueTypes: Array<{ id: string; name: string; fieldDefinitions?: Array<{ id: string; name: string; label: string; type: string; required: boolean; options?: string[] }>; completionCriteria?: Array<{ id: string; description: string; kind: string; required: boolean }> }>; issues: Issue[]; onClose: () => void; onSubmit: (patch: { title?: string; description?: string; customFields?: Record<string, unknown>; parentIssueId?: string | null; completionCriteria?: Array<{ id: string; description: string; kind: string; required: boolean }> }) => Promise<void> }) {
  const type = issueTypes.find((item) => item.id === issue.typeId);
  const [title, setTitle] = useState(issue.title);
  const [description, setDescription] = useState(issue.description);
  const [parentIssueId, setParentIssueId] = useState(issue.parentIssueId ?? "");
  const [customFields, setCustomFields] = useState<Record<string, unknown>>(issue.customFields ?? {});
  const [error, setError] = useState<string>();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    try {
      await onSubmit({ title: title.trim(), description: description.trim(), customFields, parentIssueId: parentIssueId || null, completionCriteria: issue.completionCriteria ?? type?.completionCriteria });
    } catch (submissionError) {
      setError(submissionError instanceof Error ? submissionError.message : String(submissionError));
    }
  }
  return <div className="modal-backdrop"><form className="connect-modal" onSubmit={(event) => void submit(event)}><div className="modal-header"><div><div className="eyebrow">Issue editor</div><h2>Edit {issue.id}</h2></div><button className="icon-button small" type="button" onClick={onClose} aria-label="Close">×</button></div><label>Title<input value={title} onChange={(event) => setTitle(event.target.value)} required /></label><label>Description<textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={4} /></label><label>Parent Issue<select value={parentIssueId} onChange={(event) => setParentIssueId(event.target.value)}><option value="">No parent</option>{issues.filter((candidate) => candidate.id !== issue.id && candidate.projectId === issue.projectId).map((candidate) => <option value={candidate.id} key={candidate.id}>{candidate.id} · {candidate.title}</option>)}</select></label>{(type?.fieldDefinitions ?? []).map((field) => <label key={field.id}>{field.label}{field.required ? " *" : ""}{field.type === "long_text" ? <textarea rows={3} value={String(customFields[field.name] ?? "")} onChange={(event) => setCustomFields((current) => ({ ...current, [field.name]: event.target.value }))} /> : field.type === "select" ? <select value={String(customFields[field.name] ?? "")} onChange={(event) => setCustomFields((current) => ({ ...current, [field.name]: event.target.value }))}><option value="">Select…</option>{(field.options ?? []).map((option) => <option value={option} key={option}>{option}</option>)}</select> : <input type={field.type === "number" ? "number" : "text"} value={String(customFields[field.name] ?? "")} onChange={(event) => setCustomFields((current) => ({ ...current, [field.name]: field.type === "number" ? Number(event.target.value) : event.target.value }))} />}</label>)}{error && <div className="modal-error">{error}</div>}<div className="modal-actions"><button className="secondary-button" type="button" onClick={onClose}>Cancel</button><button className="primary-button" type="submit">Save Issue</button></div></form></div>;
}

function GitHubDeliveryPanel({ issue, source, artifacts, verifications, onRun, onConfigure }: { issue: Issue; source: GitHubSourceConfig; artifacts: DeliveryArtifact[]; verifications: DeliveryVerification[]; onRun: (issue: Issue, input: GitHubDeliveryInput) => Promise<void>; onConfigure: () => void }) {
  const repository = source.repository;
  const branch = `daily/${issue.id.toLowerCase()}`;
  return <section className="panel github-delivery-panel"><div className="panel-heading"><div><h3>GitHub delivery</h3><p>{repository ? "Write actions require approval and create local delivery records." : "Configure a repository before starting delivery."}</p></div><span className="type-chip">{artifacts.length} artifact(s)</span></div><div className="detail-actions source-actions"><button className="primary-button" type="button" disabled={!repository} onClick={onConfigure}>Configure delivery</button><button className="secondary-button" type="button" disabled={!repository} onClick={() => repository && void onRun(issue, { capability: "create_branch", repository, branch, baseRef: source.ref ?? "main" })}>Quick branch</button><button className="secondary-button" type="button" disabled={!repository} onClick={() => repository && void onRun(issue, { capability: "get_checks", repository, ref: source.ref ?? "main" })}>Read CI checks</button></div>{artifacts.length > 0 && <div className="delivery-record-list">{artifacts.map((artifact) => <div className="delivery-record" key={artifact.id}><strong>{artifact.name}</strong><span>{artifact.kind}{artifact.uri ? ` · ${artifact.uri}` : ""}</span></div>)}</div>}{verifications.length > 0 && <div className="delivery-record-list">{verifications.map((verification) => <div className="delivery-record" key={verification.id}><strong>Verification · {verification.status}</strong><span>{verification.summary}</span></div>)}</div>}</section>;
}

function GitHubDeliveryModal({ issue, source, onClose, onSubmit }: { issue: Issue; source: GitHubSourceConfig; onClose: () => void; onSubmit: (input: GitHubDeliveryInput) => Promise<void> }) {
  const repository = source.repository ?? "";
  const branch = `daily/${issue.id.toLowerCase()}`;
  const [capability, setCapability] = useState<GitHubDeliveryInput["capability"]>("create_pull_request");
  const [branchName, setBranchName] = useState(branch);
  const [baseRef, setBaseRef] = useState(source.ref ?? "main");
  const [title, setTitle] = useState(issue.title);
  const [body, setBody] = useState(issue.description);
  const [head, setHead] = useState(branch);
  const [ref, setRef] = useState(source.ref ?? "main");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input: GitHubDeliveryInput = capability === "create_branch"
      ? { capability, repository, branch: branchName.trim(), baseRef: baseRef.trim() }
      : capability === "create_pull_request"
        ? { capability, repository, title: title.trim(), body, head: head.trim(), base: baseRef.trim() }
        : { capability, repository, ref: ref.trim() };
    await onSubmit(input);
  }
  return <div className="modal-backdrop"><form className="connect-modal" onSubmit={(event) => void submit(event)}><div className="modal-header"><div><div className="eyebrow">GitHub delivery</div><h2>Configure delivery</h2></div><button className="icon-button small" type="button" onClick={onClose} aria-label="Close">×</button></div><p className="modal-copy">Write actions are held for human approval before GitHub is changed.</p><label>Repository<input value={repository} readOnly /></label><label>Action<select value={capability} onChange={(event) => setCapability(event.target.value as GitHubDeliveryInput["capability"])}><option value="create_branch">Create branch</option><option value="create_pull_request">Create Pull Request</option><option value="get_checks">Read CI checks</option></select></label>{capability === "create_branch" && <><label>Branch<input value={branchName} onChange={(event) => setBranchName(event.target.value)} required /></label><label>Base ref<input value={baseRef} onChange={(event) => setBaseRef(event.target.value)} required /></label></>}{capability === "create_pull_request" && <><label>Title<input value={title} onChange={(event) => setTitle(event.target.value)} required /></label><label>Body<textarea value={body} onChange={(event) => setBody(event.target.value)} rows={4} /></label><label>Head<input value={head} onChange={(event) => setHead(event.target.value)} required /></label><label>Base ref<input value={baseRef} onChange={(event) => setBaseRef(event.target.value)} required /></label></>}{capability === "get_checks" && <label>Ref<input value={ref} onChange={(event) => setRef(event.target.value)} required /></label>}<div className="modal-actions"><button className="secondary-button" type="button" onClick={onClose}>Cancel</button><button className="primary-button" type="submit">Start and request approval</button></div></form></div>;
}

function SquadRunPanel({ state, agents, busy, onControl }: { state: SquadState; agents: DailyAgent[]; busy: boolean; onControl: (action: "resume" | "retry" | "cancel") => void }) {
  return <section className="panel squad-panel">
    <div className="panel-heading"><div><h3>Squad Run</h3><p>{state.squadRun.strategy === "parallel" ? "Parallel" : "Sequential"} execution · {state.childRuns.length} child Run(s)</p></div><span className={`issue-status ${state.squadRun.status}`}><i />{state.squadRun.status}</span></div>
    {state.message && <div className="squad-message">{state.message}</div>}
    <div className="squad-controls"><button className="text-button" type="button" disabled={busy || ["completed", "cancelled"].includes(state.squadRun.status)} onClick={() => onControl("resume")}>Resume</button><button className="text-button" type="button" disabled={busy || !["failed", "blocked", "cancelled"].includes(state.squadRun.status)} onClick={() => onControl("retry")}>Retry</button><button className="text-button danger-button" type="button" disabled={busy || ["completed", "cancelled"].includes(state.squadRun.status)} onClick={() => onControl("cancel")}>Cancel</button></div>
    <div className="squad-child-list">{state.childRuns.length > 0 ? state.childRuns.map((run) => <div className="squad-child-row" key={run.id}><span className={`run-history-status ${run.status}`} /><div><strong>{agentName(run.agentId, agents)}</strong><span>{run.role ?? "Agent"} · {run.id.slice(0, 12)}</span></div><span className={`issue-status ${run.status}`}><i />{run.status}</span><span className="squad-result-count">{run.outputEvidenceIds.length} Evidence</span></div>) : <div className="empty-state">Child Runs will appear here when the Squad starts.</div>}</div>
  </section>;
}

function ContextConflictPanel({ contextPackage, onReview }: { contextPackage: ContextPackageState; onReview: (input: { conflictId: string; status: "in_review" | "resolved" | "accepted_uncertainty"; resolution?: string; selectedViewId?: string; confidenceAfter?: number }) => Promise<void> }) {
  const conflicts = contextPackage.contradictions ?? [];
  const views = contextPackage.conflictingViews ?? [];
  const [activeConflict, setActiveConflict] = useState<string>();
  const [resolution, setResolution] = useState("");
  const [selectedViewId, setSelectedViewId] = useState("");
  if (conflicts.length === 0) return <div className="conflict-empty">No conflicting conclusions were recorded in this Context Package.</div>;
  const selected = conflicts.find((item) => item.id === activeConflict) ?? conflicts[0];
  const selectedViews = views.filter((view) => view.conflictId === selected.id);
  async function submit(status: "in_review" | "resolved" | "accepted_uncertainty") {
    await onReview({ conflictId: selected.id, status, resolution: resolution.trim() || undefined, selectedViewId: selectedViewId || undefined });
    setActiveConflict(selected.id);
  }
  return <div className="context-conflicts"><div className="conflict-heading"><div><strong>Conflicting conclusions</strong><span>{conflicts.length} item(s) need review</span></div><span className="conflict-count">{conflicts.filter((item) => item.reviewStatus !== "resolved" && item.status !== "resolved").length} open</span></div><div className="conflict-list">{conflicts.map((conflict) => <button className={`conflict-row ${conflict.id === selected.id ? "selected" : ""}`} type="button" key={conflict.id} onClick={() => { setActiveConflict(conflict.id); setResolution(conflict.resolution ?? ""); setSelectedViewId(""); }}><span className={`run-history-status ${conflict.reviewStatus ?? conflict.status}`} /><span>{conflict.statement}</span><span className="label-hint">{conflict.reviewStatus ?? conflict.status}</span></button>)}</div><div className="conflict-editor"><div className="eyebrow">Review selected conflict</div><p>{selected.statement}</p>{selectedViews.length > 0 && <div className="conflict-views">{selectedViews.map((view) => <label className="conflict-view" key={view.id}><input type="radio" name={`conflict-${selected.id}`} checked={selectedViewId === view.id} onChange={() => setSelectedViewId(view.id)} /><span><strong>{view.statement}</strong><small>{view.agentId ?? "Source"}{view.confidence === undefined ? "" : ` · ${Math.round(view.confidence * 100)}% confidence`}</small></span></label>)}</div>}<textarea value={resolution} onChange={(event) => setResolution(event.target.value)} rows={3} placeholder="Record the evidence-based resolution or accepted uncertainty." /><div className="detail-actions"><button className="text-button" type="button" onClick={() => void submit("in_review")}>Mark in review</button><button className="secondary-button" type="button" onClick={() => void submit("accepted_uncertainty")}>Accept uncertainty</button><button className="primary-button" type="button" disabled={!resolution.trim() && !selectedViewId} onClick={() => void submit("resolved")}>Resolve conflict</button></div></div></div>;
}

function GitHubSourceModal({ source, onClose, onSave }: { source: GitHubSourceConfig; onClose: () => void; onSave: (input: { repository: string; ref?: string; baseUrl?: string }) => Promise<void> }) {
  const [repository, setRepository] = useState(source.repository ?? "");
  const [ref, setRef] = useState(source.ref ?? "main");
  const [baseUrl, setBaseUrl] = useState(source.baseUrl ?? "https://api.github.com");
  const [error, setError] = useState<string>();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    try {
      await onSave({ repository: repository.trim(), ref: ref.trim() || undefined, baseUrl: baseUrl.trim() || undefined });
    } catch (submissionError) {
      setError(submissionError instanceof Error ? submissionError.message : String(submissionError));
    }
  }
  return <div className="modal-backdrop"><form className="connect-modal" onSubmit={(event) => void submit(event)}><div className="modal-header"><div><div className="eyebrow">Research source</div><h2>Configure GitHub</h2></div><button className="icon-button small" type="button" onClick={onClose} aria-label="Close">×</button></div><p className="modal-copy">Daily uses the read-only GitHub connector. Tokens stay in the Electron main process and are never entered in this form.</p><label>Repository<input value={repository} onChange={(event) => setRepository(event.target.value)} placeholder="owner/repository" pattern="[^/\\s]+/[^/\\s]+" required /></label><label>Branch or ref <span className="label-hint">optional</span><input value={ref} onChange={(event) => setRef(event.target.value)} placeholder="main" /></label><label>API base URL <span className="label-hint">optional</span><input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://api.github.com" /></label>{(source.error || error) && <div className="modal-error">{error ?? source.error}</div>}<div className="modal-actions"><button className="secondary-button" type="button" onClick={onClose}>Cancel</button><button className="primary-button" type="submit">Save source</button></div></form></div>;
}

function SquadConfigModal({ issue, agents, onClose, onRun }: { issue: Issue; agents: DailyAgent[]; onClose: () => void; onRun: (issue: Issue, members: SquadMemberConfig[], strategy: "sequential" | "parallel") => Promise<void> }) {
  const initialIds = issue.agentIds?.length ? issue.agentIds : issue.agentId ? [issue.agentId] : [];
  const [members, setMembers] = useState<SquadMemberConfig[]>(() => initialIds.map((agentId) => ({ agentId, role: agents.find((agent) => agent.id === agentId)?.name ?? "Agent" })));
  const [strategy, setStrategy] = useState<"sequential" | "parallel">(issue.squadStrategy ?? "parallel");
  const [error, setError] = useState<string>();

  function toggleAgent(agentId: string) {
    setMembers((current) => current.some((member) => member.agentId === agentId)
      ? current.filter((member) => member.agentId !== agentId)
      : [...current, { agentId, role: agents.find((agent) => agent.id === agentId)?.name ?? "Agent" }]);
  }

  function updateRole(agentId: string, role: string) {
    setMembers((current) => current.map((member) => member.agentId === agentId ? { ...member, role } : member));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (members.length === 0) {
      setError("Select at least one Agent.");
      return;
    }
    setError(undefined);
    try {
      await onRun(issue, members, strategy);
    } catch (submissionError) {
      setError(submissionError instanceof Error ? submissionError.message : String(submissionError));
    }
  }

  return <div className="modal-backdrop"><form className="connect-modal squad-modal" onSubmit={(event) => void submit(event)}><div className="modal-header"><div><div className="eyebrow">Issue collaboration</div><h2>Configure Squad</h2></div><button className="icon-button small" type="button" onClick={onClose} aria-label="Close">×</button></div><p className="modal-copy">Choose the Agents assigned to this Issue, give each one a role, and decide how their child Runs should execute.</p><label>Execution strategy<select value={strategy} onChange={(event) => setStrategy(event.target.value as "sequential" | "parallel")}><option value="parallel">Parallel · run together</option><option value="sequential">Sequential · follow the order below</option></select></label><div className="squad-agent-picker"><div className="picker-label">Agents</div>{agents.length > 0 ? agents.map((agent) => { const member = members.find((item) => item.agentId === agent.id); return <div className={`squad-agent-option ${member ? "selected" : ""}`} key={agent.id}><label className="checkbox-label"><input type="checkbox" checked={Boolean(member)} onChange={() => toggleAgent(agent.id)} /><span><strong>{agent.name}</strong><small>{agent.connectorIds.join(", ")}</small></span></label>{member && <input className="squad-role-input" value={member.role} onChange={(event) => updateRole(agent.id, event.target.value)} aria-label={`${agent.name} role`} placeholder="Role" required />}</div>; }) : <div className="empty-state">No Agents are available in this workspace.</div>}</div>{error && <div className="modal-error">{error}</div>}<div className="modal-actions"><button className="secondary-button" type="button" onClick={onClose}>Cancel</button><button className="primary-button" type="submit">Start Squad Run</button></div></form></div>;
}

function SettingsModal({ settings, health, connectors, onClose, onSave, onHealthCheck }: { settings: ReaCliSettings; health?: ReaHealthStatus; connectors: Array<{ id: string; name: string; kind: string; capabilities: Array<{ name: string; access: string; requiresApproval: boolean }>; ok: boolean; message?: string }>; onClose: () => void; onSave: (input: { command: string; args: string[]; cwd?: string; timeoutMs?: number; maxOutputBytes?: number; env?: Record<string, string> }) => Promise<void>; onHealthCheck: () => Promise<void> }) {
  const [command, setCommand] = useState(settings.command ?? "");
  const [args, setArgs] = useState(settings.args.join("\n"));
  const [cwd, setCwd] = useState(settings.cwd ?? "");
  const [timeoutMs, setTimeoutMs] = useState(String(settings.timeoutMs ?? 120_000));
  const [maxOutputBytes, setMaxOutputBytes] = useState(String(settings.maxOutputBytes ?? 8 * 1024 * 1024));
  const [envText, setEnvText] = useState("");
  const [error, setError] = useState<string | undefined>();
  function parseEnv(): Record<string, string> | undefined {
    const entries = envText.split("\n").map((line) => line.trim()).filter(Boolean);
    if (entries.length === 0) return undefined;
    const env: Record<string, string> = {};
    for (const entry of entries) {
      const separator = entry.indexOf("=");
      if (separator <= 0) throw new Error("Environment variables must use KEY=VALUE format");
      env[entry.slice(0, separator).trim()] = entry.slice(separator + 1);
    }
    return env;
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(undefined);
    try {
      await onSave({ command, args: args.split("\n").map((item) => item.trim()).filter(Boolean), cwd: cwd.trim() || undefined, timeoutMs: Number(timeoutMs), maxOutputBytes: Number(maxOutputBytes), env: parseEnv() });
    } catch (submissionError) {
      setError(submissionError instanceof Error ? submissionError.message : String(submissionError));
    }
  }
  return <div className="modal-backdrop"><form className="connect-modal agent-modal" onSubmit={(event) => void submit(event)}><div className="modal-header"><div><div className="eyebrow">Local runtime</div><h2>REA CLI settings</h2></div><button className="icon-button small" type="button" onClick={onClose} aria-label="Close">×</button></div><p className="modal-copy">Configure the local REA executable. Daily keeps the default local-files path when REA is not configured. Environment values are sent only to the local process and are never shown in health feedback.</p><div className="connector-status-list"><div className="eyebrow">Connector Gateway</div>{connectors.map((connector) => <div className="connector-status-row" key={connector.id}><span className={`source-status ${connector.ok ? "ready" : "unconfigured"}`}>{connector.ok ? "Ready" : "Unavailable"}</span><div><strong>{connector.name}</strong><small>{connector.id} · {connector.capabilities.map((capability) => `${capability.name}${capability.requiresApproval ? " · approval" : ""}`).join(", ")}</small></div></div>)}</div><label>Command<input value={command} onChange={(event) => setCommand(event.target.value)} placeholder="/opt/rea/bin/rea" required /></label><label>Arguments <span className="label-hint">one per line</span><textarea value={args} onChange={(event) => setArgs(event.target.value)} rows={3} placeholder="analyze\n--json" /></label><label>Working directory <span className="label-hint">absolute path, optional</span><input value={cwd} onChange={(event) => setCwd(event.target.value)} placeholder="/path/to/rea-workspace" /></label><div className="checkbox-grid"><label>Timeout (ms)<input type="number" min="1" value={timeoutMs} onChange={(event) => setTimeoutMs(event.target.value)} /></label><label>Output limit (bytes)<input type="number" min="1" value={maxOutputBytes} onChange={(event) => setMaxOutputBytes(event.target.value)} /></label></div><label>Environment variables <span className="label-hint">KEY=VALUE, one per line{settings.envKeys.length > 0 ? ` · saved keys: ${settings.envKeys.join(", ")}` : ""}</span><textarea value={envText} onChange={(event) => setEnvText(event.target.value)} rows={3} placeholder="REA_API_KEY=…" /></label>{health && <div className={`modal-health ${health.ok ? "ok" : "error"}`}>{health.ok ? "Healthy" : "Unavailable"} · {health.message ?? "No details"}</div>}{error && <div className="modal-error">{error}</div>}<div className="modal-actions"><button className="secondary-button" type="button" onClick={() => void onHealthCheck()}>Check health</button><button className="secondary-button" type="button" onClick={onClose}>Close</button><button className="primary-button" type="submit">Save settings</button></div></form></div>;
}

const availableConnectors = [
  { id: "local-files", label: "Local Files" },
  { id: "rea", label: "REA analysis" },
];

function AgentManagerModal({ agents, onClose, onSubmit }: { agents: DailyAgent[]; onClose: () => void; onSubmit: (input: AgentFormInput, agentId?: string) => Promise<void> }) {
  const [editing, setEditing] = useState<DailyAgent | undefined>();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");
  const [connectorIds, setConnectorIds] = useState<string[]>(["local-files"]);
  const [modelProvider, setModelProvider] = useState("");
  const [modelName, setModelName] = useState("");
  const [modelTemperature, setModelTemperature] = useState("");
  const [maxTokens, setMaxTokens] = useState("");
  const [access, setAccess] = useState<DailyAgent["access"]>("workspace");
  const [approvalDefault, setApprovalDefault] = useState<DailyAgent["approvalPolicy"]["default"]>("none");
  const [highRiskActions, setHighRiskActions] = useState("");
  const [allowAgentToCreateIssues, setAllowAgentToCreateIssues] = useState(false);
  const [error, setError] = useState<string>();

  function resetForm(agent?: DailyAgent) {
    setEditing(agent);
    setName(agent?.name ?? "");
    setDescription(agent?.description ?? "");
    setInstructions(agent?.instructions ?? "");
    setConnectorIds(agent?.connectorIds.length ? [...agent.connectorIds] : ["local-files"]);
    setModelProvider(agent?.model?.provider ?? "");
    setModelName(agent?.model?.model ?? "");
    setModelTemperature(agent?.model?.temperature === undefined ? "" : String(agent.model.temperature));
    setMaxTokens(agent?.budget?.maxTokens === undefined ? "" : String(agent.budget.maxTokens));
    setAccess(agent?.access ?? "workspace");
    setApprovalDefault(agent?.approvalPolicy.default ?? "none");
    setHighRiskActions(agent?.approvalPolicy.highRiskActions.join(", ") ?? "");
    setAllowAgentToCreateIssues(agent?.approvalPolicy.allowAgentToCreateIssues ?? false);
    setError(undefined);
  }

  useEffect(() => resetForm(), []);

  function toggleConnector(id: string) {
    setConnectorIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (connectorIds.length === 0) {
      setError("Select at least one connector.");
      return;
    }
    try {
      await onSubmit({
        name,
        description: description.trim() || undefined,
        instructions,
        connectorIds,
        model: modelProvider.trim() && modelName.trim()
          ? { provider: modelProvider.trim(), model: modelName.trim(), ...(modelTemperature.trim() ? { temperature: Number(modelTemperature) } : {}) }
          : undefined,
        budget: maxTokens.trim() ? { maxTokens: Number(maxTokens) } : undefined,
        access,
        approvalPolicy: {
          default: approvalDefault,
          highRiskActions: highRiskActions.split(",").map((item) => item.trim()).filter(Boolean),
          allowAgentToCreateIssues,
        },
      }, editing?.id);
      resetForm();
    } catch (submissionError) {
      setError(submissionError instanceof Error ? submissionError.message : String(submissionError));
    }
  }

  return <div className="modal-backdrop"><div className="connect-modal agent-modal"><div className="modal-header"><div><div className="eyebrow">Daily workspace</div><h2>Agents</h2></div><button className="icon-button small" type="button" onClick={onClose} aria-label="Close">×</button></div><div className="agent-list">{agents.length > 0 ? agents.map((agent) => <div className="agent-list-row" key={agent.id}><div><strong>{agent.name}</strong><span>{agent.connectorIds.join(", ")} · {agent.access}</span></div><button className="text-button" type="button" onClick={() => resetForm(agent)}>Edit</button></div>) : <div className="empty-state">No custom agents yet.</div>}</div><form onSubmit={(event) => void submit(event)}><div className="agent-form-heading"><div className="eyebrow">{editing ? "Edit agent" : "New agent"}</div>{editing && <button className="text-button" type="button" onClick={() => resetForm()}>Create new</button>}</div><label>Name<input value={name} onChange={(event) => setName(event.target.value)} placeholder="Research Agent" required /></label><label>Description <span className="label-hint">optional</span><input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="What this agent is for" /></label><label>Instructions<textarea value={instructions} onChange={(event) => setInstructions(event.target.value)} placeholder="Describe the agent's objective and operating instructions." rows={4} required /></label><label>Connectors</label><div className="checkbox-grid">{availableConnectors.map((connector) => <label className="checkbox-label" key={connector.id}><input type="checkbox" checked={connectorIds.includes(connector.id)} onChange={() => toggleConnector(connector.id)} />{connector.label}</label>)}</div><div className="checkbox-grid"><label>Model provider <span className="label-hint">optional</span><input value={modelProvider} onChange={(event) => setModelProvider(event.target.value)} placeholder="ollama, openai-compatible" /></label><label>Model <span className="label-hint">optional</span><input value={modelName} onChange={(event) => setModelName(event.target.value)} placeholder="model name" /></label><label>Temperature <span className="label-hint">optional</span><input type="number" min="0" max="2" step="0.1" value={modelTemperature} onChange={(event) => setModelTemperature(event.target.value)} placeholder="0.2" /></label><label>Max tokens <span className="label-hint">optional</span><input type="number" min="1" value={maxTokens} onChange={(event) => setMaxTokens(event.target.value)} placeholder="4000" /></label></div><label>Access scope<select value={access} onChange={(event) => setAccess(event.target.value as DailyAgent["access"])}><option value="owner_only">Owner only</option><option value="workspace">Workspace</option><option value="selected_members">Selected members</option></select></label><label>Approval policy<select value={approvalDefault} onChange={(event) => setApprovalDefault(event.target.value as DailyAgent["approvalPolicy"]["default"])}><option value="none">No approval by default</option><option value="human">Human approval</option><option value="rule">Rule based</option></select></label><label>High-risk actions <span className="label-hint">comma separated</span><input value={highRiskActions} onChange={(event) => setHighRiskActions(event.target.value)} placeholder="write_files, send_external" /></label><label className="checkbox-label"><input type="checkbox" checked={allowAgentToCreateIssues} onChange={(event) => setAllowAgentToCreateIssues(event.target.checked)} />Allow this agent to create Issues</label>{error && <div className="modal-error">{error}</div>}<div className="modal-actions"><button className="secondary-button" type="button" onClick={onClose}>Close</button><button className="primary-button" type="submit">{editing ? "Save changes" : "Create agent"}</button></div></form></div></div>;
}

function NewIssueModal({ issueTypes, agents, onClose, onSubmit, onCreateType }: { issueTypes: Array<{ id: string; name: string }>; agents: Array<{ id: string; name: string }>; onClose: () => void; onSubmit: (input: { title: string; description: string; typeId: string; agentId?: string }) => Promise<void>; onCreateType: (name: string) => Promise<{ id: string; name: string } | undefined> }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [typeId, setTypeId] = useState(issueTypes[0]?.id ?? "research");
  const [agentId, setAgentId] = useState(agents[0]?.id ?? "");
  const [newType, setNewType] = useState("");
  return <div className="modal-backdrop"><form className="connect-modal" onSubmit={(event) => { event.preventDefault(); void onSubmit({ title, description, typeId, agentId: agentId || undefined }); }}><div className="modal-header"><div><div className="eyebrow">Daily workspace</div><h2>New Issue</h2></div><button className="icon-button small" type="button" onClick={onClose} aria-label="Close">×</button></div><label>Issue Type<select value={typeId} onChange={(event) => setTypeId(event.target.value)}>{issueTypes.map((type) => <option value={type.id} key={type.id}>{type.name}</option>)}</select></label><div className="inline-create"><input value={newType} onChange={(event) => setNewType(event.target.value)} placeholder="Create custom Issue Type" /><button className="text-button" type="button" disabled={!newType.trim()} onClick={() => { void onCreateType(newType.trim()).then((created) => { if (created) { setTypeId(created.id); setNewType(""); } }); }}>Add type</button></div><label>Agent<select value={agentId} onChange={(event) => setAgentId(event.target.value)}><option value="">Unassigned</option>{agents.map((agent) => <option value={agent.id} key={agent.id}>{agent.name}</option>)}</select></label><label>Title<input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="What needs to be solved?" required /></label><label>Description<textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Describe the objective, question or expected output." rows={5} required /></label><div className="modal-actions"><button className="secondary-button" type="button" onClick={onClose}>Cancel</button><button className="primary-button" type="submit">Create Issue</button></div></form></div>;
}

function RunHistory({ runs, agents, selectedRunId, onSelectRun, evidence }: { runs: RunRecord[]; agents: DailyAgent[]; selectedRunId?: string; onSelectRun: (runId: string) => void; evidence: EvidenceItem[] }) {
  const selectedRun = runs.find((run) => run.id === selectedRunId) ?? runs.at(-1);
  return <section className="panel run-history-panel">
    <div className="panel-heading"><div><h3>Run history</h3><p>{runs.length} local Run(s) for this Issue</p></div><span className="run-history-source">Local Runtime</span></div>
    {runs.length > 0 ? <div className="run-history-list">{runs.slice().reverse().map((run) => <button key={run.id} className={`run-history-row ${run.id === selectedRun?.id ? "selected" : ""}`} type="button" onClick={() => onSelectRun(run.id)}><span className={`run-history-status ${run.status}`} /><span className="run-history-id">{run.id.slice(0, 8)}</span><span className="run-history-agent">{runAgentName(run, agents)}</span><span className="run-history-connector">{runConnectorName(run, agents)}</span><span className="run-history-state">{run.status}</span><span className="run-history-count">{run.outputEvidenceIds.length} Evidence</span><span className="run-history-times"><span>Start {formatRunTime(run.startedAt ?? run.createdAt)}</span><span>End {formatRunTime(run.finishedAt)}</span></span></button>)}</div> : <div className="empty-state">No Run history for this Issue.</div>}
    {selectedRun && <div className="run-history-detail"><div className="run-history-detail-heading"><div><strong>Evidence from Run {selectedRun.id.slice(0, 8)}</strong><span>{runAgentName(selectedRun, agents)} · {runConnectorName(selectedRun, agents)}</span></div><span className={`issue-status ${selectedRun.status}`}><i />{selectedRun.status}</span></div><div className="evidence-list">{evidence.length > 0 ? evidence.map((item) => <EvidenceRow key={item.id} title={item.title} source={item.source} kind={item.kind} />) : <div className="empty-state">This Run has no associated Evidence.</div>}</div></div>}
  </section>;
}

function EvidenceRow({ id, title, source, kind, status, onReview }: { id?: string; title: string; source: string; kind: string; status?: string; onReview?: (evidenceId: string, status: "reviewed" | "approved" | "superseded" | "archived") => void }) {
  return <div className="evidence-row"><span className="evidence-icon">◇</span><div><strong>{title}</strong><span>{source}</span></div><span className={`evidence-kind ${kind.toLowerCase()}`}>{kind}</span>{status && <span className="label-hint">{status}</span>}{id && onReview && status !== "approved" && <button className="text-button" type="button" onClick={() => onReview(id, "approved")}>Approve</button>}</div>;
}

function EvidenceViewer({ issue, onReviewEvidence }: { issue: Issue; onReviewEvidence: (evidenceId: string, status: "reviewed" | "approved" | "superseded" | "archived") => Promise<void> }) {
  const evidence = issue.evidence ?? [];
  return <div className="detail-page"><section className="panel evidence-header-card"><div><div className="eyebrow">Evidence bundle</div><h2>{issue.title}</h2><p>{evidence.length} sources · captured locally</p></div><button className="secondary-button" type="button" disabled={evidence.length === 0}>Export bundle</button></section><section className="panel"><div className="panel-heading"><div><h3>Claims and sources</h3><p>Every conclusion keeps its provenance and coverage</p></div></div><div className="evidence-list">{evidence.length > 0 ? evidence.map((item) => <EvidenceRow key={item.id} id={item.id} title={item.title} source={item.source} kind={item.kind} status={item.status} onReview={(id, status) => void onReviewEvidence(id, status)} />) : <div className="empty-state">Run an Agent on this Issue to produce Evidence.</div>}</div></section></div>;
}

function DeliverablePreview({ deliverables, selectedIssueId, onExport }: { deliverables: DeliverableRecord[]; selectedIssueId: string; onExport: (deliverable: DeliverableRecord) => Promise<void> }) {
  const issueDeliverables = deliverables.filter((item) => item.issueId === selectedIssueId);
  const deliverable = issueDeliverables.at(-1);
  if (deliverable) {
    return <div className="detail-page"><section className="panel"><div className="panel-heading"><div><h3>Deliverables for {selectedIssueId}</h3><p>{issueDeliverables.length} Markdown deliverable(s) linked to this Issue.</p></div></div><div className="evidence-list">{issueDeliverables.map((item) => <div className="issue-row" key={item.id}><span className="issue-title"><span className="issue-key">{item.id.slice(0, 12)}</span><strong>{item.title}</strong></span><span className="label-hint">{item.status}</span></div>)}</div></section><section className="panel document-card"><div className="document-toolbar"><span className="document-status"><i /> {deliverable.status}</span><span className="label-hint">Updated {new Date(deliverable.updatedAt).toLocaleString()}</span><button className="secondary-button" type="button" onClick={() => void onExport(deliverable)}>Export .md</button></div><div className="document-body"><div className="eyebrow">Markdown deliverable</div><h2>{deliverable.title}</h2><pre className="document-markdown">{deliverable.content}</pre></div></section></div>;
  }
  return <div className="detail-page"><section className="panel document-card"><div className="document-toolbar"><span className="document-status"><i /> No deliverable for {selectedIssueId}</span></div><div className="document-body"><div className="eyebrow">Deliverables</div><h2>Generate a reviewed Markdown brief from an Issue.</h2><p className="document-lede">Run an Agent, review its Context Package, then use Generate Markdown from the Issue page.</p></div></section></div>;
}

function RunConsole({ issue, agents, selectedRunId, onSelectRun, runState }: { issue: Issue; agents: DailyAgent[]; selectedRunId?: string; onSelectRun: (runId: string) => void; runState?: RunState }) {
  const runs = issue.runs ?? [];
  const selectedRun = runs.find((run) => run.id === selectedRunId) ?? runs.at(-1);
  const selectedEvidence = selectedRun ? (issue.evidence ?? []).filter((item) => selectedRun.outputEvidenceIds.includes(item.id)) : [];
  return <div className="run-console"><div className="console-heading"><div><span className="console-dot" /> Run console <span className="console-subtitle">{runState ? `${agentName(runState.agentId, agents)} · ${runState.id.slice(0, 8)}` : "No active Run"}</span></div><div className="console-actions"><button type="button">Clear</button><button type="button">⌃</button></div></div><div className="console-body">{runState ? <div className="console-line active-line"><span className="console-time">{formatRunTime(runState.startedAt)}</span><span className="console-agent">agent</span><span>{runState.message} <em>{runState.status}</em></span></div> : <div className="console-line"><span className="console-time">—</span><span className="console-agent">system</span><span>Select an Issue and start an Agent Run.</span></div>}{runs.length > 0 && <div className="console-history"><div className="console-history-heading">History for {issue.id}</div><div className="console-history-list">{runs.slice().reverse().map((run) => <button key={run.id} className={`console-history-row ${run.id === selectedRun?.id ? "selected" : ""}`} type="button" onClick={() => onSelectRun(run.id)}><span className={`run-history-status ${run.status}`} /><span>{runAgentName(run, agents)}</span><span>{runConnectorName(run, agents)}</span><span>{run.status}</span><span>{run.outputEvidenceIds.length} Evidence</span><span>{formatRunTime(run.startedAt ?? run.createdAt)} → {formatRunTime(run.finishedAt)}</span></button>)}</div>{selectedRun && <div className="console-evidence">Selected Run {selectedRun.id.slice(0, 8)} has {selectedEvidence.length} Evidence{selectedEvidence.length > 0 && <span> · {selectedEvidence.map((item) => item.title).join(" · ")}</span>}</div>}</div>}</div></div>;
}

export default App;
