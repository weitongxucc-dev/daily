import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("dailyDesktop", {
  getRuntime: () => ipcRenderer.invoke("app:get-runtime"),
  getPlaneConnection: () => ipcRenderer.invoke("plane:get-connection"),
  listPlaneIssues: (projectId?: string) => ipcRenderer.invoke("plane:list-issues", projectId),
  getPlaneIssue: (input: { issueId: string; projectId?: string }) => ipcRenderer.invoke("plane:get-issue", input),
  listPlaneComments: (input: { issueId: string; projectId?: string }) => ipcRenderer.invoke("plane:list-comments", input),
  addPlaneComment: (input: { issueId: string; text: string; projectId?: string }) => ipcRenderer.invoke("plane:add-comment", input),
  connectPlane: (input: { baseUrl: string; workspaceSlug: string; apiKey: string; projectId?: string }) => ipcRenderer.invoke("plane:connect", input),
  startRun: (input: { issueId: string; question: string; targetPath: string }) => ipcRenderer.invoke("run:start", input),
  getRun: (runId: string) => ipcRenderer.invoke("run:get", runId),
  getContextPackage: (contextPackageId: string) => ipcRenderer.invoke("context:get", contextPackageId),
  listLocalIssues: () => ipcRenderer.invoke("issue:list-local"),
  createSolutionIssue: (input: { sourceIssueId: string; contextPackageId: string; title: string; projectId?: string }) => ipcRenderer.invoke("issue:create-solution", input),
});
