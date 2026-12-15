const { contextBridge, ipcRenderer, webUtils } = require("electron");

if (process.isMainFrame) {
  contextBridge.exposeInMainWorld("dailyIsland", {
    resize: (height) => ipcRenderer.send("island:resize", height),
    focusInput: (active) => ipcRenderer.invoke("island:focus-input", active),
    collapse: () => ipcRenderer.send("island:collapse"),
    open: (route) => ipcRenderer.invoke("island:open", route),
    visible: (enabled) => ipcRenderer.invoke("island:visibility", enabled),
    onShown: (callback) => {
      ipcRenderer.on("island:shown", (_, value) => callback(value));
    },
    onKeyboard: callback => ipcRenderer.on("island:keyboard", () => callback()),
    onExpanded: (callback) => {
      ipcRenderer.on("island:expanded", (_, value) => callback(value));
    },
    onInputBlurred: (callback) => {
      ipcRenderer.on("island:input-blurred", () => callback());
    },
    onDropStatus: (callback) => {
      ipcRenderer.on("island:drop-status", (_, value) => callback(value));
    },
  });

  // Only this isolated listener can turn an OS drag into paths. The page never sees them.
  window.addEventListener("drop", async (event) => {
    event.preventDefault();
    const target = event.target.closest?.("#drop-zone");
    if (!event.isTrusted || !target || !event.dataTransfer.files.length) return;
    try {
      const files = Array.from(event.dataTransfer.files);
      if (files.length > 8) throw Error("一次可拖入 1–8 个文件");
      const paths = files.map((file) => webUtils.getPathForFile(file));
      if (paths.some((path) => !path)) throw Error("请选择磁盘上的本地文件");
      const destination = JSON.parse(document.getElementById("destination").value);
      await ipcRenderer.invoke("island:drop-files", destination, paths);
    } catch (error) {
      ipcRenderer.send("island:drop-error", error.message.replace(/^Error invoking remote method '[^']+': Error: /, ""));
    }
  }, true);
}
