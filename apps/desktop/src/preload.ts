import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("dailyDesktop", {
  getRuntime: () => ipcRenderer.invoke("app:get-runtime"),
  getPlaneConnection: () => ipcRenderer.invoke("plane:get-connection"),
  connectPlane: (input: { baseUrl: string; workspaceSlug: string; apiKey: string; projectId?: string }) => ipcRenderer.invoke("plane:connect", input),
  startRun: (input: { issueId: string; question: string; targetPath: string }) => ipcRenderer.invoke("run:start", input),
  getRun: (runId: string) => ipcRenderer.invoke("run:get", runId),
});
