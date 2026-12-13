const { contextBridge, ipcRenderer } = require("electron");
if (process.isMainFrame) contextBridge.exposeInMainWorld("dailyDesktopKeys", {
  browse: (action,data) => ipcRenderer.invoke("daily:web-pane",action,data),
  onBrowser: callback => ipcRenderer.on("daily:web-pane",(_event,value)=>callback(value)),
  runningPreview: {
    invoke: (action, scope) => ipcRenderer.invoke("daily:running-preview", action, scope),
    watch: callback => ipcRenderer.on("daily:running-preview", (_event, value) => callback(value)),
  },
  transcription: (action, value) => ipcRenderer.invoke("daily:transcription", action, value),
  ...(process.platform === "win32" && { providerSettings: (action, value) =>
    ipcRenderer.invoke("daily:provider-settings", action, value) }),
  windowShortcut: () => ipcRenderer.invoke("daily:window-shortcut"),
  onCapture: (callback) => ipcRenderer.on("daily:screen-frame", (_, bytes) => callback(bytes)),
});
if (process.platform === "darwin" || process.platform === "win32") {
  window.addEventListener(
    "DOMContentLoaded",
    () => {
      document.documentElement.dataset.desktopPlatform = process.platform;
    },
    { once: true },
  );
}
if (process.isMainFrame && ["darwin", "win32"].includes(process.platform)) {
  contextBridge.exposeInMainWorld("dailyIslandSettings", {
    visible: (enabled) => ipcRenderer.invoke("island:visibility", enabled),
    onRoute: (callback) => {
      ipcRenderer.on("island:route", (_, route) => callback(route));
    },
  });
}
if (process.platform === "win32")
  contextBridge.exposeInMainWorld("miraDeskReview", {
    grantRead: (space, id, channel, reply) => ipcRenderer.invoke("desk-review:grantRead", space, id, channel, reply),
    revokeRead: token => ipcRenderer.invoke("desk-review:revokeRead", token),
    inspectRead: token => ipcRenderer.invoke("desk-review:inspectRead", token),
    open: (space, id) => ipcRenderer.invoke("desk-review:open", space, id),
    preview: (space, id, rebase) =>
      ipcRenderer.invoke("desk-review:preview", space, id, rebase === true),
    confirm: (space, id, token) =>
      ipcRenderer.invoke("desk-review:confirm", space, id, token),
  });
