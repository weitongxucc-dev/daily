import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("workbenchDesktop", {
  getRuntime: () => ipcRenderer.invoke("app:get-runtime"),
});
