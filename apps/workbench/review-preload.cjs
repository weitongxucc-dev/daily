const { contextBridge, ipcRenderer } = require("electron");
if (process.platform === "darwin" || process.platform === "win32") {
  window.addEventListener(
    "DOMContentLoaded",
    () => {
      document.documentElement.dataset.desktopPlatform = process.platform;
    },
    { once: true },
  );
}
if (process.platform === "win32")
  contextBridge.exposeInMainWorld("miraDeskReview", {
    open: (space, id) => ipcRenderer.invoke("desk-review:open", space, id),
    preview: (space, id, rebase) =>
      ipcRenderer.invoke("desk-review:preview", space, id, rebase === true),
    confirm: (space, id, token) =>
      ipcRenderer.invoke("desk-review:confirm", space, id, token),
  });
