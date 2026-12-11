import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DailyRuntimeService, type DesktopRunInput, type GitHubConnectionInput, type GitHubDeliveryInput, type GitHubReadRequest, type GitHubResearchInput, type ReaCliSettingsInput, type SolutionIssueInput, type SquadControlInput } from "./main/services/daily-runtime.ts";
import { assertTrustedIpcSender } from "./main/ipc-security.ts";
import type { AgentCreateInput, AgentUpdateInput } from "../../../packages/runtime/src/agent-store.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isDevelopment = Boolean(process.env.VITE_DEV_SERVER_URL);
let mainWindow: BrowserWindow | undefined;
let runtimeService: DailyRuntimeService;

function assertTrustedSender(event: Electron.IpcMainInvokeEvent): void {
  assertTrustedIpcSender(event, mainWindow?.webContents);
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1120,
    minHeight: 720,
    title: "Daily",
    backgroundColor: "#f6f7f9",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, "preload.cjs"),
    },
  });

  if (isDevelopment) {
    void window.loadURL(process.env.VITE_DEV_SERVER_URL!);
  } else {
    void window.loadFile(path.join(__dirname, "../../../../apps/desktop/dist/index.html"));
  }

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });
  mainWindow = window;
  return window;
}

if (!app.requestSingleInstanceLock()) app.quit();
else void app.whenReady().then(() => {
  runtimeService = new DailyRuntimeService(path.join(app.getPath("userData"), "daily"));
  ipcMain.handle("app:get-runtime", () => ({
    platform: process.platform,
    version: app.getVersion(),
    mode: isDevelopment ? "development" : "production",
  }));
  ipcMain.handle("rea:get-config", (event) => {
    assertTrustedSender(event);
    return runtimeService.getReaCliSettings();
  });
  ipcMain.handle("rea:configure", async (event, input: ReaCliSettingsInput) => {
    assertTrustedSender(event);
    return runtimeService.configureReaCli(input);
  });
  ipcMain.handle("rea:health-check", async (event) => {
    assertTrustedSender(event);
    return runtimeService.checkReaHealth();
  });
  ipcMain.handle("mcp:list", (event) => { assertTrustedSender(event); return runtimeService.listMcpTools(); });
  ipcMain.handle("mcp:add", (event, input) => { assertTrustedSender(event); return runtimeService.addMcpTool(input); });
  ipcMain.handle("mcp:toggle", (event, id, enabled) => { assertTrustedSender(event); return runtimeService.toggleMcpTool(id, enabled); });
  ipcMain.handle("connectors:list", async (event) => {
    assertTrustedSender(event);
    return runtimeService.listConnectorStatuses();
  });
  ipcMain.handle("github:get-connection", (event) => {
    assertTrustedSender(event);
    return runtimeService.getGitHubConnection();
  });
  ipcMain.handle("github:get-config", (event) => {
    assertTrustedSender(event);
    return runtimeService.getGitHubConnection();
  });
  ipcMain.handle("github:configure", (event, input: GitHubConnectionInput) => {
    assertTrustedSender(event);
    return runtimeService.configureGitHub(input);
  });
  ipcMain.handle("github:connect", (event, input: GitHubConnectionInput) => {
    assertTrustedSender(event);
    return runtimeService.connectGitHub(input);
  });
  ipcMain.handle("github:read", async (event, input: { capability: string; request?: GitHubReadRequest } & GitHubReadRequest) => {
    assertTrustedSender(event);
    const { capability, request, ...inlineRequest } = input;
    return runtimeService.readGitHub(capability, request ?? inlineRequest);
  });
  ipcMain.handle("github:read-file", async (event, input: GitHubReadRequest) => {
    assertTrustedSender(event);
    return runtimeService.readGitHubFile(input);
  });
  ipcMain.handle("github:list-issues", async (event, input: GitHubReadRequest = {}) => {
    assertTrustedSender(event);
    return runtimeService.listGitHubIssues(input);
  });
  ipcMain.handle("github:list-pull-requests", async (event, input: GitHubReadRequest = {}) => {
    assertTrustedSender(event);
    return runtimeService.listGitHubPullRequests(input);
  });
  ipcMain.handle("github:list-commits", async (event, input: GitHubReadRequest = {}) => {
    assertTrustedSender(event);
    return runtimeService.listGitHubCommits(input);
  });
  ipcMain.handle("github:research", async (event, input: GitHubResearchInput) => {
    assertTrustedSender(event);
    return runtimeService.startGitHubResearch(input);
  });
  ipcMain.handle("github:deliver", async (event, input: GitHubDeliveryInput) => {
    assertTrustedSender(event);
    return runtimeService.startGitHubDelivery(input);
  });
  ipcMain.handle("artifacts:list", (event, issueId?: string) => {
    assertTrustedSender(event);
    return runtimeService.listArtifacts(issueId);
  });
  ipcMain.handle("verifications:list", (event, issueId?: string) => {
    assertTrustedSender(event);
    return runtimeService.listVerifications(issueId);
  });
  ipcMain.handle("run:start", async (event, input: DesktopRunInput) => {
    assertTrustedSender(event);
    return runtimeService.startRun(input);
  });
  ipcMain.handle("run:approve", async (event, input: Parameters<DailyRuntimeService["approveRun"]>[0]) => {
    assertTrustedSender(event);
    return runtimeService.approveRun(input);
  });
  ipcMain.handle("run:resume", (event, runId: string) => {
    assertTrustedSender(event);
    return runtimeService.resumeRun(runId);
  });
  ipcMain.handle("run:audit", (event, runId: string) => {
    assertTrustedSender(event);
    return runtimeService.getRunAudit(runId);
  });
  ipcMain.handle("run:get", (event, runId: string) => {
    assertTrustedSender(event);
    return runtimeService.getRun(runId);
  });
  ipcMain.handle("run:cancel", (event, input: { runId: string; reason?: string }) => {
    assertTrustedSender(event);
    return runtimeService.cancelRun(input.runId, input.reason);
  });
  ipcMain.handle("run:retry", async (event, input: { runId: string; reason?: string }) => {
    assertTrustedSender(event);
    return runtimeService.retryRun(input.runId, input.reason);
  });
  ipcMain.handle("squad:create-run", (event, input: { issueId: string; strategy?: "sequential" | "parallel"; squadRunId?: string; parentRunId?: string; idempotencyKey?: string }) => {
    assertTrustedSender(event);
    return runtimeService.createSquadRun(input);
  });
  ipcMain.handle("squad:execute-agent", async (event, input: { squadRunId: string; agentId: string; question: string; targetPath: string; actorId?: string }) => {
    assertTrustedSender(event);
    return runtimeService.executeSquadAgent(input);
  });
  ipcMain.handle("squad:summarize", (event, squadRunId: string) => {
    assertTrustedSender(event);
    return runtimeService.summarizeSquadRun(squadRunId);
  });
  ipcMain.handle("squad:get-latest", (event, issueId: string) => {
    assertTrustedSender(event);
    return runtimeService.getLatestSquadStatus(issueId);
  });
  ipcMain.handle("squad:get-status", (event, squadRunId: string) => {
    assertTrustedSender(event);
    return runtimeService.getSquadStatus(squadRunId);
  });
  ipcMain.handle("squad:resume", async (event, input: SquadControlInput) => {
    assertTrustedSender(event);
    return runtimeService.resumeSquadRun(input);
  });
  ipcMain.handle("squad:retry", async (event, input: SquadControlInput) => {
    assertTrustedSender(event);
    return runtimeService.retrySquadRun(input);
  });
  ipcMain.handle("squad:cancel", (event, input: { squadRunId: string; reason?: string }) => {
    assertTrustedSender(event);
    return runtimeService.cancelSquadRun(input.squadRunId, input.reason);
  });
  ipcMain.handle("context:get", (event, contextPackageId: string) => {
    assertTrustedSender(event);
    return runtimeService.getContextPackage(contextPackageId);
  });
  ipcMain.handle("context:conflicts", (event, issueId: string) => {
    assertTrustedSender(event);
    return runtimeService.listIssueConflicts(issueId);
  });
  ipcMain.handle("context:conflict-sources", (event, input: { contextPackageId: string; conflictId: string }) => {
    assertTrustedSender(event);
    return runtimeService.getContextConflictSources(input.contextPackageId, input.conflictId);
  });
  ipcMain.handle("context:record-conflict", (event, input: Parameters<DailyRuntimeService["recordContextConflict"]>[0]) => {
    assertTrustedSender(event);
    return runtimeService.recordContextConflict(input);
  });
  ipcMain.handle("context:conflict-review", (event, input: Parameters<DailyRuntimeService["reviewContextConflict"]>[0]) => {
    assertTrustedSender(event);
    return runtimeService.reviewContextConflict(input);
  });
  ipcMain.handle("issue:list-local", (event) => {
    assertTrustedSender(event);
    return runtimeService.listLocalIssues();
  });
  ipcMain.handle("workspace:get", (event) => {
    assertTrustedSender(event);
    return runtimeService.getWorkspace();
  });
  ipcMain.handle("workspace:choose", async (event) => {
    assertTrustedSender(event);
    const result = await dialog.showOpenDialog(mainWindow!, { properties: ["openDirectory", "createDirectory"] });
    if (result.canceled || !result.filePaths[0]) return runtimeService.getWorkspace();
    runtimeService.setWorkspaceRoot(result.filePaths[0]);
    return runtimeService.getWorkspace();
  });
  ipcMain.handle("workspace:select-project", (event, projectId: string) => {
    assertTrustedSender(event);
    return runtimeService.setProject(projectId);
  });
  ipcMain.handle("issue-types:list", (event, projectId?: string) => {
    assertTrustedSender(event);
    return runtimeService.listIssueTypes(projectId);
  });
  ipcMain.handle("issue-types:create", (event, input: string | { name: string; projectId?: string }) => {
    assertTrustedSender(event);
    return runtimeService.createIssueType(input);
  });
  ipcMain.handle("issue:transition", (event, input: { issueId: string; status: import("../../../packages/contracts/src/index.ts").IssueStatus }) => {
    assertTrustedSender(event);
    return runtimeService.transitionIssue(input.issueId, input.status);
  });
  ipcMain.handle("issue:update-local", (event, input: { issueId: string; patch: Parameters<DailyRuntimeService["updateLocalIssue"]>[1] }) => {
    assertTrustedSender(event);
    return runtimeService.updateLocalIssue(input.issueId, input.patch);
  });
  ipcMain.handle("agents:list", (event) => {
    assertTrustedSender(event);
    return runtimeService.listAgents();
  });
  ipcMain.handle("agents:create", (event, input: AgentCreateInput) => {
    assertTrustedSender(event);
    return runtimeService.createAgent(input);
  });
  ipcMain.handle("agents:update", (event, input: { id: string; patch: AgentUpdateInput }) => {
    assertTrustedSender(event);
    return runtimeService.updateAgent(input.id, input.patch);
  });
  ipcMain.handle("issue:assign-agents", (event, input: { issueId: string; agentIds: string[]; strategy?: "sequential" | "parallel" }) => {
    assertTrustedSender(event);
    return runtimeService.assignIssueAgents(input.issueId, input.agentIds, input.strategy);
  });
  ipcMain.handle("context:review", (event, input: { contextPackageId: string; status: "in_review" | "approved" | "superseded" }) => {
    assertTrustedSender(event);
    return runtimeService.reviewContextPackage(input.contextPackageId, input.status);
  });
  ipcMain.handle("evidence:review", (event, input: { evidenceId: string; status: "reviewed" | "approved" | "superseded" | "archived"; reason?: string }) => {
    assertTrustedSender(event);
    return runtimeService.reviewEvidence(input.evidenceId, input.status, "desktop-user", input.reason);
  });
  ipcMain.handle("deliverable:create-markdown", (event, input: { issueId: string; contextPackageId: string; title: string }) => {
    assertTrustedSender(event);
    return runtimeService.createMarkdownDeliverable(input.issueId, input.contextPackageId, input.title);
  });
  ipcMain.handle("deliverables:list", (event, issueId?: string) => {
    assertTrustedSender(event);
    return runtimeService.listDeliverables(issueId);
  });
  ipcMain.handle("deliverable:export-markdown", async (event, input: { deliverableId: string; title: string }) => {
    assertTrustedSender(event);
    const defaultName = `${input.title.replace(/[^a-zA-Z0-9\u4e00-\u9fff._-]+/g, "-").replace(/^-+|-+$/g, "") || "deliverable"}.md`;
    const result = await dialog.showSaveDialog(mainWindow!, {
      title: "Export Markdown Deliverable",
      defaultPath: path.join(app.getPath("documents"), defaultName),
      filters: [{ name: "Markdown", extensions: ["md"] }],
    });
    if (result.canceled || !result.filePath) return { canceled: true as const };
    return { canceled: false as const, ...runtimeService.exportDeliverable(input.deliverableId, result.filePath) };
  });
  ipcMain.handle("audit:list", (event, entityId?: string) => {
    assertTrustedSender(event);
    return runtimeService.listAuditRecords(entityId);
  });
  ipcMain.handle("issue:create-local", (event, input: { projectId?: string; title: string; description: string; typeId: string; stageId?: string; agentId?: string }) => {
    assertTrustedSender(event);
    return runtimeService.createLocalIssue(input);
  });
  ipcMain.handle("issue:list-runs", (event, issueId: string) => {
    assertTrustedSender(event);
    return runtimeService.listIssueRuns(issueId);
  });
  ipcMain.handle("issue:list-evidence", (event, issueId: string) => {
    assertTrustedSender(event);
    return runtimeService.listIssueEvidence(issueId);
  });
  ipcMain.handle("issue:create-solution", async (event, input: SolutionIssueInput) => {
    assertTrustedSender(event);
    return runtimeService.createSolutionIssue(input);
  });

  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
