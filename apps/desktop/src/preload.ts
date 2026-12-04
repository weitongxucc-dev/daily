import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("dailyDesktop", {
  getRuntime: () => ipcRenderer.invoke("app:get-runtime"),
});
