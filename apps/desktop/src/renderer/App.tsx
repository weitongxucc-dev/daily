import { useCallback, useEffect, useRef, useState } from "react";
import type { DeliverableRecord, Issue, IssuePatch, IssueStatus, RunRecord, SquadState, View } from "./types";
import { mapLocalIssue } from "./utils";
import { useWorkspace } from "./useWorkspace";
import { useIssueActivity } from "./useIssueActivity";
import { useExecution } from "./useExecution";
import { CommandPalette, views } from "./components/CommandPalette";
import { AgentManagerModal, SettingsModal } from "./components/AgentSettings";
import { GitHubDeliveryModal, GitHubSourceModal } from "./components/GitHubPanels";
import { IssueEditorModal, NewIssueModal, SquadConfigModal } from "./components/IssueDialogs";
import { IssueWorkspace } from "./components/IssueWorkspace";
import { DeliverablePreview, EvidenceViewer } from "./components/ReviewPanels";
import { Notifications, type Notice, type NoticeTone } from "./components/Notifications";
import { RunConsole } from "./components/RunPanels";
import { ConnectorSummary, Overview, StatusStrip, WorkspaceRail } from "./components/WorkspaceShell";

type ModalName = "commands" | "new" | "agents" | "settings" | "squad" | "github-source" | "github-delivery" | "edit";
type ConflictReview = NonNullable<NonNullable<Window["dailyDesktop"]>["reviewContextConflict"]>;

function App() {
  const desktop = window.dailyDesktop;
  const [activeView, setActiveView] = useState<View>("overview");
  const [issueId, setIssueId] = useState<string>();
  const [runIds, setRunIds] = useState<Record<string, string>>({});
  const [runOpen, setRunOpen] = useState(false);
  const [recentSquad, setRecentSquad] = useState<SquadState>();
  const [revision, setRevision] = useState(0);
  const [modal, setModal] = useState<ModalName>();
  const [notices, setNotices] = useState<Notice[]>([]);
  const [operation, setOperation] = useState<string>();
  const busy = operation !== undefined;
  const pending = useRef(false);
  const noticeId = useRef(0);

  const notify = useCallback((tone: NoticeTone, text: string) => {
    const id = ++noticeId.current;
    setNotices((current) => [...current, { id, tone, text }]);
  }, []);
  const dismiss = useCallback(
    (id: number) => setNotices((current) => current.filter((notice) => notice.id !== id)),
    [],
  );
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  const workspace = useWorkspace(desktop, revision, notify);
  const { project, agents, issueTypes, connectorStatuses, githubSource } = workspace;
  const allIssues = (workspace.issues ?? []).map((issue) => mapLocalIssue(issue, agents));
  const projectIssues = project ? allIssues.filter((issue) => issue.projectId === project.id) : [];
  const issue = projectIssues.find((item) => item.id === issueId) ?? projectIssues[0];
  const activity = useIssueActivity(desktop, issue, revision, recentSquad, notify);
  const targetedRunId = runIds[activity.issueId];
  const run = targetedRunId ? activity.runs.find((item) => item.id === targetedRunId) :
    activity.runs.filter(item => item.status === "awaiting_approval").at(-1) ??
    activity.runs.filter(item => item.error?.code === "connector_outcome_unknown" || item.status === "running").at(-1) ?? activity.runs.at(-1);
  const runControlsBusy = busy || activity.runsRevision !== revision;
  const squad = activity.squad ?? (recentSquad?.squadRun.issueId === issue?.id ? recentSquad : undefined);
  const canCreate = Boolean(desktop && project);
  const workspaceRoot = workspace.workspace?.workspaceRoot;
  const workspaceDirectory = workspaceRoot?.split(/[\\/]/).filter(Boolean).at(-1) ?? workspaceRoot;
  const viewName = views.find((view) => view.id === activeView)?.name;
  const runSelection = {
    runs: activity.runs,
    selectedRun: run,
    agents,
    evidence: activity.evidence,
    onSelectRun: (id: string) => {
      if (issue) selectRun({ id, issueId: issue.id });
    },
  };

  function selectRun(target: Pick<RunRecord, "id" | "issueId">) {
    setRunIds((current) => ({ ...current, [target.issueId]: target.id }));
  }

  useEffect(() => {
    function openCommands(event: KeyboardEvent) {
      if (event.isComposing || event.repeat || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k")
        return;
      event.preventDefault();
      if (!modal) setModal("commands");
    }
    window.addEventListener("keydown", openCommands);
    return () => window.removeEventListener("keydown", openCommands);
  }, [modal]);

  async function perform(label: string, action: () => Promise<void>, sensitive = false) {
    if (pending.current) {
      notify("info", "正在处理上一项操作，请稍候。");
      return false;
    }
    pending.current = true;
    setOperation(label);
    try {
      await action();
      return true;
    } catch (error) {
      const message =
        error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "") : "";
      notify("error", `${label}失败${!sensitive && message ? `：${message}` : "。请核对配置后重试。"}`);
      return false;
    } finally {
      pending.current = false;
      setOperation(undefined);
    }
  }

  const execution = useExecution(desktop, perform, notify, selectRun, setRecentSquad, refresh);

  function choose(issue: Issue) {
    setIssueId(issue.id);
    setActiveView("issue");
  }

  async function openIssue(target: Issue) {
    if (!desktop) return;
    if (target.projectId && target.projectId !== project?.id) {
      const projectId = target.projectId;
      await perform("切换项目", async () => {
        workspace.applyWorkspace(await desktop.selectProject(projectId));
        choose(target);
      });
    } else choose(target);
  }

  function closeDialog(name: ModalName) {
    setModal((current) => (current === name ? undefined : current));
  }

  async function reviewConflict(input: Parameters<ConflictReview>[0]) {
    const review = desktop?.reviewContextConflict;
    if (!review) return;
    await perform("审核上下文冲突", async () => {
      await review(input);
      refresh();
      notify("success", "冲突审核已记录。");
    });
  }

  async function reviewEvidence(evidenceId: string, status: "approved") {
    if (!desktop) return;
    await perform("审核证据", async () => {
      await desktop.reviewEvidence({ evidenceId, status });
      refresh();
      notify("success", "证据已批准。");
    });
  }

  async function exportDeliverable(deliverable: DeliverableRecord) {
    if (!desktop) return;
    await perform("导出 Markdown", async () => {
      const result = await desktop.exportMarkdownDeliverable({
        deliverableId: deliverable.id,
        title: deliverable.title,
      });
      notify(result.canceled ? "info" : "success", result.canceled ? "已取消导出。" : "Markdown 已导出。");
    });
  }

  return (
    <div className="app-shell" lang="zh-CN">
      <header className="topbar">
        <div className="brand-lockup">
          <span className="brand-mark" aria-hidden="true">
            D
          </span>
          <strong>Daily 研究与审计原型</strong>
        </div>
        <div className="breadcrumbs">
          <span className="workspace-name" title={workspaceRoot}>
            {workspace.workspace?.workspace.name ?? "本地工作区"}
            {workspaceDirectory &&
              workspaceDirectory !== workspace.workspace?.workspace.name &&
              ` · ${workspaceDirectory}`}
          </span>
          {project && (
            <>
              <span aria-hidden="true">/</span>
              <strong title={project.name}>{project.name}</strong>
            </>
          )}
        </div>
        <div className="topbar-actions">
          {operation && (
            <span className="meta operation-status" role="status">
              正在{operation}…
            </span>
          )}
          {desktop && <ConnectorSummary connectors={connectorStatuses} onSettings={() => setModal("settings")} />}
          <button
            className="secondary-button command-trigger"
            type="button"
            onClick={() => setModal("commands")}
            aria-keyshortcuts="Meta+K Control+K"
          >
            命令与检索 <kbd>{/Mac|iPhone|iPad/i.test(navigator.platform) ? "⌘K" : "Ctrl+K"}</kbd>
          </button>
          {desktop && (
            <button
              className="quiet-button"
              type="button"
              disabled={busy}
              onClick={() =>
                void perform("打开工作区", async () => {
                  const value = await desktop.chooseWorkspace();
                  if ((value.workspaceRoot ?? value.workspace.id) !== workspace.workspaceKey) {
                    setIssueId(undefined);
                    setRunIds({});
                    setRecentSquad(undefined);
                    setRunOpen(false);
                  }
                  workspace.applyWorkspace(value);
                  refresh();
                })
              }
            >
              选择工作区
            </button>
          )}
        </div>
      </header>
      {!desktop && (
        <div className="preview-banner" role="status">
          浏览器预览模式（未连接 Electron 主进程）
        </div>
      )}
      <div className="body-layout">
        <WorkspaceRail
          workspace={workspace.workspace}
          projectId={project?.id}
          issues={projectIssues}
          activeView={activeView}
          agentCount={agents.length}
          connected={Boolean(desktop)}
          busy={busy}
          onView={setActiveView}
          onAgents={() => setModal("agents")}
          onSettings={() => setModal("settings")}
          onProject={(id) => {
            if (desktop)
              void perform("切换项目", async () => workspace.applyWorkspace(await desktop.selectProject(id)));
          }}
        />
        <div className="work-area">
          <StatusStrip issue={issue} run={run} agents={agents} />
          <main className="main-content" key={activeView}>
            <div className="content-header">
              <h1>{viewName}</h1>
              {canCreate && (
                <button className="primary-button" type="button" onClick={() => setModal("new")}>
                  ＋ 新建 Issue
                </button>
              )}
            </div>
            {desktop && !workspace.issues && !workspace.workspace && (
              <p className="empty-state">正在读取工作区。也可从顶部选择本地目录。</p>
            )}
            {activeView === "overview" && (
              <Overview items={projectIssues} selectedId={issue?.id} onSelectIssue={choose} />
            )}
            {activeView !== "overview" && !issue && (
              <p className="empty-state">
                {desktop
                  ? "请先在当前项目创建任务，或通过命令检索打开已有任务。"
                  : "在 Daily 研究与审计原型中打开工作区后可查看本地任务。"}
              </p>
            )}
            {activeView === "issue" && issue && desktop && (
              <IssueWorkspace
                key={issue.id}
                issue={issue}
                issueType={issueTypes.find((type) => type.id === issue.typeId)}
                busy={busy}
                runControlsBusy={runControlsBusy}
                activity={activity}
                runSelection={runSelection}
                squad={squad}
                canCancel={Boolean(desktop.cancelRun)}
                canRetry={Boolean(desktop.retryRun)}
                onRunControl={(action, target) => {
                  if (!runControlsBusy && target.id === run?.id && target.issueId === issue.id)
                    void execution.control(action, target);
                }}
                onTransition={(status: IssueStatus) =>
                  void perform("切换任务状态", async () => {
                    await desktop.transitionIssue({ issueId: issue.id, status });
                    refresh();
                    notify("success", "任务状态已更新。");
                  })
                }
                onRun={() => void execution.start(issue)}
                onReloadRuns={refresh}
                onEdit={() => setModal("edit")}
                onSquad={() => setModal("squad")}
                githubSource={githubSource}
                onGitHubConfig={desktop.configureGitHub ? () => setModal("github-source") : undefined}
                onGitHubResearch={desktop.readGitHub ? () => void execution.research(issue, githubSource) : undefined}
                onGitHubDelivery={desktop.startGitHubDelivery ? (input) => execution.delivery(issue, input) : undefined}
                onGitHubDeliveryConfig={() => setModal("github-delivery")}
                squadControls={{
                  resume: Boolean(desktop.resumeSquadRun),
                  retry: Boolean(desktop.retrySquadRun),
                  cancel: Boolean(desktop.cancelSquadRun),
                }}
                onSquadControl={(action) => {
                  if (squad) void execution.controlSquad(action, issue, squad);
                }}
                onConflict={desktop.reviewContextConflict ? reviewConflict : undefined}
                onRecordConflict={desktop.recordContextConflict ? async (input) => {
                  return perform("记录上下文冲突", async () => {
                    await desktop.recordContextConflict!(input);
                    refresh();
                    notify("success", "冲突已记录。");
                  });
                } : undefined}
                onOpenSource={(sourceId) => {
                  const source = allIssues.find((item) => item.id === sourceId);
                  if (source) void openIssue(source);
                }}
                onReviewContext={(contextPackageId, status) =>
                  void perform("更新上下文审核", async () => {
                    await desktop.reviewContextPackage({ contextPackageId, status });
                    refresh();
                    notify("success", status === "approved" ? "上下文包已批准。" : "上下文已重新打开审核。");
                  })
                }
                onDeliverable={(contextPackageId) =>
                  void perform("生成 Markdown", async () => {
                    await desktop.createMarkdownDeliverable({
                      issueId: issue.id,
                      contextPackageId,
                      title: `方案简报：${issue.title}`,
                    });
                    refresh();
                    setActiveView("deliverable");
                    notify("success", "Markdown 交付物已生成。");
                  })
                }
                onHandoff={(contextPackageId) =>
                  void perform("创建交接任务", async () => {
                    const created = await desktop.createSolutionIssue({
                      sourceIssueId: issue.id,
                      contextPackageId,
                      title: `方案交接：${issue.title}`,
                    });
                    refresh();
                    setIssueId(created.id);
                    notify("success", `已创建交接任务 ${created.identifier}。`);
                  })
                }
              />
            )}
            {activeView === "evidence" && issue && (
              <EvidenceViewer
                issue={issue}
                evidence={activity.evidence}
                busy={busy}
                onReviewEvidence={reviewEvidence}
              />
            )}
            {activeView === "deliverable" && issue && (
              <DeliverablePreview
                deliverables={workspace.deliverables}
                selectedIssueId={issue.id}
                busy={busy}
                onExport={exportDeliverable}
              />
            )}
          </main>
          {issue && (
            <RunConsole
              key={issue.id}
              {...runSelection}
              open={runOpen}
              onToggle={() => setRunOpen((value) => !value)}
            />
          )}
        </div>
      </div>

      {modal === "commands" && (
        <CommandPalette
          issues={allIssues}
          onIssue={(target) => void openIssue(target)}
          onView={setActiveView}
          onAction={setModal}
          canCreate={canCreate}
          connected={Boolean(desktop)}
          onClose={() => closeDialog("commands")}
        />
      )}
      {desktop && modal === "new" && (
        <NewIssueModal
          issueTypes={issueTypes}
          agents={agents}
          busy={busy}
          onClose={() => closeDialog("new")}
          onSubmit={async (input) => {
            if (!project) return;
            await perform("新建 Issue", async () => {
              const created = await desktop.createLocalIssue({ ...input, projectId: project.id });
              setIssueId(created.id);
              setActiveView("issue");
              closeDialog("new");
              refresh();
              notify("success", "任务已创建。");
            });
          }}
          onCreateType={async (name) => {
            const created = await desktop.createIssueType({ name, projectId: project?.id });
            workspace.setIssueTypes((current) => [...current, created]);
            notify("success", "任务类型已创建。");
            return created;
          }}
          onAddType={(action) => perform("创建任务类型", action)}
        />
      )}
      {desktop && modal === "agents" && (
        <AgentManagerModal
          agents={agents}
          connectors={connectorStatuses ?? []}
          busy={busy}
          onClose={() => closeDialog("agents")}
          onSubmit={(input, agentId) =>
            perform("保存 Agent", async () => {
              if (agentId) await desktop.updateAgent({ id: agentId, patch: input });
              else await desktop.createAgent(input);
              refresh();
              notify("success", "Agent 已保存。");
            })
          }
        />
      )}
      {desktop && modal === "settings" && (
        <SettingsModal
          desktop={desktop}
          onConnectorsChanged={workspace.refreshConnectors}
          settings={workspace.reaSettings}
          health={workspace.reaHealth}
          connectors={connectorStatuses}
          busy={busy}
          onClose={() => closeDialog("settings")}
          onSave={async (input) => {
            if (
              await perform(
                "保存 REA 配置",
                async () => {
                  await workspace.saveRea(input);
                  notify("success", "REA 配置已保存。");
                },
                true,
              )
            ) {
              await perform("检查 REA 健康状态", workspace.checkReaHealth, true);
            }
          }}
          onHealthCheck={() => perform("检查连接器健康状态", workspace.checkReaHealth, true)}
        />
      )}
      {issue && modal === "squad" && (
        <SquadConfigModal
          issue={issue}
          agents={agents}
          busy={busy}
          onClose={() => closeDialog("squad")}
          onRun={async (target, agentIds, strategy) => {
            if (await execution.squad(target, agentIds, strategy)) closeDialog("squad");
          }}
        />
      )}
      {desktop?.configureGitHub && modal === "github-source" && (
        <GitHubSourceModal
          source={githubSource}
          busy={busy}
          onClose={() => closeDialog("github-source")}
          onSave={async (input) => {
            await perform(
              "保存 GitHub 数据源",
              async () => {
                await workspace.saveGitHub(input);
                closeDialog("github-source");
                notify("success", "GitHub 数据源已保存。");
              },
              true,
            );
          }}
        />
      )}
      {issue && modal === "github-delivery" && (
        <GitHubDeliveryModal
          issue={issue}
          source={githubSource}
          busy={busy}
          onClose={() => closeDialog("github-delivery")}
          onSubmit={async (input) => {
            if (await execution.delivery(issue, input)) closeDialog("github-delivery");
          }}
        />
      )}
      {desktop && issue && modal === "edit" && (
        <IssueEditorModal
          issue={issue}
          issueTypes={issueTypes}
          issues={projectIssues}
          busy={busy}
          onClose={() => closeDialog("edit")}
          onSubmit={async (patch: IssuePatch) => {
            await perform("保存 Issue", async () => {
              await desktop.updateLocalIssue({ issueId: issue.id, patch });
              closeDialog("edit");
              refresh();
              notify("success", "任务已保存。");
            });
          }}
        />
      )}
      <Notifications notices={notices} onDismiss={dismiss} />
    </div>
  );
}

export default App;
