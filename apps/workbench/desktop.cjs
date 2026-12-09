const { app, BrowserWindow, dialog, ipcMain, shell } = require("electron");
const { spawn } = require("node:child_process");
const path = require("node:path");
const { productName, version: build } = require("./package.json");
const defaults = require("./local-defaults.cjs");
const origin = "http://127.0.0.1:" + defaults.port;
async function healthy() {
  try {
    const r = await fetch(origin + "/api/health", {
      signal: AbortSignal.timeout(700),
    });
    const info = await r.json();
    if (info.app !== defaults.appId) return false;
    return info.build === build && info.version === defaults.hostVersion
      ? "ready"
      : "older";
  } catch {
    return false;
  }
}
async function open() {
  const status = await healthy();
  if (status === "older")
    throw new Error(
      "本地端口上运行着其他版本的 Daily。请在当前任务结束后关闭旧宿主，再启动此版本。",
    );
  if (status !== "ready") {
    const proc = spawn(process.execPath, [path.join(__dirname, "host.mjs")], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    });
    proc.unref();
    for (let n = 0; n < 50 && (await healthy()) !== "ready"; n++)
      await new Promise((r) => setTimeout(r, 120));
    if ((await healthy()) !== "ready")
      throw new Error("本地宿主启动失败，请检查端口和数据目录。");
  }
  const win = new BrowserWindow({
    width: 1440,
    height: 910,
    minWidth: 700,
    minHeight: 530,
    title: productName,
    ...(process.platform === "darwin" && {
      titleBarStyle: "hiddenInset",
      trafficLightPosition: { x: 14, y: 14 },
    }),
    ...(process.platform === "win32"
      ? {
          titleBarStyle: "hidden",
          titleBarOverlay: {
            color: "#f3f3f5",
            symbolColor: "#38393e",
            height: 32,
          },
        }
      : {}),
    backgroundColor: "#f3f3f5",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, "review-preload.cjs"),
    },
  });
  win.removeMenu();
  if (process.platform === "win32") {
    const { createWinReview } = await import("./win-review.mjs");
    const review = createWinReview(path.join(defaults.data, "manual-reviews"), {
      async readDoc(space, id) {
        const res = await fetch(origin + "/api/state"),
          state = await res.json();
        const d = state.spaces
          ?.find((s) => s.id === space)
          ?.docs.find((d) => d.id === id);
        if (!res.ok || !d || d.task || d.blob)
          throw Error("仅支持当前空间中可编辑的文本资料");
        return d;
      },
      async saveDoc(space, id, params) {
        const res = await fetch(origin + "/api/command", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            op: "doc.edit",
            requestId: require("node:crypto").randomUUID(),
            params: { space, id, ...params },
          }),
        });
        if (!res.ok) throw Error((await res.json()).error);
      },
    });
    for (const operation of ["open", "preview", "confirm"])
      ipcMain.handle("desk-review:" + operation, (event, ...args) => {
        if (
          event.sender !== win.webContents ||
          event.senderFrame !== win.webContents.mainFrame ||
          event.senderFrame.url.split("#")[0] !== origin + "/"
        )
          throw Error("系统审稿仅限本机桌面的主工作台");
        return review[operation](...args);
      });
  }
  win.webContents.setWindowOpenHandler(({ url, frameName }) => {
    const target = new URL(url);
    if (
      frameName === "deskBrowser" &&
      target.protocol === "https:" &&
      !target.username &&
      !target.password
    ) {
      shell.openExternal(target.href).catch(() => {});
      return { action: "deny" };
    }
    if (
      target.origin === origin &&
      /^\/(?:p\/[a-z0-9-]+|pv\/[a-z0-9-]+\/[1-9][0-9]*)\/?$/.test(
        target.pathname,
      )
    )
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          webPreferences: {
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
          },
        },
      };
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== origin) event.preventDefault();
  });
  await win.loadURL(origin);
}
app.setName(productName);
app
  .whenReady()
  .then(open)
  .catch((e) => {
    dialog.showErrorBox(productName, e.message);
    app.quit();
  });
app.on("window-all-closed", () => app.quit());
