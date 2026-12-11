import { useEffect, useState } from "react";
import type { ConnectorStatus, DeliverableRecord, Desktop, GitHubDeliveryInput, IssueType, Workspace } from "./types";
import type { NoticeTone } from "./components/Notifications";

type LocalIssue = Awaited<ReturnType<Desktop["listLocalIssues"]>>[number];

export function useWorkspace(
  desktop: Desktop | undefined,
  revision: number,
  notify: (tone: NoticeTone, text: string) => void,
) {
  const [workspace, setWorkspace] = useState<Workspace>();
  const [issues, setIssues] = useState<LocalIssue[]>();
  const [issueTypes, setIssueTypes] = useState<IssueType[]>([]);
  const [agents, setAgents] = useState<DailyAgent[]>([]);
  const [connectorStatuses, setConnectorStatuses] = useState<ConnectorStatus[]>();
  const [deliverables, setDeliverables] = useState<DeliverableRecord[]>([]);
  const [reaSettings, setReaSettings] = useState<ReaCliSettings>({ configured: false, args: [], envKeys: [] });
  const [reaHealth, setReaHealth] = useState<ReaHealthStatus>();
  const [githubSource, setGithubSource] = useState<GitHubSourceConfig>({ configured: false });

  const project = workspace?.projects.find((item) => item.id === workspace.selectedProjectId) ?? workspace?.projects[0];
  const projectId = project?.id;
  const workspaceKey = workspace?.workspaceRoot ?? workspace?.workspace.id;

  useEffect(() => {
    if (!desktop) return;
    let active = true;
    void desktop
      .getWorkspace()
      .then((value) => {
        if (active) setWorkspace(value);
      })
      .catch(() => {
        if (active) notify("error", "无法打开本地工作区。");
      });
    return () => {
      active = false;
    };
  }, [desktop, notify]);

  useEffect(() => {
    if (!desktop || !workspaceKey) return;
    let active = true;
    function read<T>(request: Promise<T>, apply: (value: T) => void, label: string) {
      void request
        .then((value) => {
          if (active) apply(value);
        })
        .catch(() => {
          if (active) notify("error", `无法读取${label}，请重试。`);
        });
    }
    read(desktop.listLocalIssues(), setIssues, "本地任务");
    read(desktop.listAgents(), setAgents, "Agent");
    read(desktop.listDeliverables(), setDeliverables, "交付物");
    if (projectId) read(desktop.listIssueTypes(projectId), setIssueTypes, "任务类型");
    return () => {
      active = false;
    };
  }, [desktop, workspaceKey, projectId, revision, notify]);

  useEffect(() => {
    if (!desktop) return;
    let active = true;
    void desktop
      .getReaCliConfig()
      .then((value) => {
        if (active) setReaSettings(value);
      })
      .catch(() => {
        if (active) notify("error", "无法读取 REA 配置。");
      });
    void desktop
      .listConnectors()
      .then((value) => {
        if (active) setConnectorStatuses(value);
      })
      .catch(() => {
        if (active) notify("error", "无法获取连接器网关状态。");
      });
    void desktop
      .getGitHubConnection?.()
      .then((value) => {
        if (active) setGithubSource(toSource(value));
      })
      .catch(() => {
        if (active) notify("error", "无法读取 GitHub 连接状态。");
      });
    return () => {
      active = false;
    };
  }, [desktop, notify]);

  function applyWorkspace(value: Workspace) {
    if ((value.workspaceRoot ?? value.workspace.id) !== workspaceKey) {
      setIssues(undefined);
      setAgents([]);
      setDeliverables([]);
    }
    setWorkspace(value);
    setIssueTypes(value.issueTypes);
  }

  async function checkReaHealth() {
    if (!desktop) return;
    const health = await desktop.checkReaHealth();
    setReaHealth(health);
    const statuses = await desktop.listConnectors();
    setConnectorStatuses(statuses);
    if (!health.ok) notify("error", "REA 健康检查未通过，请核对本机配置。");
  }

  async function saveRea(input: Parameters<Desktop["configureReaCli"]>[0]) {
    if (!desktop) return;
    const saved = await desktop.configureReaCli(input);
    setReaSettings(saved);
  }

  async function saveGitHub(input: Omit<GitHubDeliveryInput, "capability"> & { baseUrl?: string }) {
    if (!desktop?.configureGitHub) return;
    const connection = await desktop.configureGitHub({
      repository: input.repository,
      branch: input.ref,
      baseUrl: input.baseUrl,
    });
    setGithubSource(toSource(connection));
    setConnectorStatuses(await desktop.listConnectors());
  }

  return {
    workspace,
    workspaceKey,
    project,
    issues,
    issueTypes,
    agents,
    connectorStatuses,
    async refreshConnectors() { if (desktop) setConnectorStatuses(await desktop.listConnectors()); },
    deliverables,
    reaSettings,
    reaHealth,
    githubSource,
    applyWorkspace,
    checkReaHealth,
    saveRea,
    saveGitHub,
    setIssueTypes,
  };
}

function toSource(connection: GitHubConnectionStatus): GitHubSourceConfig {
  return {
    configured: connection.configured,
    repository: connection.repository,
    ref: connection.branch,
    baseUrl: connection.baseUrl,
    error: connection.error,
  };
}
